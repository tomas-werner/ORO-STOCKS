// Serveur de production en boucle locale. Le client simule le mandataire HTTPS.
import { createServer } from 'node:net'
import { temporaryDatabase } from '../scripts/local'
import { ownerTx, initCompany } from '../scripts/database'
import { randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { request } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
const socket = createServer()
await new Promise<void>((ok, fail) => socket.once('error', fail).listen(0, '127.0.0.1', () => ok()))
const info = socket.address()
assert.ok(info && typeof info !== 'string')
const port = info.port
await new Promise<void>((ok) => socket.close(() => ok()))
const pg = await temporaryDatabase()
const host = 'oro.example.org',
  origin = 'https://' + host,
  admin = 'admin@example.org',
  agent = 'commercial@example.org'
Object.assign(process.env, {
  AUTH_SECRET: randomBytes(48).toString('hex'),
  ADMIN_EMAIL: admin,
  COMPANY_NAME: 'Agence',
  NEXTAUTH_URL: origin,
  ORO_AUTH_MODE: 'device',
  PS_DEMO: '0',
})
await ownerTx((tx) => initCompany(tx, 'Agence', admin))
const p = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)],
  { stdio: 'inherit', env: { ...process.env, DIRECT_URL: '', NODE_ENV: 'production' } },
)
function client() {
  const cookies = new Map<string, string>()
  const send = (path: string, data?: Record<string, unknown>, form = false) =>
    new Promise<any>((resolve, reject) => {
      const body = data
        ? form
          ? new URLSearchParams(data as Record<string, string>).toString()
          : JSON.stringify(data)
        : undefined
      const req = request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/' + path,
          method: data ? 'POST' : 'GET',
          headers: {
            host,
            origin,
            'x-forwarded-proto': 'https',
            'X-Requested-With': 'ORO STOCKS',
            'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
            cookie: Array.from(cookies)
              .map(([k, v]) => k + '=' + v)
              .join('; '),
          },
        },
        (r) => {
          for (const c of r.headers['set-cookie'] || []) {
            const [k, v] = c.split(';')[0].split('=')
            if (v) cookies.set(k, v)
            else cookies.delete(k)
          }
          let raw = ''
          r.on('data', (x) => (raw += x))
          r.on('end', () => {
            try {
              resolve([r.statusCode, JSON.parse(raw)])
            } catch {
              reject(Error(path + ' unexpected ' + r.statusCode))
            }
          })
        },
      )
      req.on('error', reject)
      req.end(body)
    })
  async function login(email: string) {
    const [, csrf] = await send('auth/csrf')
    const [status, value] = await send(
      'auth/callback/oro',
      { email, csrfToken: csrf.csrfToken, callbackUrl: origin + '/', json: 'true' },
      true,
    )
    console.log('Connexion', status, new URL(value.url).pathname)
    return status
  }
  return { send, login }
}
try {
  const a = client(),
    b = client()
  let ready = false
  for (let i = 0; i < 80; i++) {
    try {
      await a.send('auth/csrf')
      ready = true
      break
    } catch {
      await wait(250)
    }
  }
  assert.ok(ready)
  assert.equal(await a.login(admin), 401)
  const [status, pair] = await a.send('access', { email: admin })
  assert.equal(status, 200)
  const init = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/approve-device.ts'], {
    input: pair.code + '\n',
    encoding: 'utf8',
  })
  assert.equal(init.status, 0, init.stderr)
  assert.equal(await a.login(admin), 200)
  assert.equal((await a.send('data'))[1].user.role, 'ADMIN')
  const [ok, r] = await a.send('actions', {
    action: 'user',
    name: 'Service vente',
    email: agent,
    role: 'COMMERCIAL',
    is_active: true,
  })
  assert.equal(ok, 200)
  const [, next] = await b.send('access', { email: agent })
  assert.equal(await b.login(agent), 401)
  const [accepted, d] = await a.send('actions', {
    action: 'approveDevice',
    id: r.id,
    label: 'Portable',
    code: next.code,
  })
  assert.equal(accepted, 200)
  assert.equal(await b.login(agent), 200)
  assert.equal((await b.send('data'))[1].user.role, 'COMMERCIAL')
  assert.equal((await b.send('data'))[1].team.length, 0)
  const [, csrf] = await b.send('auth/csrf')
  await b.send(
    'auth/signout',
    { csrfToken: csrf.csrfToken, callbackUrl: origin + '/', json: 'true' },
    true,
  )
  assert.equal((await b.send('data'))[0], 401)
  assert.equal(await b.login(agent), 200)
  assert.equal((await a.send('actions', { action: 'revokeDevice', id: d.id }))[0], 200)
  assert.equal((await b.send('data'))[0], 403)
  assert.equal(await b.login(agent), 401)
  console.log(
    'OK validation initiale, compte professionnel, activation, déconnexion, reconnexion, révocation',
  )
} finally {
  p.kill('SIGTERM')
  await pg.stop()
}
