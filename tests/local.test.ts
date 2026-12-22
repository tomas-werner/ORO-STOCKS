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
