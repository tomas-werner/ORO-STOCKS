import { demoAccount } from '../lib/server/db'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx } from '../scripts/database'
import { changes, shutdownEvents } from '../lib/server/realtime'
import { scoped } from '../lib/server/db'
import { execute } from '../lib/server/actions'
test(
  'Deux utilisateurs de la même société voient le projet enregistré, notifications isolées par société',
  { timeout: 60000 },
  async (t) => {
    const db = await temporaryDatabase()
    process.env.REALTIME_URL = process.env.DATABASE_URL
    const stop = new AbortController()
    t.after(async () => {
      stop.abort()
      await shutdownEvents()
      await db.stop()
    })
    for (const email of ['demo1@gmail.com', 'demo2@gmail.com'])
      await ownerTx((tx) => initCompany(tx, email, email))
    const p = await demoAccount('demo1@gmail.com'),
      q = await demoAccount('demo2@gmail.com')
    await scoped(p, (tx, u) =>
      execute(tx, u, {
        action: 'user',
        name: 'Collègue',
        email: 'collegue@example.org',
        role: 'JURIDIQUE',
        is_active: true,
      }),
    )
    const colleague = await demoAccount('collegue@example.org')
    const r = await changes(colleague, stop.signal)
    const reader = r.body!.getReader()
    await reader.read()
    let notified = false
    const signal = reader.read().then((x) => {
      notified = true
      return new TextDecoder().decode(x.value)
    })
    const create = (who: typeof p) =>
      scoped(who, (tx, user) =>
        execute(tx, user, { action: 'project', name: 'Projet', tf_mere: '21', city: 'Rabat' }),
      )
    await create(q)
    await new Promise((resolve) => setTimeout(resolve, 80))
    assert.equal(notified, false)
    await create(p)
    assert.equal(await signal, 'data: changed\n\n')
    const { snapshot } = await import('../lib/server/read')
    assert.equal((await scoped(colleague, snapshot)).projects[0].tf_mere, '21')
    await reader.cancel()
  },
)
