import { NextRequest, NextResponse } from 'next/server'
import { check } from '@/lib/shared'
import { body, fail, noStore } from '@/lib/server/http'
import { portalAction } from '@/lib/server/portal'
import { localDemo } from '@/lib/server/session'

// Portail acquéreur : accès par jeton personnel (empreinte seule en base),
// sans compte équipe. Même origine exigée, réponses jamais mises en cache.
export async function POST(req: NextRequest) {
  try {
    const url = process.env.NEXTAUTH_URL ? new URL(process.env.NEXTAUTH_URL) : null
    const origin = req.headers.get('origin')
    check(
      !url ||
        origin === url.origin ||
        (localDemo() && origin === 'http://127.0.0.1:' + url.port) ||
        origin === 'http://localhost:' + url.port ||
        origin === 'http://127.0.0.1:' + url.port,
      'Origine refusée',
      403,
    )
    check(req.headers.get('x-requested-with') === 'ORO STOCKS', 'Requête invalide', 403)
    const value = await portalAction(await body(req))
    return NextResponse.json(value, { headers: noStore })
  } catch (e) {
    return fail(e)
  }
}
