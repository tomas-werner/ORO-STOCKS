import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { lstat, mkdtemp, readFile, realpath, writeFile, readdir } from 'node:fs/promises'
import { join, relative, isAbsolute } from 'node:path'
import pg from 'pg'
import { z } from 'zod'
import { tables, lot2Tables, lot3Tables, lot4Tables, lot5Tables, laterTables, type Table } from './guards'
import { checkDatabase } from './checks'
import { remote, pdfHash } from '../lib/server/documents'

export async function privatePath(path: string, directory = false) {
  const st = await lstat(path)
  if (
    (directory ? !st.isDirectory() : !st.isFile()) ||
    st.uid !== process.getuid?.() ||
    (st.mode & 0o077) !== 0
  )
    throw Error('Accès privé obligatoire')
  const real = await realpath(path)
  const rel = relative(await realpath('.'), real)
  if (!isAbsolute(path) || !(rel === '..' || rel.startsWith('../')))
    throw Error('Emplacement externe obligatoire')
  return real
}
const entry = z.object({
  id: z.uuid(),
  project: z.uuid(),
  deal: z.uuid(),
  path: z.string(),
  version: z.coerce.number().int().positive(),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
})
const manifest = z.object({
  format: z.literal(1),
  tenant: z.uuid(),
  created: z.iso.datetime(),
  archive: z.uuid(),
  counts: z.strictObject(
    Object.fromEntries(
      tables.map((t) => [
        t,
        (lot2Tables as readonly string[]).includes(t) ||
        (lot3Tables as readonly string[]).includes(t) ||
        (lot4Tables as readonly string[]).includes(t) ||
        (lot5Tables as readonly string[]).includes(t) ||
        (laterTables as readonly string[]).includes(t)
          ? z.number().int().nonnegative().optional()
          : z.number().int().nonnegative(),
      ]),
    ),
  ),
  docs: z.array(entry),
})
type Contents = z.infer<typeof manifest>
function encrypt(key: Buffer, label: string, body: Buffer) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(label))
  return Buffer.concat([iv, cipher.update(body), cipher.final(), cipher.getAuthTag()])
}
async function decrypt(folder: string, key: Buffer, label: string, file: string) {
  const data = await readFile(await privatePath(join(folder, file)))
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
  decipher.setAAD(Buffer.from(label))
  decipher.setAuthTag(data.subarray(-16))
  return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()])
}
const save = (dir: string, file: string, data: Buffer) =>
  writeFile(join(dir, file), data, { flag: 'wx', mode: 0o600, flush: true })
export const title = (m: Contents, name: string) => [m.archive, m.tenant, name].join('/')
export async function listDocs(c: pg.Client, tenant: string) {
  const rows = await c.query(
    `select a.id,u.project_id as project,a.deal_id as deal,a.cloudinary_public_id as path,a.cloudinary_version as version,a.sha256_hash as hash
 from public.notary_acts a join public.deals d on d.tenant_id=a.tenant_id and d.id=a.deal_id
 join public.units u on u.tenant_id=d.tenant_id and u.id=d.unit_id
 where a.tenant_id=$1 and a.sha256_hash is not null order by a.id`,
    [tenant],
  )
  const docs = z.array(entry).parse(rows.rows)
  for (const d of docs) {
    const parts = d.path.split('/')
    if (
      parts.length !== 5 ||
      parts.slice(0, 4).join('/') !== ['immo', tenant, d.project, d.deal].join('/') ||
      !z.uuid().safeParse(parts[4].replace(/\.pdf$/, '')).success ||
      !parts[4].endsWith('.pdf')
    )
      throw Error('Référence PDF incohérente')
  }
  return docs
}
// Les nombres, les dates et le JSONB sont sérialisés par PostgreSQL sans conversion JS.
export async function readRows(c: pg.Client, table: Table, tenant: string) {
  const where = table === 'tenants' ? 'id' : 'tenant_id'
  const select = `select to_jsonb(t)::text as line from public.${table} t where ${where}=$1`
  if (table !== 'saved_views')
    // File EOI : ordre de file préservé à la restauration (queue_seq est une
    // identité régénérée, l'ordre d'insertion doit suivre le rang).
    return (
      await c.query(select + (table === 'eoi_entries' ? ' order by queue_seq' : ' order by id'), [
        tenant,
      ])
    ).rows.map((r) => String(r.line))
  const lines: string[] = []
  try {
    for (const user of (
      await c.query('select id from public.users where tenant_id=$1 order by id', [tenant])
    ).rows) {
      await c.query("select set_config('app.actor',$1,true)", [user.id])
      const views = await c.query(select + ' and user_id=$2 order by id', [tenant, user.id])
      for (const v of views.rows) lines.push(v.line)
    }
  } finally {
    await c.query("select set_config('app.actor','',true)")
  }
  return lines
}
export async function contextForCopy(c: pg.Client, tenant: string) {
  await c.query("set local time zone 'UTC'")
  await c.query(
    "select set_config('app.tenant',$1,true),set_config('app.actor','',true),set_config('app.email','',true)",
    [tenant],
  )
}
export async function backup(
  connectionString: string,
  tenant: string,
  dir: string,
  key: Buffer,
  load = remote,
) {
  z.uuid().parse(tenant)
  await checkDatabase(connectionString)
  const parent = await privatePath(dir, true)
  const m: Contents = {
    format: 1,
    tenant,
    created: new Date().toISOString(),
    archive: randomUUID(),
    counts: {},
    docs: [],
  }
  const folder = await mkdtemp(join(parent, 'oro-' + m.created.replace(/[:.]/g, '-') + '-'))
  const c = new pg.Client({ connectionString, connectionTimeoutMillis: 10000, query_timeout: 60000 })
  await c.connect()
  try {
    await c.query('begin isolation level repeatable read read only')
    await contextForCopy(c, tenant)
    for (const t of tables) {
      const rows = await readRows(c, t, tenant)
      m.counts[t] = rows.length
      if (t === 'tenants' && rows.length !== 1) throw Error('Société manquante')
      await save(folder, t + '.oro', encrypt(key, title(m, t), Buffer.from('[' + rows.join(',') + ']')))
    }
    m.docs = await listDocs(c, tenant)
    await c.query('commit')
  } finally {
    await c.end()
  }
  for (const doc of m.docs) {
    const bytes = await load(doc.path, doc.version)
    if (pdfHash(bytes) !== doc.hash) throw Error('Empreinte PDF différente')
    await save(folder, doc.id + '.oro', encrypt(key, title(m, doc.id), bytes))
  }
  // Écrit en dernier. Sans ce fichier authentifié, une copie est inutilisable.
  await save(folder, 'manifest.oro', encrypt(key, 'oro-1/' + tenant, Buffer.from(JSON.stringify(m))))
  return folder
}
export async function openCopy(dir: string, tenant: string, key: Buffer) {
  const folder = await privatePath(dir, true)
  const m = manifest.parse(
    JSON.parse((await decrypt(folder, key, 'oro-1/' + tenant, 'manifest.oro')).toString()),
  )
  if (m.tenant !== tenant || m.counts.tenants !== 1) throw Error('Mauvaise société')
  // Sauvegarde antérieure au lot 2 : les nouvelles tables sont absentes du
  // manifeste et du dossier ; elles comptent pour zéro ligne.
  const present = tables.filter((t) => m.counts[t] !== undefined)
  for (const t of tables) m.counts[t] ??= 0
  const expected = new Set([
    'manifest.oro',
    ...present.map((t) => t + '.oro'),
    ...m.docs.map((d) => d.id + '.oro'),
  ])
  const names = (await readdir(folder)).filter((n) => n !== 'VERIFIE')
  if (
    expected.size !== 1 + present.length + m.docs.length ||
    names.length !== expected.size ||
    names.some((n) => !expected.has(n))
  )
    throw Error('Copie incomplète')
  const get = (name: string) =>
    (present as readonly string[]).includes(name) || !(tables as readonly string[]).includes(name)
      ? decrypt(folder, key, title(m, name), name + '.oro')
      : Promise.resolve(Buffer.from('[]'))
  return { m, get }
}
