import { checkSite } from './site'
// Recette isolée. Le client valide le certificat du mandataire HTTPS local.
import { createServer as httpsServer, request as secureRequest } from 'node:https'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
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
const host = 'oro.example.org',
  origin = 'https://' + host,
  admin = 'admin@example.org',
  agent = 'commercial@example.org'
async function tlsProxy() {
  const dir = await mkdtemp(join(tmpdir(), 'oro-tls-'))
  const priv = join(dir, 'key.pem'),
    pub = join(dir, 'cert.pem')
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-sha256',
        '-nodes',
        '-days',
        '1',
        '-keyout',
        priv,
        '-out',
        pub,
        '-subj',
        '/CN=' + host,
        '-addext',
        'subjectAltName=DNS:' + host,
      ],
      { stdio: 'ignore' },
    )
    const cert = await readFile(pub)
    const server = httpsServer(
      { cert, key: await readFile(priv), minVersion: 'TLSv1.2' },
      (req, res) => {
        const upstream = request(
          {
            hostname: '127.0.0.1',
            port,
            method: req.method,
            path: req.url,
            headers: {
              ...req.headers,
              host,
              'x-forwarded-proto': 'https',
            },
          },
          (r) => {
            res.writeHead(r.statusCode || 502, {
              ...r.headers,
              'strict-transport-security': 'max-age=86400',
            })
            r.pipe(res)
          },
        )
        upstream.on('error', () => {
          res.writeHead(502)
          res.end()
        })
        req.pipe(upstream)
      },
    )
    await new Promise<void>((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', () => ok()))
    const bound = server.address()
    assert.ok(bound && typeof bound !== 'string')
    return { server, cert, port: bound.port }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
const pg = await temporaryDatabase()
Object.assign(process.env, {
  AUTH_SECRET: randomBytes(48).toString('hex'),
  ADMIN_EMAIL: admin,
  COMPANY_NAME: 'Agence',
  NEXTAUTH_URL: origin,
  PS_DEMO: '0',
})
await ownerTx((tx) => initCompany(tx, 'Agence', admin))
const proxy = await tlsProxy()
const p = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)],
  { stdio: 'inherit', env: { ...process.env, DIRECT_URL: '', NODE_ENV: 'production' } },
)
function client() {
  const cookies = new Map<string, string>()
  const send = (path: string, data?: Record<string, unknown> | FormData, form = false) =>
    (async () => {
      const payload = data instanceof FormData ? new Response(data) : null
      const binary = payload ? Buffer.from(await payload.arrayBuffer()) : undefined
      return new Promise<any>((resolve, reject) => {
        const body =
          binary ??
          (data
            ? form
              ? new URLSearchParams(data as Record<string, string>).toString()
              : JSON.stringify(data)
            : undefined)
        const req = secureRequest(
          {
            hostname: '127.0.0.1',
            port: proxy.port,
            ca: proxy.cert,
            servername: host,
            rejectUnauthorized: true,
            agent: false,
            path: '/api/' + path,
            method: data ? 'POST' : 'GET',
            headers: {
              host,
              origin,
              'X-Requested-With': 'ORO STOCKS',
              'Content-Type':
                payload?.headers.get('content-type') ||
                (form ? 'application/x-www-form-urlencoded' : 'application/json'),
              cookie: Array.from(cookies)
                .map(([k, v]) => k + '=' + v)
                .join('; '),
            },
          },
          (r) => {
            if (!('encrypted' in r.socket && r.socket.encrypted)) {
              reject(Error('HTTPS absent'))
              return
            }
            for (const c of r.headers['set-cookie'] || []) {
              if (
                (c.includes('session-token=') || c.startsWith('__Host-oro-browser=')) &&
                !['secure', 'httponly', 'samesite=lax'].every((v) =>
                  c.toLowerCase().split(/;\s*/).includes(v),
                )
              ) {
                reject(Error('Attribut de cookie manquant'))
                return
              }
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
    })()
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
  await checkSite(origin, proxy)
  console.log('OK site HTTPS, cookie sécurisé, URL de connexion et refus anonyme')
  const [providerStatus, providers] = await a.send('auth/providers')
  assert.equal(providerStatus, 200)
  assert.deepEqual(Object.keys(providers), ['oro'])
  console.log('OK HTTPS local avec certificat vérifié et méthode unique par adresse')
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
  const clients = new Map<string, ReturnType<typeof client>>()
  for (const role of ['DAF', 'JURIDIQUE', 'COMPTABLE']) {
    const c = client(),
      email = role.toLowerCase() + '@example.org'
    const [status, user] = await a.send('actions', {
      action: 'user',
      name: role,
      email,
      role,
      is_active: true,
    })
    assert.equal(status, 200)
    const [, challenge] = await c.send('access', { email })
    assert.equal(
      (
        await a.send('actions', {
          action: 'approveDevice',
          id: user.id,
          code: challenge.code,
          label: role,
        })
      )[0],
      200,
    )
    assert.equal(await c.login(email), 200)
    const [, snapshot] = await c.send('data')
    assert.equal(snapshot.user.role, role)
    assert.equal(snapshot.team.length, 0)
    assert.equal((await c.send('actions', { action: 'revokeDevice', id: d.id }))[0], 403)
    clients.set(role, c)
  }
  const [, project] = await a.send('actions', {
    action: 'project',
    name: 'Test',
    city: 'Fès',
    tf_mere: 'TEST/001',
  })
  const unit = {
    action: 'unit',
    project_id: project.id,
    lot_code: 'TEST-001',
    kind: 'Appartement',
    tf_individuel: 'TEST / 002',
    area: 73,
    base_price: 950000,
    availableConfirmed: true,
  }
  const legal = clients.get('JURIDIQUE')!
  for (const diff of [{ availableConfirmed: false }, { base_price: 0 }, { tf_individuel: '' }]) {
    assert.equal((await legal.send('actions', { ...unit, ...diff }))[0], 422)
  }
  assert.equal((await b.send('actions', unit))[0], 403)
  assert.equal((await clients.get('COMPTABLE')!.send('actions', unit))[0], 403)
  assert.equal((await legal.send('actions', unit))[0], 200)
  assert.equal(
    (await legal.send('actions', { ...unit, lot_code: 'TEST-002', tf_individuel: 'test/002' }))[0],
    409,
  )
  assert.equal((await b.send('data'))[1].units.length, 1)
  console.log('OK cinq rôles, liste privée, contrôle de disponibilité et refus du titre en double')
  const template = await readFile('public/modele-lots-valide.csv', 'utf8')
  const prepare = (contents: string, confirmation?: string) => {
    const f = new FormData()
    f.set('project', project.id)
    f.set('file', new File([contents], 'stock.csv'))
    if (confirmation) {
      f.set('confirmation', confirmation)
      f.set('availableConfirmed', 'on')
    }
    return legal.send('import', f)
  }
  const lines =
    template +
    'P-02;A/003;Parking;18;85000;Disponible;TEST/001\nP-03;A/004;Parking;14;75000;Disponible;test / 001'
  assert.equal((await prepare(lines.replace('test / 001', 'TEST/002')))[0], 409)
  assert.equal(
    (await prepare(lines.replace('availability', 'statut').replace('Disponible', 'Vendu')))[0],
    400,
  )
  assert.equal(
    (await prepare('lot_code;tf_individuel;kind;area;base_price\nP-02;A/003;Parking;18;85000'))[0],
    422,
  )
  const [readyCode, report] = await prepare(lines)
  assert.equal(readyCode, 200)
  assert.equal(report.total, '160 000,00')
  assert.equal(report.mix.Parking, 2)
  assert.match(report.sha256, /^[a-f0-9]{64}$/)
  assert.equal((await prepare(lines + '\n', report.confirmation))[0], 409)
  assert.equal((await a.send('data'))[1].units.length, 1)
  assert.equal((await prepare(lines, report.confirmation))[0], 200)
  assert.equal((await a.send('data'))[1].units.length, 3)
  const audit = (await a.send('data'))[1].audit
  assert.ok(
    audit.some(
      (e: { action: string; details: { sha256?: string } }) =>
        e.action === 'IMPORT' && e.details.sha256 === report.sha256,
    ),
  )
  console.log('OK empreinte du fichier, répartition des lots et preuve dans le journal')
  console.log('OK import HTTPS, TF mère, disponibilité, contrôle sans écriture et confirmation')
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
  proxy.server.close()
  proxy.server.closeAllConnections()
  p.kill('SIGTERM')
  await pg.stop()
}
