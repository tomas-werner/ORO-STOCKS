import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { Fault, check } from '../shared'
import { identity, localDemo } from './session'
import { scoped, type Principal, type Actor, type Tx } from './db'
export const noStore = { 'Cache-Control': 'private, no-store', Vary: 'Cookie, X-Tenant' }
export function fail(error: unknown) {
  let status = 500,
    message = 'Erreur serveur. Vérifiez la configuration ou réessayez.'
  if (error instanceof Fault) {
    status = error.status
    message = error.message
  } else if (error instanceof z.ZodError) {
    status = 422
    const f = error.issues[0]
    message =
      'Valeur incorrecte (' +
      (f.path.join('.') || 'formulaire') +
      '). ' +
      (f.code === 'custom' ? f.message : 'Vérifiez les données saisies.')
  } else if (error instanceof SyntaxError) {
    status = 400
    message = 'Corps de requête invalide'
  } else {
    const raw = error as { cause?: { message?: string; code?: string }; message?: string; code?: string }
    const e = raw.cause || raw
    if (e.message?.startsWith('PS:')) {
      status = 409
      message = e.message.slice(3)
    } else if (e.code === '23505') {
      status = 409
      message = 'Doublon ou lot déjà réservé. Actualisez les données.'
    } else if (e.code === '23503') {
      status = 409
      message = 'Référence inconnue pour cette société.'
    } else if (e.code === '23514' || e.code === '22003') {
      status = 422
      message = 'Vérifiez les dates, montants et champs obligatoires.'
    } else if (e.code === '40P01' || e.code === '40001') {
      status = 409
      message = 'Opération simultanée, veuillez réessayer.'
    } else console.error('Échec ORO STOCKS', e.code || 'interne')
  }
  return NextResponse.json({ error: message }, { status, headers: noStore })
}
export async function route(req: NextRequest, fn: (p: Principal) => Promise<unknown>) {
  try {
    if (req.method !== 'GET') {
      const url = process.env.NEXTAUTH_URL ? new URL(process.env.NEXTAUTH_URL) : null
      check(
        url &&
          (req.headers.get('origin') === url.origin ||
            (localDemo() && req.headers.get('origin') === 'http://127.0.0.1:' + url.port)),
        'Origine refusée',
        403,
      )
      check(req.headers.get('x-requested-with') === 'ORO STOCKS', 'Requête invalide', 403)
      check(Number(req.headers.get('content-length') || 0) < 12000000, 'Fichier trop volumineux', 413)
    }
    const value = await fn(await identity(req))
    return value instanceof Response ? value : NextResponse.json(value, { headers: noStore })
  } catch (e) {
    return fail(e)
  }
}
export async function body(req: NextRequest) {
  const text = await req.text()
  check(text.length < 1_000_000, 'Requête trop volumineuse', 413)
  return JSON.parse(text) as unknown
}
export function post(fn: (tx: Tx, user: Actor, data: unknown) => Promise<unknown>) {
  return async (req: NextRequest) =>
    route(req, async (p) => {
      const input = await body(req)
      return scoped(p, (tx, a) => fn(tx, a, input))
    })
}
