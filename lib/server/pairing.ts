import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { check, Fault } from '../shared'

export const address = z.string().trim().toLowerCase().pipe(z.email().max(254))
export const deviceCookie = '__Host-oro-browser'
function mac(...parts: (string | number)[]) {
  const secret = process.env.AUTH_SECRET
  check(secret && secret.length >= 32, 'Secret serveur à configurer', 503)
  return createHmac('sha256', secret)
    .update(JSON.stringify(['oro-device-v1', ...parts]))
    .digest('hex')
}
function browserId(email: string, cookie: string) {
  check(/^[0-9a-f]{64}$/.test(cookie), 'Navigateur non associé', 401)
  return mac('id', email, cookie).slice(0, 16)
}
export function deviceHash(email: string, cookie: string) {
  return mac('saved', email, browserId(email, cookie))
}
// Le code remis à l’administrateur ne permet pas de reproduire le cookie du navigateur.
export function pairingCode(email: string, cookie: string) {
  const id = browserId(email, cookie)
  const minute = Math.floor(Date.now() / 60000)
  const proof = mac('approval', email, id, minute).slice(0, 12)
  return (id + proof).toUpperCase().match(/.{4}/g)!.join('-')
}
export function verifyCode(email: string, raw: string) {
  const code = raw.replace(/[\s-]/g, '').toLowerCase()
  const msg = 'Code incorrect ou expiré. Demandez un nouveau code à l’utilisateur.'
  check(/^[a-f0-9]{28}$/.test(code), msg)
  const id = code.slice(0, 16),
    now = Math.floor(Date.now() / 60000)
  for (let m = now; m > now - 10; m--) {
    const proof = mac('approval', email, id, m).slice(0, 12)
    if (timingSafeEqual(Buffer.from(proof), Buffer.from(code.slice(16))))
      return { fingerprint: mac('saved', email, id), issued: new Date(m * 60000).toISOString() }
  }
  throw new Fault(msg)
}
