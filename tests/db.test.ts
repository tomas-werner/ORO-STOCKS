import { demoAccount } from '../lib/server/db'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { temporaryDatabase } from '../scripts/local'
import { migrate, ownerTx, initCompany } from '../scripts/database'
import { scoped } from '../lib/server/db'
test('Migrations réentrantes et sélection du compte', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  await migrate()
  await ownerTx((tx) => initCompany(tx, 'Ma société', 'ps.demo@gmail.com', 'Admin'))
  await scoped(await demoAccount('ps.demo@gmail.com'), async (tx, a, list) => {
    assert.equal(list[0].name, 'Ma société')
    assert.equal(a.role, 'ADMIN')
  })
})
