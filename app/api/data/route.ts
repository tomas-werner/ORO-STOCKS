import { NextRequest } from 'next/server'
import { route } from '@/lib/server/http'
import { scoped } from '@/lib/server/db'
import { snapshot } from '@/lib/server/read'
export async function GET(req: NextRequest) {
  return route(req, (p) => scoped(p, snapshot))
}
