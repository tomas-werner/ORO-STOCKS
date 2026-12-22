import { parse } from 'dotenv'
import { readFile, writeFile } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { z } from 'zod'
import { backup, privatePath } from './archive'
import { rehearse } from './rehearse'
import { neon } from './runtime'

process.umask(0o077)
let step = 'configuration privée'
try {
  const [mode, configPath, input, output, ...extra] = process.argv.slice(2)
  if (
    extra.length ||
    !['create', 'verify', 'recover'].includes(mode) ||
    !configPath ||
    Boolean(input) !== (mode !== 'create') ||
    Boolean(output) !== (mode === 'recover')
  )
    throw Error()
  const settings = z
    .strictObject({
      TENANT_ID: z.uuid(),
      KEY_FILE: z.string().min(1),
      BACKUP_DIR: z.string().optional(),
      DATABASE_URL: z.string().optional(),
      CLOUDINARY_CLOUD_NAME: z.string().optional(),
      CLOUDINARY_API_KEY: z.string().optional(),
      CLOUDINARY_API_SECRET: z.string().optional(),
    })
    .parse(parse(await readFile(await privatePath(configPath))))
  const keyfile = await privatePath(settings.KEY_FILE)
  const raw = (await readFile(keyfile, 'utf8')).trim()
  if (!/^[a-f0-9]{64}$/.test(raw) || new Set(raw).size < 8) throw Error()
  const key = Buffer.from(raw, 'hex')
  let folder = input
  if (mode === 'create') {
    const {
      DATABASE_URL: url,
      BACKUP_DIR: dir,
      CLOUDINARY_CLOUD_NAME,
      CLOUDINARY_API_KEY,
      CLOUDINARY_API_SECRET,
    } = settings
    if (!url || !dir || !CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET)
      throw Error()
    neon(url, true)
    const parent = await privatePath(dir, true)
    if ([keyfile, await privatePath(configPath)].some((p) => p.startsWith(parent + '/'))) throw Error()
    Object.assign(process.env, { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET })
    step = 'lecture de la société, des actes et des PDF'
    folder = await backup(url, settings.TENANT_ID, parent, key)
  }
  step = 'restauration en base temporaire'
  const report = await rehearse(folder, settings.TENANT_ID, key, output)
  if (report.extracted) console.log('Répertoire privé de reprise', basename(report.extracted))
  if (mode === 'create') {
    step = 'enregistrement du contrôle'
    await writeFile(join(folder, 'VERIFIE'), new Date().toISOString() + '\n', {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    console.log('Copie terminée', basename(folder))
  }
  console.log(
    'Restauration isolée vérifiée',
    report.tables,
    'tables,',
    report.rows,
    'lignes,',
    report.documents,
    'PDF.',
  )
} catch {
  console.error(
    'Échec de la sauvegarde ou du contrôle lors de la phase de ' + step + '. Voir docs/SAUVEGARDE.md.',
  )
  process.exitCode = 1
}
