import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { temporaryDatabase } from '../scripts/local'
import { ownerTx, initCompany } from '../scripts/database'
import { scoped } from '../lib/server/db'
import { snapshot } from '../lib/server/read'
import { execute } from '../lib/server/actions'
import { ticket } from '../lib/server/documents'
import { today } from '../lib/shared'
import { options, localDemo } from '../lib/server/session'
import { v2 as cloud } from 'cloudinary'
test('OAuth et contrat de signature Cloudinary hors réseau', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  const who = { email: 'test.ps@gmail.com', sub: 'google-id' }
  const a = await ownerTx((tx) => initCompany(tx, 'Agence A', who.email))
  const b = await ownerTx((tx) => initCompany(tx, 'Agence B', who.email))
  process.env.AUTH_SECRET = randomBytes(48).toString('hex')
  const callback = options.callbacks!.signIn!
  const param = {
    user: { id: who.sub },
    account: { provider: 'google', providerAccountId: who.sub, type: 'oauth' as const },
    profile: { ...who, email_verified: true },
  }
  assert.equal(
    await callback({ ...param, profile: { ...who, email_verified: false } } as typeof param),
    false,
  )
  assert.equal(await callback(param), true)
  await t.test('Sélection entre deux sociétés autorisées sans mélange des projets', async () => {
    const selected = { ...who, tenant: a.tenant_id }
    const first = await scoped(selected, snapshot)
    assert.equal(first.orgs.length, 2)
    await scoped(selected, (tx, u) =>
      execute(tx, u, { action: 'project', name: 'A', city: 'Tanger', tf_mere: '38/15' }),
    )
    const other = await scoped({ ...who, tenant: b.tenant_id }, snapshot)
    assert.equal(other.projects.length, 0)
  })
  await t.test('Ticket raw authenticated, répertoire et absence de secret côté navigateur', async () => {
    const selected = { ...who, tenant: a.tenant_id }
    const cmd = (x: unknown) => scoped(selected, (tx, u) => execute(tx, u, x))
    const p = (await scoped(selected, snapshot)).projects[0]
    const unit = await cmd({
      action: 'unit',
      project_id: p.id,
      kind: 'Appartement',
      lot_code: 'F-1',
      area: 80,
      base_price: 950000,
    })
    const n = await cmd({ action: 'notary', city: 'Tanger', name: 'Étude de test' })
    const deal = await cmd({
      action: 'deal',
      unit_id: unit.id,
      notary_id: n.id,
      client: 'Client test',
      agreed_price: 950000,
      sent_at: today(),
    })
    const act = (await scoped(selected, snapshot)).acts[0]
    const secret = randomBytes(24).toString('hex')
    process.env.CLOUDINARY_CLOUD_NAME = 'example'
    process.env.CLOUDINARY_API_KEY = 'test'
    process.env.CLOUDINARY_API_SECRET = secret
    const signed = await scoped(selected, (tx, u) => ticket(tx, u, { id: act.id, hash: 'c'.repeat(64) }))
    assert.equal(signed.local, false)
    assert.equal(signed.url, 'https://api.cloudinary.com/v1_1/example/raw/upload')
    assert.equal(signed.params?.type, 'authenticated')
    assert.ok(signed.params!.public_id.startsWith(['immo', a.tenant_id, p.id, deal.id, ''].join('/')))
    const { api_key, signature, ...params } = signed.params!
    assert.equal(signature, cloud.utils.api_sign_request(params, secret))
    assert.ok(!JSON.stringify(signed).includes(secret))
  })
  Object.assign(process.env, { PS_DEMO: '1', NODE_ENV: 'production' })
  assert.equal(localDemo(), false)
})
