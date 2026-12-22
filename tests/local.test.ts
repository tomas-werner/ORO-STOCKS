import { demoAccount } from '../lib/server/db'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { durableDatabase } from '../scripts/local'
import { seed, demoEmail } from '../scripts/fixtures'
import { scoped } from '../lib/server/db'
import { execute } from '../lib/server/actions'
import { snapshot } from '../lib/server/read'
import { pdfHash } from '../lib/server/documents'
test('Recette locale durable : conservation après arrêt, écriture et PDF', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'oro-home-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const first = await durableDatabase(home)
  try {
    assert.equal(first.empty, true)
    await seed(first.directory)
    await scoped(await demoAccount(demoEmail), (tx, a) =>
      execute(tx, a, { action: 'project', tf_mere: 'T/TEST', name: 'Conservé', city: 'Fès' }),
    )
    await assert.rejects(first.restoreCopy(), /temporaires/)
  } finally {
    await first.stop()
  }
  const second = await durableDatabase(home)
  try {
    assert.equal(second.empty, false)
    const s = await scoped(await demoAccount(demoEmail), snapshot)
    assert.equal(s.projects.length, 5)
    assert.ok(s.projects.some((p) => p.name === 'Conservé'))
    assert.equal(s.units.length, 96)
    const a = s.acts.find((x) => x.sha256_hash)!
    assert.equal(
      pdfHash(await readFile(join(second.directory, a.cloudinary_asset_id + '.pdf'))),
      a.sha256_hash,
    )
  } finally {
    await second.stop()
  }
})

test('Sauvegarde locale automatique au démarrage et reprise en processus isolé', async (t) => {
  const { startLocalBackups } = await import('../scripts/automatic-local')
  const { readdir, chmod } = await import('node:fs/promises')
  const home = await mkdtemp(join(tmpdir(), 'oro-auto-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const db = await durableDatabase(home)
  try {
    const admin = await seed(db.directory)
    for (const file of await readdir(db.directory))
      if (file.endsWith('.pdf')) await chmod(join(db.directory, file), 0o600)
    const original = process.env.DATABASE_URL
    const stop = await startLocalBackups(db.directory)
    await stop()
    assert.equal(process.env.DATABASE_URL, original)
    const dir = join(home, '.oro-stocks', 'sauvegardes')
    const copies = await readdir(dir)
    assert.equal(copies.length, 1)
    const files = await readdir(join(dir, copies[0]))
    assert.ok(files.includes('VERIFIE') && files.includes('manifest.oro'))
    assert.ok(!files.some((s) => s.endsWith('.pdf')))
    assert.equal((await scoped(await demoAccount(demoEmail), snapshot)).user.tenant_id, admin.tenant_id)
  } finally {
    await db.stop()
  }
})
