import Client from '../components/Client'
import { localDemo } from '../lib/server/session'
export const dynamic = 'force-dynamic'
export default function Page() {
  return (
    <Client
      demo={localDemo()}
      persistent={localDemo() && process.env.ORO_PERSIST === '1'}
      configured={
        !!(
          process.env.DATABASE_URL &&
          process.env.GOOGLE_CLIENT_ID &&
          process.env.GOOGLE_CLIENT_SECRET &&
          process.env.AUTH_SECRET &&
          process.env.NEXTAUTH_URL
        )
      }
    />
  )
}
