import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFile, mkdtemp, readdir, rm, chmod, writeFile, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { backup, openCopy, privatePath } from '../scripts/archive'
import { rehearse } from '../scripts/rehearse'
import { temporaryDatabase } from '../scripts/local'
import { seed } from '../scripts/fixtures'
import { initCompany, ownerTx, withOwner } from '../scripts/database'

test('Sauvegarde par société et restauration isolée des 34 tables et des PDF', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'oro-backup-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const db = await temporaryDatabase()
  const { tenant_id: tenant } = await seed(db.directory)
  const other = await ownerTx((tx) => initCompany(tx, 'Autre société', 'autre@example.org'))
  const key = randomBytes(32)
  const url = process.env.DATABASE_URL!
  const fetchDoc = async (path: string) => readFile(join(db.directory, basename(path)))
  let copy: string
  try {
    await withOwner(async (c) => {
      await c.query(
        `insert into saved_views(tenant_id,user_id,name,entity_type) select tenant_id,id,'Vue privée','units' from users where tenant_id=$1`,
        [tenant],
      )
      await c.query(
        `insert into access_devices(tenant_id,user_id,label,fingerprint) select tenant_id,id,'Test',repeat('1',64) from users where tenant_id=$1`,
        [tenant],
      )
    })
    await t.test('Copie interrompue en cas de pièce altérée', async () => {
      await assert.rejects(
        backup(url, tenant, dir, key, async () => Buffer.from('%PDF-1.6\naltéré\n%%EOF')),
        /Empreinte/,
      )
      const [folder] = await readdir(dir)
      assert.ok(!(await readdir(join(dir, folder))).includes('manifest.oro'))
    })
    copy = await backup(url, tenant, dir, key, fetchDoc)
  } finally {
    await db.stop()
  }
  const { m, get } = await openCopy(copy, tenant, key)
  assert.equal(m.counts.tenants, 1)
  assert.equal(m.counts.access_devices, 5)
  assert.equal(m.counts.saved_views, 5)
  assert.equal(m.counts.units, 96)
  assert.ok(m.docs.length > 0)
  assert.ok(!(await get('users')).includes(other.tenant_id))
  assert.ok(!(await readFile(join(copy, 'tenants.oro'))).includes('Atlas Promotion'))
  await t.test('Reprise complète avec TVA recalculée et journal identique', async () => {
    const restored = await rehearse(copy, tenant, key)
    assert.equal(restored.tables, 34)
    assert.equal(restored.documents, m.docs.length)
    assert.ok(restored.rows > 200)
    console.log('Reprise isolée vérifiée', restored)
  })
  await t.test(
    'Reprise hors ligne par la commande Linux sans identifiants Neon ni Cloudinary',
    async () => {
      const file = join(dir, 'private.env'),
        keyfile = join(dir, 'backup.key')
      await writeFile(keyfile, key.toString('hex'), { mode: 0o600 })
      await writeFile(file, 'TENANT_ID=' + tenant + '\nKEY_FILE=' + keyfile + '\n', { mode: 0o600 })
      const dest = await mkdtemp(join(dir, 'sortie-'))
      const log = execFileSync(
        process.execPath,
        ['--import', 'tsx', 'scripts/backup.ts', 'recover', file, copy, dest],
        { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, NODE_ENV: 'test' } },
      )
      assert.match(log, /Restauration isolée vérifiée/)
      assert.ok(!log.includes(tenant) && !log.includes(key.toString('hex')))
      const [name] = await readdir(dest)
      assert.deepEqual(await readFile(join(dest, name, 'units.json')), await get('units'))
      assert.deepEqual(await readFile(join(dest, name, m.docs[0].id + '.pdf')), await get(m.docs[0].id))
    },
  )
  await t.test('Refus des clés, sociétés et fichiers incorrects', async () => {
    await assert.rejects(openCopy(copy, other.tenant_id, key))
    await assert.rejects(openCopy(copy, tenant, randomBytes(32)))
    const pdf = join(copy, m.docs[0].id + '.oro')
    await rename(pdf, pdf + '.absent')
    await assert.rejects(openCopy(copy, tenant, key), /incomplète/)
    await rename(pdf + '.absent', pdf)
    const data = await readFile(pdf)
    data[15] ^= 1
    await writeFile(pdf, data)
    await assert.rejects(get(m.docs[0].id))
    await chmod(copy, 0o755)
    await assert.rejects(privatePath(copy, true), /privé/)
  })
})
