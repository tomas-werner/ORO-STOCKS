import { NextRequest } from 'next/server'
import { route } from '@/lib/server/http'
import { allow } from '@/lib/shared'
import { scoped } from '@/lib/server/db'
import { parseUnits, importUnits } from '@/lib/server/files'
export async function POST(req: NextRequest) {
  return route(req, async (p) => {
    await scoped(p, async (_, u) => allow(u.role, 'JURIDIQUE'))
    const form = await req.formData()
    const rows = await parseUnits(form.get('file') as File, String(form.get('project')))
    return scoped(p, (tx, a) => importUnits(tx, a, rows))
  })
}
