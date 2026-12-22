import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile, readdir, stat } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { z } from 'zod'
import { backup, privatePath } from './archive'
import { withOwner } from './database'

// Réservé au lanceur de recette durable. Le serveur partagé possède son service séparé.
export async function localCopy(directory: string) {
  for (const value of [process.env.DIRECT_URL, process.env.DATABASE_URL]) {
    const url = new URL(value || '')
    if (url.hostname !== '127.0.0.1' || url.pathname !== '/oro_stocks_demo')
      throw Error('Base locale requise')
  }
  if (process.env.NODE_ENV === 'production') throw Error('Recette locale uniquement')
  const root = dirname(await privatePath(directory, true))
  const target = join(root, 'sauvegardes'),
    keys = join(root, 'cles')
  for (const d of [target, keys]) {
    await mkdir(d, { recursive: true, mode: 0o700 })
    await privatePath(d, true)
  }
  const keyfile = join(keys, 'recette.key')
  if (!(await readdir(keys)).includes('recette.key')) {
    if ((await readdir(target)).length) throw Error('Clé de restauration introuvable')
    await writeFile(keyfile, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600, flush: true })
  }
  const key = Buffer.from(
    z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .parse((await readFile(await privatePath(keyfile), 'utf8')).trim()),
    'hex',
  )
  const tenants = await withOwner(
    async (c) => (await c.query('select id from tenants order by id')).rows,
  )
  if (!tenants.length) throw Error('Société manquante')
  const saved: string[] = []
  for (const company of tenants) {
    const tenant = z.uuid().parse(company.id)
    const config = join(keys, tenant + '.env')
    const content = 'TENANT_ID=' + tenant + '\nKEY_FILE=' + JSON.stringify(keyfile) + '\n'
    if (!(await readdir(keys)).includes(tenant + '.env'))
      await writeFile(config, content, { flag: 'wx', mode: 0o600 })
    if ((await readFile(await privatePath(config), 'utf8')) !== content)
      throw Error('Paramètres de reprise incorrects')
    const folder = await backup(process.env.DATABASE_URL!, tenant, target, key, async (id) => {
      const asset = await withOwner(
        async (c) =>
          (
            await c.query(
              'select cloudinary_asset_id as asset from notary_acts where tenant_id=$1 and cloudinary_public_id=$2',
              [tenant, id],
            )
          ).rows[0]?.asset,
      )
      const file = join(directory, z.uuid().parse(asset) + '.pdf')
      if ((await stat(file)).size > 10485760) throw Error('PDF trop volumineux')
      return readFile(await privatePath(file))
    })
    // PostgreSQL de contrôle dans un processus distinct, sans les connexions du serveur courant.
    await promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', 'scripts/backup.ts', 'verify', config, folder],
      {
        env: { HOME: process.env.HOME, PATH: process.env.PATH, NODE_ENV: 'test' },
        timeout: 180000,
      },
    )
    await writeFile(join(folder, 'VERIFIE'), new Date().toISOString() + '\n', {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    saved.push(folder)
  }
  return saved
}

export async function startLocalBackups(directory: string) {
  const run = async () => {
    const copies = await localCopy(directory)
    console.log('Sauvegarde locale chiffrée et restauration vérifiée ·', copies.length, 'société(s)')
  }
  await run()
  let stopped = false
  let pending: Promise<void> | undefined
  let timer: ReturnType<typeof setTimeout>
  function schedule(delay: number) {
    timer = setTimeout(() => {
      pending = run().then(
        () => {
          if (!stopped) schedule(86400000)
        },
        () => {
          console.error('Échec de la sauvegarde locale. Nouvelle tentative dans une heure.')
          if (!stopped) schedule(3600000)
        },
      )
    }, delay)
    timer.unref()
  }
  schedule(86400000)
  return async () => {
    stopped = true
    clearTimeout(timer)
    await pending
  }
}
