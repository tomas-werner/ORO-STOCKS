import type { NextAuthOptions } from 'next-auth'
import CredentialsModule from 'next-auth/providers/credentials'
import { getToken } from 'next-auth/jwt'
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { demoAccount, startAccess, type Principal } from './db'
import { Fault, check, roles } from '../shared'
import { z } from 'zod'
import { mode, sameOrigin } from './mode'
import { address, deviceCookie, deviceHash } from './pairing'
export { localDemo } from './mode'

const Credentials =
  typeof CredentialsModule === 'function'
    ? CredentialsModule
    : (CredentialsModule as { default: typeof CredentialsModule }).default

export async function authorizeAddress(
  raw: unknown,
  headers: Record<string, string> | undefined,
  totpCode?: unknown,
) {
  const result = address.safeParse(raw),
    current = mode()
  if (
    !result.success ||
    !sameOrigin(headers?.origin, headers?.host) ||
    (current !== 'local' && current !== 'device')
  )
    return null
  const email = result.data
  const cookie = new NextRequest('https://localhost', { headers }).cookies.get(deviceCookie)?.value
  if (current === 'device' && !cookie) return null
  const fingerprint = current === 'device' ? deviceHash(email, cookie!) : undefined
  const code = typeof totpCode === 'string' && /^\d{6}$/.test(totpCode.trim()) ? totpCode.trim() : undefined
  const grants = await startAccess(email, { mode: current, grants: [], fingerprint }, code)
  return grants.length ? { id: randomUUID(), email, oro: { mode: current, grants } } : null
}
const emailProvider = Credentials({
  id: 'oro',
  name: 'Adresse autorisée',
  credentials: {
    email: { type: 'email', label: 'Adresse e-mail' },
    totp: { type: 'text', label: 'Code d’authentification (si activé)' },
  },
  async authorize(credentials, req) {
    try {
      return await authorizeAddress(credentials?.email, req.headers, credentials?.totp)
    } catch {
      return null
    }
  },
})
export const options: NextAuthOptions = {
  secret: process.env.AUTH_SECRET,
  session: { strategy: 'jwt', maxAge: 8 * 3600 },
  pages: { error: '/', signIn: '/' },
  providers: [emailProvider],
  callbacks: {
    async signIn({ account, user }) {
      return account?.provider === 'oro' && account.type === 'credentials' && 'oro' in user
    },
    async jwt({ token, account, user }) {
      if (account) token.sub = account.providerAccountId
      if (account?.provider === 'oro' && user && 'oro' in user) token.oro = user.oro
      return token
    },
  },
}
const access = z.object({ mode: z.enum(['device', 'local']), grants: z.array(z.uuid()).nonempty() })
export async function identity(req: NextRequest): Promise<Principal> {
  const raw = req.headers.get('x-tenant'),
    tenant = raw ? z.uuid().parse(raw) : undefined
  const current = mode()
  if (current === 'demo' && ['localhost', '127.0.0.1'].includes(req.nextUrl.hostname)) {
    const role = z.enum(roles).parse(req.headers.get('x-demo-role') || 'ADMIN')
    return { ...(await demoAccount('orostocks.demo.' + role.toLowerCase() + '@gmail.com')), tenant }
  }
  if (!process.env.AUTH_SECRET || current === 'off')
    throw new Fault('Authentification à configurer', 503)
  const token = await getToken({ req, secret: process.env.AUTH_SECRET })
  check(token?.sub && token.email, 'Connexion requise', 401)
  const principal = { email: token.email.toLowerCase(), tenant }
  const result = access.safeParse(token.oro)
  check(result.success && result.data.mode === current, 'Session invalide', 401)
  const fingerprint =
    current === 'device'
      ? deviceHash(principal.email, req.cookies.get(deviceCookie)?.value || '')
      : undefined
  return { ...principal, access: { ...result.data, fingerprint } }
}
