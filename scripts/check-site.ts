import { parse } from 'dotenv'
import { readFile } from 'node:fs/promises'
import { checkSite } from './site'

try {
  const { NEXTAUTH_URL } = parse(await readFile('.env.runtime'))
  await checkSite(NEXTAUTH_URL)
  console.log(
    'Site HTTPS · certificat, accueil, connexion par adresse, cookie et refus anonyme vérifiés.',
  )
} catch {
  console.error(
    'Contrôle du site interrompu. Vérifier le domaine, HTTPS, HSTS, les cookies et les points d’accès dans docs/PRODUCTION.md.',
  )
  process.exitCode = 1
}
