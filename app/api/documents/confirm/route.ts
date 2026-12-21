import { NextRequest } from 'next/server'
import { route, body } from '@/lib/server/http'
import { localDemo } from '@/lib/server/session'
import { confirm } from '@/lib/server/documents'
export async function POST(req: NextRequest) {
  return route(req, async (p) => {
    if (localDemo()) {
      const form = await req.formData()
      return confirm(p, JSON.parse(String(form.get('proof'))), form.get('file') as File)
    }
    return confirm(p, await body(req))
  })
}
