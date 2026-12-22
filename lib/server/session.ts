import type { NextAuthOptions } from 'next-auth'
import GoogleModule from 'next-auth/providers/google'
import CredentialsModule from 'next-auth/providers/credentials'
import { getToken } from 'next-auth/jwt'
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { login, startAccess, type Principal } from './db'
import { Fault, check, roles } from '../shared'
import { z } from 'zod'
import { mode, sameOrigin } from './mode'
import { address, deviceCookie, deviceHash } from './pairing'
export { localDemo } from './mode'

const Google =
  typeof GoogleModule === 'function'
    ? GoogleModule
    : (GoogleModule as { default: typeof GoogleModule }).default
const Credentials =
  typeof CredentialsModule === 'function'
    ? CredentialsModule
    : (CredentialsModule as { default: typeof CredentialsModule }).default

export async function authorizeAddress(raw: unknown, headers: Record<string, string> | undefined) {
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
  const grants = await startAccess(email, { mode: current, grants: [], fingerprint })
  return grants.length ? { id: randomUUID(), email, oro: { mode: current, grants } } : null
}
const emailProvider = Credentials({
  id: 'oro',
  name: 'Adresse autorisée',
  credentials: { email: { type: 'email', label: 'Adresse e-mail' } },
  async authorize(credentials, req) {
    try {
      return await authorizeAddress(credentials?.email, req.headers)
    } catch {
      return null
    }
  },
})
export const options: NextAuthOptions = {
  secret: process.env.AUTH_SECRET,
  session: { strategy: 'jwt', maxAge: 8 * 3600 },
  pages: { error: '/', signIn: '/' },
  providers:
    mode() === 'google'
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
            authorization: { params: { prompt: 'select_account', scope: 'openid email profile' } },
          }),
        ]
      : [emailProvider],
  callbacks: {
    async signIn({ account, profile, user }) {
      if (account?.provider === 'oro') return account.type === 'credentials' && 'oro' in user
      const p = profile as
        { email?: string; email_verified?: boolean; sub?: string; picture?: string } | undefined
      if (
        !p?.email ||
        !p.sub ||
        account?.provider !== 'google' ||
        account.providerAccountId !== p.sub ||
        !process.env.AUTH_SECRET
      )
        return false
      return login(p.email, p.sub, p.picture || null, p.email_verified === true)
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
    return { email: 'orostocks.demo.' + role.toLowerCase() + '@gmail.com', sub: 'local-' + role, tenant }
  }
  if (!process.env.AUTH_SECRET || current === 'off')
    throw new Fault('Authentification à configurer', 503)
  const token = await getToken({ req, secret: process.env.AUTH_SECRET })
  check(token?.sub && token.email, 'Connexion requise', 401)
  const principal = { email: token.email.toLowerCase(), sub: token.sub, tenant }
  if (current === 'google' && !token.oro) return principal
  const result = access.safeParse(token.oro)
  check(result.success && result.data.mode === current, 'Session invalide', 401)
  const fingerprint =
    current === 'device'
      ? deviceHash(principal.email, req.cookies.get(deviceCookie)?.value || '')
      : undefined
  return { ...principal, access: { ...result.data, fingerprint } }
}
