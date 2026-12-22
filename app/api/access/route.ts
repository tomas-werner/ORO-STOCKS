import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { check } from '@/lib/shared'
import { mode, sameOrigin } from '@/lib/server/mode'
import { noStore, fail, body } from '@/lib/server/http'
import { address, deviceCookie, pairingCode } from '@/lib/server/pairing'
import { z } from 'zod'

// Aucune consultation de la liste des comptes et aucune écriture avant approbation.
export async function POST(req: NextRequest) {
  try {
    check(
      mode() === 'device' &&
        sameOrigin(req.headers.get('origin') || '', req.headers.get('host') || '') &&
        req.headers.get('x-requested-with') === 'ORO STOCKS',
      'Accès refusé',
      403,
    )
    check(Number(req.headers.get('content-length') || 0) < 2048, 'Requête trop grande', 413)
    const { email } = z.object({ email: address }).parse(await body(req))
    const previous = req.cookies.get(deviceCookie)?.value || ''
    const value = /^[a-f0-9]{64}$/.test(previous) ? previous : randomBytes(32).toString('hex')
    const response = NextResponse.json({ code: pairingCode(email, value) }, { headers: noStore })
    response.cookies.set(deviceCookie, value, {
      httpOnly: true,
      secure: true,
      path: '/',
      sameSite: 'lax',
      maxAge: 180 * 86400,
    })
    return response
  } catch (e) {
    return fail(e)
  }
}
