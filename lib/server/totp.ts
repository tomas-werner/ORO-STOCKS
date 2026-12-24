import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { check, Fault } from '../shared'
import { base32Encode, verifyTotpCounter } from '../production'

// Version 1.8.0 — second facteur TOTP branché à la connexion.
// Le secret (base32, affiché une seule fois à l'enrôlement) est chiffré au
// repos en AES-256-GCM, comme la CIN : clé TOTP_ENCRYPTION_KEY (32 octets
// base64, `openssl rand -base64 32`) uniquement dans l'environnement
// serveur, jamais commitée, jamais renvoyée après l'enrôlement. AAD
// société+utilisateur : un chiffré copié sur une autre ligne ne se
// déchiffre pas. Rotation : nouvelle clé + nouvel TOTP_ENCRYPTION_KEY_ID,
// ancienne clé dans TOTP_ENCRYPTION_KEY_PREVIOUS le temps de ré-enrôler.
// Repli si téléphone perdu ou clé illisible : un administrateur de la
// société réinitialise le TOTP de l'utilisateur (motif + audit), puis
// l'utilisateur se ré-enrôle. Sans clé configurée, l'enrôlement est refusé
// et un TOTP déjà activé bloque la connexion de cette société (fermé par
// défaut) jusqu'à restauration de la clé ou réinitialisation admin.

function keyFromEnv(name: string, required: boolean) {
  const raw = process.env[name]
  if (!raw) {
    check(!required, 'TOTP_ENCRYPTION_KEY à configurer sur le serveur (32 octets en base64)', 503)
    return null
  }
  const key = Buffer.from(raw, 'base64')
  check(
    key.length === 32,
    name + ' invalide : 32 octets en base64 attendus (openssl rand -base64 32)',
    503,
  )
  return key
}

export const totpEncryptionConfigured = () => {
  try {
    return !!keyFromEnv('TOTP_ENCRYPTION_KEY', false)
  } catch {
    return false
  }
}

const aad = (tenant_id: string, user_id: string) => Buffer.from(`oro-totp:${tenant_id}:${user_id}`)

export type TotpRow = {
  id: string
  totp_ciphertext: string | null
  totp_iv: string | null
  totp_tag: string | null
  totp_key_id: string | null
  totp_enabled_at: string | null
  totp_last_counter: number | null
}

export function generateTotpSecret() {
  return base32Encode(randomBytes(20))
}

export function totpUri(secret: string, email: string, issuer = 'ORO-STOCKS') {
  const label = encodeURIComponent(issuer + ':' + email)
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`
}

export function encryptTotpSecret(tenant_id: string, user_id: string, secret: string) {
  const key = keyFromEnv('TOTP_ENCRYPTION_KEY', true)!
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(aad(tenant_id, user_id))
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return {
    totp_ciphertext: ciphertext.toString('base64'),
    totp_iv: iv.toString('base64'),
    totp_tag: cipher.getAuthTag().toString('base64'),
    totp_key_id: process.env.TOTP_ENCRYPTION_KEY_ID || 'v1',
  }
}

export function decryptTotpSecret(tenant_id: string, user: TotpRow) {
  check(
    user.totp_ciphertext && user.totp_iv && user.totp_tag,
    'Aucun secret TOTP enregistré pour ce compte',
    404,
  )
  const keys = [
    keyFromEnv('TOTP_ENCRYPTION_KEY', true)!,
    keyFromEnv('TOTP_ENCRYPTION_KEY_PREVIOUS', false),
  ].filter(Boolean) as Buffer[]
  for (const key of keys) {
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(user.totp_iv!, 'base64'))
      decipher.setAAD(aad(tenant_id, user.id))
      decipher.setAuthTag(Buffer.from(user.totp_tag!, 'base64'))
      return Buffer.concat([
        decipher.update(Buffer.from(user.totp_ciphertext!, 'base64')),
        decipher.final(),
      ]).toString('utf8')
    } catch {
      // Clé suivante (rotation) ; échec final ci-dessous sans détail.
    }
  }
  throw new Fault(
    'Secret TOTP illisible : clé absente ou différente (voir TOTP_ENCRYPTION_KEY_PREVIOUS) ou réinitialisation par un administrateur',
    503,
  )
}

// Vérifie un code contre le secret chiffré. Retourne le compteur accepté,
// ou null. Un compteur déjà utilisé (rejeu dans la fenêtre) est refusé.
export function verifyUserTotp(
  tenant_id: string,
  user: TotpRow,
  code: string | undefined,
  atMs = Date.now(),
) {
  if (!code) return null
  let secret: string
  try {
    secret = decryptTotpSecret(tenant_id, user)
  } catch {
    return null
  }
  const counter = verifyTotpCounter(secret, code.trim(), atMs)
  if (counter === null) return null
  if (user.totp_last_counter !== null && counter <= user.totp_last_counter) return null
  return counter
}
