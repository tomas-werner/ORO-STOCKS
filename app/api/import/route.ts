import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import { route } from '@/lib/server/http'
import { allow, check } from '@/lib/shared'
import { scoped } from '@/lib/server/db'
import { parseUnits } from '@/lib/server/files'
import { inspectStock } from '@/lib/server/stock-check'
export async function POST(req: NextRequest) {
  return route(req, async (p) => {
    await scoped(p, async (_, u) => allow(u.role, 'JURIDIQUE'))
    const form = await req.formData()
    const file = form.get('file') as File
    const rows = await parseUnits(file, String(form.get('project')))
    const digest = createHash('sha256')
      .update(new Uint8Array(await file.arrayBuffer()))
      .digest('hex')
    const confirmation = form.get('confirmation')
    if (confirmation !== null)
      check(form.get('availableConfirmed') === 'on', 'Confirmez la disponibilité des lots.', 422)
    return scoped(p, (tx, a) =>
      inspectStock(tx, a, rows, confirmation === null ? null : String(confirmation), digest),
    )
  })
}
