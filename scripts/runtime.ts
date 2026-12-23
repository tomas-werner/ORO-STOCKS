import { z } from 'zod'
import { checkDatabase, checkDocument } from './checks'

export function neon(raw: string, pooled: boolean) {
  const u = new URL(raw)
  if (
    !['postgresql:', 'postgres:'].includes(u.protocol) ||
    !u.hostname.endsWith('.neon.tech') ||
    u.hostname.includes('-pooler.') !== pooled ||
    !u.username ||
    !u.password ||
    u.password === 'PASSWORD' ||
    u.pathname.length < 2 ||
    u.pathname === '/oro_stocks_demo' ||
    u.searchParams.get('sslmode') !== 'verify-full' ||
    [...u.searchParams.keys()].some(
      (k) => !['sslmode', 'channel_binding', 'connect_timeout', 'application_name'].includes(k),
    ) ||
    u.searchParams.getAll('sslmode').length !== 1
  )
    throw Error('Connexion Neon incorrecte')
  return u
}
const required = z.string().trim().min(1)
const settings = z
  .object({
    DATABASE_URL: required,
    REALTIME_URL: z.string().optional(),
    NEXTAUTH_URL: required,
    AUTH_SECRET: z
      .string()
      .min(32)
      .refine((v) => new Set(v).size >= 12),
    CLOUDINARY_CLOUD_NAME: required,
    CLOUDINARY_API_KEY: required,
    CLOUDINARY_API_SECRET: required,
    CHECK_PDF_ID: required,
    CHECK_PDF_VERSION: z.coerce.number().int().positive(),
    CHECK_PDF_SHA256: z.string().regex(/^[0-9a-f]{64}$/),
    // Loi 09-08 : clé de chiffrement CIN (32 octets base64), facultative au
    // démarrage mais obligatoire avant d'enregistrer une CIN. Jamais commitée.
    CIN_ENCRYPTION_KEY: z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, 'CIN_ENCRYPTION_KEY: 32 octets base64')
      .optional(),
    CIN_ENCRYPTION_KEY_ID: z.string().trim().min(1).max(40).optional(),
    CIN_ENCRYPTION_KEY_PREVIOUS: z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, 'CIN_ENCRYPTION_KEY_PREVIOUS: 32 octets base64')
      .optional(),
    PG_POOL_SIZE: z.coerce.number().int().min(1).max(50).default(5),
    PORT: z.coerce.number().int().min(1024).max(65535).default(3000),
  })
  .strict()

export function runtimeSettings(input: unknown) {
  const cfg = settings.parse(input)
  const origin = new URL(cfg.NEXTAUTH_URL)
  if (
    origin.protocol !== 'https:' ||
    origin.origin !== cfg.NEXTAUTH_URL ||
    origin.hostname === 'stock.example.ma'
  )
    throw Error('Origine HTTPS incorrecte')
  const db = neon(cfg.DATABASE_URL, true)
  if (cfg.REALTIME_URL) {
    const rt = neon(cfg.REALTIME_URL, false)
    if (
      db.hostname.replace('-pooler.', '.') !== rt.hostname ||
      db.pathname !== rt.pathname ||
      db.username !== rt.username
    )
      throw Error('Branche, base ou rôle différent pour les notifications')
  }
  return cfg
}
export async function inspectRuntime(input: Record<string, string>) {
  const cfg = runtimeSettings(input)
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(cfg))
    if (!k.startsWith('CHECK_PDF_') && v !== undefined) env[k] = String(v)
  await checkDatabase(cfg.DATABASE_URL)
  if (cfg.REALTIME_URL) await checkDatabase(cfg.REALTIME_URL)
  console.log('Neon · rôle, cloisonnement, audit et index vérifiés')
  Object.assign(process.env, env)
  await checkDocument(cfg.CHECK_PDF_ID, cfg.CHECK_PDF_VERSION, cfg.CHECK_PDF_SHA256)
  console.log('Cloudinary · PDF témoin, intégrité et refus public vérifiés')
  return env
}
