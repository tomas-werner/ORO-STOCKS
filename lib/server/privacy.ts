import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { check, Fault } from '../shared'
import { maskCin, normalizeCin, validCin } from '../privacy'

// Loi 09-08 — chiffrement de la CIN au repos. AES-256-GCM, IV aléatoire par
// acquéreur, AAD société+acquéreur (un chiffré copié sur une autre ligne ne
// se déchiffre pas). La clé vit uniquement dans l'environnement serveur :
// CIN_ENCRYPTION_KEY (32 octets en base64, générer avec
// `openssl rand -base64 32`), jamais commitée, jamais envoyée au navigateur.
// Rotation : poser la nouvelle clé dans CIN_ENCRYPTION_KEY avec un nouvel
// CIN_ENCRYPTION_KEY_ID, garder l'ancienne dans CIN_ENCRYPTION_KEY_PREVIOUS
// le temps de re-saisir ou re-chiffrer les CIN, puis la retirer.

function keyFromEnv(name: string, required: boolean) {
  const raw = process.env[name]
  if (!raw) {
    check(!required, 'CIN_ENCRYPTION_KEY à configurer sur le serveur (32 octets en base64)', 503)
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

export const cinEncryptionConfigured = () => {
  try {
    return !!keyFromEnv('CIN_ENCRYPTION_KEY', false)
  } catch {
    return false
  }
}

const aad = (tenant_id: string, client_id: string) =>
  Buffer.from(`oro-cin:${tenant_id}:${client_id}`)

export function encryptCin(tenant_id: string, client_id: string, rawCin: string) {
  const cin = normalizeCin(rawCin)
  check(validCin(cin), 'CIN invalide : 4 à 20 lettres ou chiffres', 422)
  const key = keyFromEnv('CIN_ENCRYPTION_KEY', true)!
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(aad(tenant_id, client_id))
  const ciphertext = Buffer.concat([cipher.update(cin, 'utf8'), cipher.final()])
  return {
    cin_ciphertext: ciphertext.toString('base64'),
    cin_iv: iv.toString('base64'),
    cin_tag: cipher.getAuthTag().toString('base64'),
    cin_key_id: process.env.CIN_ENCRYPTION_KEY_ID || 'v1',
    cin_last2: cin.slice(-2),
    cin_masked: maskCin(cin.slice(-2)),
  }
}

export function decryptCin(
  tenant_id: string,
  client: {
    id: string
    cin_ciphertext: string | null
    cin_iv: string | null
    cin_tag: string | null
    cin_key_id: string | null
  },
) {
  check(
    client.cin_ciphertext && client.cin_iv && client.cin_tag,
    'Aucune CIN enregistrée pour cet acquéreur',
    404,
  )
  const keys = [
    keyFromEnv('CIN_ENCRYPTION_KEY', true)!,
    keyFromEnv('CIN_ENCRYPTION_KEY_PREVIOUS', false),
  ].filter(Boolean) as Buffer[]
  for (const key of keys) {
    try {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(client.cin_iv!, 'base64'),
      )
      decipher.setAAD(aad(tenant_id, client.id))
      decipher.setAuthTag(Buffer.from(client.cin_tag!, 'base64'))
      return Buffer.concat([
        decipher.update(Buffer.from(client.cin_ciphertext!, 'base64')),
        decipher.final(),
      ]).toString('utf8')
    } catch {
      // Clé suivante (rotation) ; échec final ci-dessous sans détail.
    }
  }
  throw new Fault(
    'CIN illisible : clé de chiffrement absente ou différente de celle de la saisie (voir rotation CIN_ENCRYPTION_KEY_PREVIOUS)',
    503,
  )
}
