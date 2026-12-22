import { demoAccount } from '../lib/server/db'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { temporaryDatabase } from '../scripts/local'
import { seed, demoEmail } from '../scripts/fixtures'
import { scoped } from '../lib/server/db'
import { snapshot } from '../lib/server/read'
test('Stock, dossiers et pièces de démonstration', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  await seed(db.directory)
  const s = await scoped(await demoAccount(demoEmail), snapshot)
  assert.equal(s.units.length, 96)
  assert.equal(s.deals.length, 36)
  assert.ok(s.acts.length > 40)
  assert.equal(s.team.length, 5)
})
