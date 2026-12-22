import { request } from 'node:https'
import type { IncomingHttpHeaders } from 'node:http'
type Page = { status: number | undefined; headers: IncomingHttpHeaders; body: string }
type Transport = { cert: Buffer; port: number }

function read(origin: URL, path: string, local?: Transport): Promise<Page> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: local ? '127.0.0.1' : origin.hostname,
        port: local?.port || origin.port || 443,
        servername: origin.hostname,
        ca: local?.cert,
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
        path,
        method: 'GET',
        headers: { host: origin.host, accept: 'application/json' },
        agent: false,
        signal: AbortSignal.timeout(15000),
      },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('error', reject)
        res.on('data', (part) => {
          body += part
          if (body.length > 1000000) res.destroy(Error('Réponse trop longue'))
        })
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
      },
    )
    req.on('error', reject)
    req.end()
  })
}

export async function checkSite(url: string, local?: Transport) {
  const origin = new URL(url)
  if (origin.protocol !== 'https:' || origin.origin !== url) throw Error('Origine HTTPS incorrecte')
  const home = await read(origin, '/', local)
  if (
    home.status !== 200 ||
    !home.body.includes('ORO-STOCKS') ||
    home.headers['x-content-type-options'] !== 'nosniff' ||
    !/(?:^|;)\s*max-age=[1-9]\d*/i.test(home.headers['strict-transport-security'] || '')
  )
    throw Error('Accueil ou en-têtes HTTPS incorrects')
  const team = await read(origin, '/domaine.html', local)
  if (team.status !== 200 || !team.body.includes('ORO-STOCKS') || !team.body.includes('/_next/'))
    throw Error('Lien de l’équipe indisponible')
  const providers = await read(origin, '/api/auth/providers', local)
  const methods = JSON.parse(providers.body)
  if (
    providers.status !== 200 ||
    Object.keys(methods).length !== 1 ||
    methods.oro?.type !== 'credentials' ||
    methods.oro.callbackUrl !== url + '/api/auth/callback/oro'
  )
    throw Error('Méthode ou URL de connexion incorrecte')
  const csrf = await read(origin, '/api/auth/csrf', local)
  const cookie = csrf.headers['set-cookie']?.find((c) => c.startsWith('__Host-next-auth.csrf-token='))
  if (
    csrf.status !== 200 ||
    !JSON.parse(csrf.body).csrfToken ||
    !cookie ||
    !['secure', 'httponly', 'samesite=lax', 'path=/'].every((k) =>
      cookie.toLowerCase().split(/;\s*/).includes(k),
    )
  )
    throw Error('Cookie de connexion invalide')
  const data = await read(origin, '/api/data', local)
  if (
    data.status !== 401 ||
    !data.headers['cache-control']?.includes('no-store') ||
    !JSON.parse(data.body).error
  )
    throw Error('Refus de lecture anonyme non établi')
}
