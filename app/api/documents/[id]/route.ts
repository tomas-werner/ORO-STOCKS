import { NextRequest } from 'next/server'
import { route } from '@/lib/server/http'
import { deliver } from '@/lib/server/documents'
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return route(req, async (p) => deliver(p, (await ctx.params).id, req.nextUrl.searchParams))
}
