import type { NextAuthOptions } from 'next-auth'
import GoogleModule from 'next-auth/providers/google'
import { getToken } from 'next-auth/jwt'
import type { NextRequest } from 'next/server'
import { login, type Principal } from './db'
import { Fault, check, roles } from '../shared'
import { z } from 'zod'
const Google =
  typeof GoogleModule === 'function'
    ? GoogleModule
    : (GoogleModule as { default: typeof GoogleModule }).default
export const options: NextAuthOptions = {
  secret: process.env.AUTH_SECRET,
  session: { strategy: 'jwt', maxAge: 8 * 3600 },
  pages: { error: '/' },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID || '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      authorization: { params: { prompt: 'select_account', scope: 'openid email profile' } },
    }),
  ],
  callbacks: {
    async signIn({ account, profile }) {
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
    async jwt({ token, account }) {
      if (account) token.sub = account.providerAccountId
      return token
    },
  },
}
export function localDemo() {
  if (process.env.NODE_ENV !== 'development' || process.env.PS_DEMO !== '1' || !process.env.DATABASE_URL)
    return false
  const url = new URL(process.env.DATABASE_URL)
  return url.hostname === '127.0.0.1' && url.pathname === '/oro_stocks_demo'
}
export async function identity(req: NextRequest): Promise<Principal> {
  const raw = req.headers.get('x-tenant')
  const tenant = raw ? z.uuid().parse(raw) : undefined
  if (localDemo() && ['localhost', '127.0.0.1'].includes(req.nextUrl.hostname)) {
    const role = z.enum(roles).parse(req.headers.get('x-demo-role') || 'ADMIN')
    return {
      email: 'orostocks.demo.' + role.toLowerCase() + '@gmail.com',
      sub: 'local-' + role,
      tenant,
    }
  }
  if (!process.env.AUTH_SECRET) throw new Fault('Authentification à configurer', 503)
  const token = await getToken({ req, secret: process.env.AUTH_SECRET })
  check(token?.sub && token.email, 'Connexion Google requise', 401)
  return { email: token.email.toLowerCase(), sub: token.sub, tenant }
}
