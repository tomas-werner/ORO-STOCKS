import { test } from 'node:test'
import assert from 'node:assert/strict'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx } from '../scripts/database'
import { changes, shutdownEvents } from '../lib/server/realtime'
import { scoped } from '../lib/server/db'
import { execute } from '../lib/server/actions'
test(
  'Notification PostgreSQL après validation pour la seule société concernée',
  { timeout: 10000 },
  async (t) => {
    const db = await temporaryDatabase()
    process.env.REALTIME_URL = process.env.DATABASE_URL
    const stop = new AbortController()
    t.after(async () => {
      stop.abort()
      await shutdownEvents()
      await db.stop()
    })
    const p = { email: 'demo1@gmail.com', sub: 'id1' },
      q = { email: 'demo2@gmail.com', sub: 'id2' }
    for (const a of [p, q]) await ownerTx((tx) => initCompany(tx, a.sub, a.email, 'Test', a.sub))
    const r = await changes(p, stop.signal)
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
    await reader.cancel()
  },
)
