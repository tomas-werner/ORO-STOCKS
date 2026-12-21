import { NextRequest } from 'next/server'
import { route } from '@/lib/server/http'
import { changes } from '@/lib/server/realtime'
export const dynamic = 'force-dynamic'
export const maxDuration = 60
export async function GET(req: NextRequest) {
  return route(req, (p) => changes(p, req.signal))
}
