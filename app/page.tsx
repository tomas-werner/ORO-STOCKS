import Client from '../components/Client'
import { mode } from '../lib/server/mode'
export const dynamic = 'force-dynamic'
export default function Page() {
  return <Client mode={mode()} />
}
