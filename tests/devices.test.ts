import { demoAccount } from '../lib/server/db'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server'
import { encode } from 'next-auth/jwt'
import { temporaryDatabase } from '../scripts/local'
import { ownerTx, initCompany } from '../scripts/database'
import { scoped } from '../lib/server/db'
import { snapshot } from '../lib/server/read'
import { execute } from '../lib/server/actions'
import { deviceCookie, pairingCode, verifyCode } from '../lib/server/pairing'
import { authorizeAddress, identity } from '../lib/server/session'
import { mode } from '../lib/server/mode'
import { POST } from '../app/api/access/route'
import { GET } from '../app/api/data/route'
const secret = () => randomBytes(40).toString('hex')
const host = 'oro.example.org',
  origin = 'https://' + host
const address = 'ventes@example.org'
test('Appareil autorisé, accès cloisonné et révocable', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  Object.assign(process.env, {
    AUTH_SECRET: secret(),
    NEXTAUTH_URL: origin,
    PS_DEMO: '0',
  })
  const adminEmail = 'admin@example.org'
  const init = async (name: string) =>
    ownerTx((tx) => initCompany(tx, name, adminEmail, 'Administrateur'))
  const a = await init('Projet A'),
    b = await init('Projet B')
  const admin = await demoAccount(adminEmail)
  const act = (tenant: string, input: unknown) =>
    scoped({ ...admin, tenant }, (tx, u) => execute(tx, u, input))
  const member = {
    action: 'user',
    name: 'Service vente',
    email: address.toUpperCase(),
    role: 'COMMERCIAL',
    is_active: true,
  }
  const ua = await act(a.tenant_id, member)
  const ub = await act(b.tenant_id, member)
  const pair = (email: string, from = origin) =>
    POST(
      new NextRequest(origin + '/api/access', {
        method: 'POST',
        headers: { origin: from, host, 'X-Requested-With': 'ORO STOCKS' },
        body: JSON.stringify({ email }),
      }),
    )
  const response = await pair(address)
  const { code } = await response.json()
  const cookie = response.cookies.get(deviceCookie)!
  const headers = { host, origin, cookie: deviceCookie + '=' + cookie.value }
  const connect = () => authorizeAddress(address, headers)
  await t.test('Le code ne révèle pas la liste et ne permet pas de se connecter seul', async () => {
    assert.equal((await pair('inconnu@example.org')).status, 200)
    assert.equal((await pair(address, 'https://autre.example.org')).status, 403)
    assert.ok(cookie.httpOnly && cookie.secure && cookie.path === '/')
    assert.equal(await connect(), null)
    assert.equal(await authorizeAddress(address, { host, origin }), null)
    assert.equal(
      await authorizeAddress(address, { ...headers, origin: 'https://autre.example.org' }),
      null,
    )
    assert.throws(() => verifyCode('autre@example.org', code))
    const old = Date.now()
    const clock = t.mock.method(Date, 'now', () => old - 11 * 60000)
    const expired = pairingCode(address, cookie.value)
    clock.mock.restore()
    assert.throws(() => verifyCode(address, expired))
  })
  const cmd = { action: 'approveDevice', id: ua.id, code, label: 'Poste de test' }
  await assert.rejects(act(b.tenant_id, cmd))
  const approved = await act(a.tenant_id, cmd)
  await assert.rejects(act(a.tenant_id, cmd))
  const auth = await connect()
  assert.ok(auth)
  const jwt = await encode({
    secret: process.env.AUTH_SECRET!,
    token: { email: auth.email, sub: auth.id, oro: auth.oro },
  })
  const req = (cookie = headers.cookie) =>
    new NextRequest(origin + '/api/data', {
      headers: { authorization: 'Bearer ' + jwt, cookie, 'x-demo-role': 'ADMIN' },
    })
  const principal = await identity(req())
  await t.test(
    'Un appareil approuvé dans une société ne reçoit ni les autres sociétés ni les adresses privées',
    async () => {
      const snapshotA = await scoped(principal, snapshot)
      assert.equal(snapshotA.user.role, 'COMMERCIAL')
      assert.deepEqual(
        snapshotA.orgs.map((x) => x.id),
        [a.tenant_id],
      )
      assert.equal(snapshotA.team.length, 0)
      assert.equal(snapshotA.devices.length, 0)
      assert.equal((await GET(req())).status, 200)
      assert.equal((await GET(req(''))).status, 401)
      assert.equal((await GET(req(deviceCookie + '=' + randomBytes(32).toString('hex')))).status, 403)
      await assert.rejects(scoped({ ...principal, tenant: b.tenant_id }, snapshot))
      await assert.rejects(
        scoped(principal, (tx, u) => execute(tx, u, { action: 'revokeDevice', id: approved.id })),
      )
      const team = await scoped({ ...admin, tenant: a.tenant_id }, snapshot)
      assert.ok(team.team.find((u) => u.email === address)?.last_login_at)
      assert.equal(team.devices.length, 1)
      assert.ok(!JSON.stringify(team).includes(cookie.value) && !JSON.stringify(team).includes(code))
      assert.ok(await connect())
    },
  )
  await t.test('Révocation immédiate, sans réutilisation du code précédent', async () => {
    await assert.rejects(act(b.tenant_id, { action: 'revokeDevice', id: approved.id }))
    await act(a.tenant_id, { action: 'revokeDevice', id: approved.id })
    assert.equal((await GET(req())).status, 403)
    assert.equal(await connect(), null)
    await assert.rejects(act(a.tenant_id, cmd))
  })
  await t.test('Désactiver puis réactiver le compte ne rétablit pas ses anciens appareils', async () => {
    await act(b.tenant_id, { ...cmd, id: ub.id })
    assert.ok(await connect())
    assert.equal((await GET(req())).status, 403)
    await act(b.tenant_id, { ...member, is_active: false })
    await act(b.tenant_id, member)
    assert.equal(await connect(), null)
  })
})
test('Recette locale persistante sans choix libre du rôle', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  const host = 'localhost:3000',
    origin = 'http://' + host
  Object.assign(process.env, {
    NODE_ENV: 'development',
    PS_DEMO: '1',
    ORO_PERSIST: '1',
    AUTH_SECRET: secret(),
    NEXTAUTH_URL: origin,
  })
  await ownerTx((tx) => initCompany(tx, 'Agence', address))
  assert.equal(mode(), 'local')
  assert.equal(await authorizeAddress('intrus@example.org', { origin, host }), null)
  assert.ok(await authorizeAddress(address.toUpperCase(), { origin, host }))
  assert.equal(
    (await GET(new NextRequest(origin + '/api/data', { headers: { 'x-demo-role': 'ADMIN' } }))).status,
    401,
  )
  Object.assign(process.env, { NODE_ENV: 'production' })
  assert.equal(mode(), 'off')
  assert.equal(await authorizeAddress(address, { origin, host }), null)
})
