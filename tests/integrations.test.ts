import { demoAccount } from '../lib/server/db'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { temporaryDatabase } from '../scripts/local'
import { ownerTx, initCompany } from '../scripts/database'
import { scoped } from '../lib/server/db'
import { snapshot } from '../lib/server/read'
import { execute } from '../lib/server/actions'
import { confirm, deliver, downloadLink, pdfHash, ticket } from '../lib/server/documents'
import { today } from '../lib/shared'
import { options, localDemo } from '../lib/server/session'
import { v2 as cloud } from 'cloudinary'
test('Accès par adresse et contrat de signature Cloudinary hors réseau', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  const email = 'test.ps@gmail.com'
  const a = await ownerTx((tx) => initCompany(tx, 'Agence A', email))
  const b = await ownerTx((tx) => initCompany(tx, 'Agence B', email))
  process.env.AUTH_SECRET = randomBytes(48).toString('hex')
  assert.equal(options.providers.length, 1)
  assert.equal(options.providers[0].type, 'credentials')
  const who = await demoAccount(email)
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
  await t.test(
    'Ticket raw authenticated, répertoire et absence de secret côté navigateur',
    async (sub) => {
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
      const signed = await scoped(selected, (tx, u) =>
        ticket(tx, u, { id: act.id, hash: 'c'.repeat(64) }),
      )
      assert.equal(signed.local, false)
      assert.equal(signed.url, 'https://api.cloudinary.com/v1_1/example/raw/upload')
      assert.equal(signed.params?.type, 'authenticated')
      assert.ok(signed.params!.public_id.startsWith(['immo', a.tenant_id, p.id, deal.id, ''].join('/')))
      const { api_key, signature, ...params } = signed.params!
      assert.equal(signature, cloud.utils.api_sign_request(params, secret))
      assert.ok(!JSON.stringify(signed).includes(secret))
      await sub.test(
        'Confirmation et relecture simulées sur PostgreSQL, refus du PDF modifié',
        async (child) => {
          const pdf = Buffer.from('%PDF-1.6\noriginal\n%%EOF')
          const prepared = await scoped(selected, (tx, u) =>
            ticket(tx, u, { id: act.id, hash: pdfHash(pdf) }),
          )
          const id = prepared.proof.public_id
          const asset = {
            asset_id: 'asset-test',
            public_id: id,
            version: 1234,
            type: 'authenticated',
            resource_type: 'raw',
            bytes: pdf.length,
          }
          let body = Buffer.from('%PDF-1.6\nincorrect\n%%EOF')
          child.mock.method(cloud.api, 'resource', async () => asset)
          child.mock.method(globalThis, 'fetch', async (input: string) => {
            assert.ok(new URL(input).pathname.includes('/raw/authenticated/s--'))
            return new Response(body)
          })
          await assert.rejects(confirm(selected, prepared.proof), /Taille/)
          body = Buffer.from('%PDF-1.6\nmodifie!\n%%EOF')
          await assert.rejects(confirm(selected, prepared.proof), /Empreinte/)
          assert.equal((await scoped(selected, snapshot)).acts[0].sha256_hash, null)
          body = pdf
          await confirm(selected, prepared.proof)
          await assert.rejects(confirm(selected, prepared.proof), /déjà traité/)
          const link = await scoped(selected, (tx, u) =>
            downloadLink(tx, u, { id: act.id, download: true }),
          )
          const params = new URL(link.url, 'https://test.example.org').searchParams
          const r = await deliver(selected, act.id, params)
          assert.equal(r.headers.get('cache-control'), 'private, no-store')
          assert.deepEqual(Buffer.from(await r.arrayBuffer()), pdf)
          body = Buffer.from('%PDF-1.6\nmodifie!\n%%EOF')
          await assert.rejects(deliver(selected, act.id, params), /SHA-256/)
        },
      )
    },
  )
  Object.assign(process.env, { PS_DEMO: '1', NODE_ENV: 'production' })
  assert.equal(localDemo(), false)
})
