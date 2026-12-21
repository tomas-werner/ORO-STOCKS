import 'dotenv/config'
import { checkDatabase, checkDocument } from './checks'

async function verify(label: string, keys: string[], run: () => Promise<void>) {
  const missing = keys.filter((k) => !process.env[k])
  if (missing.length) {
    console.error(label + ' · paramètres manquants · ' + missing.join(', '))
    process.exitCode = 1
    return
  }
  try {
    await run()
    console.log(label + ' · OK')
  } catch {
    console.error(label + ' · échec du contrôle. Vérifier la connexion, les droits et la configuration.')
    process.exitCode = 1
  }
}
await verify('PostgreSQL · rôle, tables et index', ['DATABASE_URL'], () =>
  checkDatabase(process.env.DATABASE_URL!),
)
await verify(
  'Cloudinary · PDF privé, empreinte et refus public',
  [
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
    'CHECK_PDF_ID',
    'CHECK_PDF_VERSION',
    'CHECK_PDF_SHA256',
  ],
  () =>
    checkDocument(
      process.env.CHECK_PDF_ID!,
      Number(process.env.CHECK_PDF_VERSION),
      process.env.CHECK_PDF_SHA256!,
    ),
)
