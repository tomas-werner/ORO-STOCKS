import { v2 as cloud } from 'cloudinary'
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { eq, and, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { acts, deals, units, logs } from '../../db/schema'
import { allow, check, Fault } from '../shared'
import { type Principal, scoped, type Tx, type Actor } from './db'
import { localDemo } from './session'
import { pdfActiveContent } from '../production'
const limit = 10 * 1024 * 1024
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const now = () => Math.floor(Date.now() / 1000)
function config() {
  const {
    CLOUDINARY_CLOUD_NAME: cloud_name,
    CLOUDINARY_API_KEY: api_key,
    CLOUDINARY_API_SECRET: api_secret,
  } = process.env
  check(cloud_name && api_key && api_secret, 'Cloudinary à configurer', 503)
  cloud.config({ cloud_name, api_key, api_secret, secure: true, signature_algorithm: 'sha256' })
  return { cloud_name, api_key, api_secret }
}
async function target(tx: Tx, user: Actor, id: string, update = false) {
  allow(user.role, 'JURIDIQUE', ...(update ? [] : ['DAF']))
  const [a] = await tx
    .select({ act: acts, project: units.project_id })
    .from(acts)
    .innerJoin(deals, and(eq(acts.deal_id, deals.id), eq(deals.tenant_id, user.tenant_id)))
    .innerJoin(units, and(eq(deals.unit_id, units.id), eq(units.tenant_id, user.tenant_id)))
    .where(and(eq(acts.tenant_id, user.tenant_id), eq(acts.id, id)))
  check(a, 'Acte introuvable', 404)
  if (update)
    check(!a.act.validated_at && !a.act.superseded_at && !a.act.sha256_hash, 'Acte déjà traité', 409)
  return { ...a.act, prefix: ['immo', user.tenant_id, a.project, a.act.deal_id, ''].join('/') }
}
function sign(pieces: (string | number)[]) {
  check(process.env.AUTH_SECRET, 'Secret manquant', 503)
  return createHmac('sha256', process.env.AUTH_SECRET).update(JSON.stringify(pieces)).digest('hex')
}
function verify(expected: string, token: string, until: number, max: number) {
  check(
    until >= now() &&
      until <= now() + max &&
      /^[a-f0-9]{64}$/.test(token) &&
      timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(token, 'hex')),
    'Lien expiré ou invalide',
    403,
  )
}
const uploadSchema = z.object({ id: z.uuid(), hash: z.string().regex(/^[0-9a-f]{64}$/) })
export async function ticket(tx: Tx, user: Actor, data: unknown) {
  const { id, hash } = uploadSchema.parse(data)
  const a = await target(tx, user, id, true)
  const public_id = a.prefix + randomUUID() + '.pdf',
    until = now() + 600
  const proof = {
    id,
    hash,
    public_id,
    until,
    token: sign(['upload', user.id, id, public_id, hash, until]),
  }
  if (localDemo()) return { proof, local: true }
  const { cloud_name, api_key, api_secret } = config()
  const params = { public_id, timestamp: now(), type: 'authenticated', overwrite: 'false' }
  return {
    proof,
    local: false,
    url: 'https://api.cloudinary.com/v1_1/' + encodeURIComponent(cloud_name) + '/raw/upload',
    params: { ...params, api_key, signature: cloud.utils.api_sign_request(params, api_secret) },
  }
}
export function pdfHash(bytes: Buffer) {
  check(
    bytes.length > 10 &&
      bytes.length <= limit &&
      bytes.subarray(0, 5).toString() === '%PDF-' &&
      bytes.subarray(-2048).includes('%%EOF') &&
      pdfActiveContent(bytes).length === 0,
    'PDF invalide, supérieur à 10 Mo ou contenant du contenu actif refusé',
  )
  return sha(bytes)
}
export async function remote(public_id: string, version: number) {
  config()
  // Cette URL Cloudinary reste exclusivement côté serveur. Seul le ticket temporaire de l’application est transmis.
  const url = cloud.url(public_id, {
    version,
    type: 'authenticated',
    resource_type: 'raw',
    sign_url: true,
    secure: true,
  })
  const r = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  check(
    r.ok && r.body && Number(r.headers.get('content-length') || 0) <= limit,
    'Lecture du PDF privé impossible',
    502,
  )
  const reader = r.body.getReader(),
    chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      check(length <= limit, 'PDF supérieur à 10 Mo', 413)
      chunks.push(value)
    }
  } finally {
    await reader.cancel()
  }
  return Buffer.concat(chunks)
}
export async function readAuthenticated(id: string, expectedVersion?: number) {
  config()
  const meta = await cloud.api
    .resource(id, { resource_type: 'raw', type: 'authenticated', timeout: 15000 })
    .catch(() => {
      throw new Fault('Document Cloudinary introuvable', 502)
    })
  const version = Number(meta.version)
  check(
    meta.public_id === id &&
      meta.resource_type === 'raw' &&
      meta.type === 'authenticated' &&
      Number.isSafeInteger(meta.bytes) &&
      meta.bytes > 10 &&
      meta.bytes <= limit &&
      typeof meta.asset_id === 'string' &&
      meta.asset_id.length > 0 &&
      Number.isSafeInteger(version) &&
      version > 0 &&
      (expectedVersion === undefined || version === expectedVersion),
    'Métadonnées Cloudinary invalides',
    502,
  )
  const bytes = await remote(id, version)
  check(bytes.length === meta.bytes, 'Taille du PDF différente de celle déclarée', 502)
  return { version, asset_id: meta.asset_id as string, bytes }
}
export async function confirm(who: Principal, input: unknown, file?: File) {
  const x = uploadSchema
    .extend({ public_id: z.string().max(250), until: z.int(), token: z.string() })
    .parse(input)
  const actor = await scoped(who, async (tx, user) => {
    const a = await target(tx, user, x.id, true)
    verify(sign(['upload', user.id, x.id, x.public_id, x.hash, x.until]), x.token, x.until, 600)
    check(
      x.public_id.startsWith(a.prefix) &&
        /^[0-9a-f-]{36}\.pdf$/.test(x.public_id.slice(a.prefix.length)),
      'Chemin invalide',
    )
    return user
  })
  let asset_id: string, version: number, bytes: Buffer
  if (localDemo()) {
    check(file && file.size <= limit, 'PDF attendu')
    bytes = Buffer.from(await file.arrayBuffer())
    version = 1
    asset_id = randomUUID()
  } else {
    const doc = await readAuthenticated(x.public_id)
    asset_id = doc.asset_id
    version = doc.version
    bytes = doc.bytes
  }
  check(pdfHash(bytes) === x.hash, 'Empreinte différente du fichier initial', 422)
  if (localDemo())
    await writeFile(join(process.env.PS_DEMO_FILES!, asset_id + '.pdf'), bytes, { flag: 'wx' })
  return scoped(who, async (tx, user) => {
    check(actor.id === user.id, 'Compte modifié', 403)
    await target(tx, user, x.id, true)
    const rows = await tx
      .update(acts)
      .set({
        cloudinary_public_id: x.public_id,
        cloudinary_asset_id: asset_id,
        cloudinary_version: version,
        sha256_hash: x.hash,
      })
      .where(
        and(
          eq(acts.tenant_id, user.tenant_id),
          eq(acts.id, x.id),
          isNull(acts.sha256_hash),
          isNull(acts.validated_at),
          isNull(acts.superseded_at),
        ),
      )
      .returning({ id: acts.id })
    check(rows.length, 'Dépôt déjà terminé', 409)
    return rows[0]
  })
}
export async function downloadLink(tx: Tx, user: Actor, input: unknown) {
  const { id, download } = z.object({ id: z.uuid(), download: z.boolean() }).parse(input)
  const a = await target(tx, user, id)
  check(a.sha256_hash, 'PDF introuvable', 404)
  const until = now() + 60,
    mode = download ? 'attachment' : 'inline'
  const token = sign(['read', user.id, id, until, mode])
  return {
    url: `/api/documents/${id}?tenant=${user.tenant_id}&until=${until}&mode=${mode}&token=${token}`,
  }
}
export async function deliver(p: Principal, id: string, params: URLSearchParams) {
  const until = Number(params.get('until')),
    mode = params.get('mode') === 'attachment' ? 'attachment' : 'inline'
  const who = { ...p, tenant: z.uuid().parse(params.get('tenant')) }
  const a = await scoped(who, async (tx, user) => {
    verify(sign(['read', user.id, id, until, mode]), params.get('token') || '', until, 60)
    const row = await target(tx, user, z.uuid().parse(id))
    check(row.cloudinary_public_id?.startsWith(row.prefix) && row.sha256_hash, 'Document absent', 404)
    return row
  })
  const bytes = localDemo()
    ? await readFile(join(process.env.PS_DEMO_FILES!, z.uuid().parse(a.cloudinary_asset_id) + '.pdf'))
    : await remote(a.cloudinary_public_id!, a.cloudinary_version!)
  check(pdfHash(bytes) === a.sha256_hash, 'Échec du contrôle SHA-256', 409)
  await scoped(who, async (tx, user) => {
    allow(user.role, 'JURIDIQUE', 'DAF')
    await tx.insert(logs).values({
      tenant_id: user.tenant_id,
      actor_id: user.id,
      entity: 'notary_acts',
      action: 'PDF',
      record_id: id,
      details: { mode },
    })
  })
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': mode + '; filename="acte-' + id + '.pdf"',
    },
  })
}
