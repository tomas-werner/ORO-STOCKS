export function localDemo() {
  if (process.env.NODE_ENV !== 'development' || process.env.PS_DEMO !== '1' || !process.env.DATABASE_URL)
    return false
  const url = new URL(process.env.DATABASE_URL)
  return url.hostname === '127.0.0.1' && url.pathname === '/oro_stocks_demo'
}
export function mode() {
  if (localDemo()) return process.env.ORO_PERSIST === '1' ? 'local' : 'demo'
  if (
    !process.env.DATABASE_URL ||
    !process.env.NEXTAUTH_URL ||
    (process.env.AUTH_SECRET?.length || 0) < 32
  )
    return 'off'
  if (process.env.ORO_AUTH_MODE === 'google')
    return process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? 'google' : 'off'
  return process.env.NEXTAUTH_URL.startsWith('https://') ? 'device' : 'off'
}
export type Mode = ReturnType<typeof mode>
export function sameOrigin(origin?: string, host?: string) {
  if (!origin || !host || !process.env.NEXTAUTH_URL) return false
  const url = new URL(process.env.NEXTAUTH_URL)
  if (localDemo())
    return [url.origin, 'http://127.0.0.1:' + url.port].includes(origin) && new URL(origin).host === host
  return origin === url.origin && host === url.host
}
