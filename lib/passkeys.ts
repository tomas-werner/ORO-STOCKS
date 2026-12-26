// Passkeys en cible, TOTP conservé. Socle seulement : le drapeau reste
// fermé par défaut, aucune authentification WebAuthn n'est active tant que
// le domaine HTTPS réel et la recette authenticateur ne sont pas faits.
export const PASSKEY_NOTICE =
  'Passkeys en cible : enrôlement par société avec session et TOTP ou appareil approuvé, ' +
  'vérification utilisateur requise, TOTP conservé en repli. Activation seulement après ' +
  'recette sur le domaine HTTPS réel, sous responsabilité de la société.'
export const passkeysEnabled = (env: Record<string, string | undefined> = process.env) =>
  env.ORO_PASSKEYS_ENABLED === '1'
export function validateChallenge(input: { expires_at: string; used_at?: string | null }, now = new Date()) {
  if (input.used_at) return 'Défi déjà utilisé'
  if (Date.parse(input.expires_at) <= now.getTime()) return 'Défi expiré'
  return null
}
export const validCredentialId = (value: string) => /^[A-Za-z0-9_-]{16,512}$/.test(value)
