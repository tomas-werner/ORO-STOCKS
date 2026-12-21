import NextAuth from 'next-auth'
import { options } from '@/lib/server/session'
const handler = NextAuth(options)
export { handler as GET, handler as POST }
