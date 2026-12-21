import EmbeddedPostgres from 'embedded-postgres'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { mkdtemp, rm, cp, rename, mkdir, writeFile, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { migrate, withOwner } from './database'
import { closePool } from '../lib/server/db'
export const temporaryDatabase = () => openDatabase()
export const durableDatabase = (home = homedir()) =>
  openDatabase(join(home, '.oro-stocks', 'recette-v1'))
async function openDatabase(saved?: string) {
  const directory = saved || (await mkdtemp(join(tmpdir(), 'ps-demo-')))
  if (saved) await mkdir(directory, { recursive: true, mode: 0o700 })
  const files = await readdir(directory)
  const fresh = !files.length
  const keyfile = join(directory, 'local.json')
  if (!fresh && (!files.includes('db') || !files.includes('local.json')))
    throw Error('Base incomplète. Préserver le répertoire et restaurer la sauvegarde.')

  const server = createServer()
  const port = await new Promise<number>((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', () => {
      const addr = server.address()
      if (addr && typeof addr === 'object') server.close(() => resolve(addr.port))
    }),
  )
  const { password, usrPass } = fresh
    ? { password: randomBytes(20).toString('hex'), usrPass: randomBytes(20).toString('hex') }
    : JSON.parse(await readFile(keyfile, 'utf8'))
  if (![password, usrPass].every((v) => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v)))
    throw Error('Configuration locale invalide')
  if (saved && fresh)
    await writeFile(keyfile, JSON.stringify({ password, usrPass }), { mode: 0o600, flag: 'wx' })
  const pg = new EmbeddedPostgres({
    databaseDir: join(directory, 'db'),
    persistent: true,
    user: 'postgres',
    password,
    port,
    authMethod: 'scram-sha-256',
    autoRehydrateSymlinks: true,
    initdbFlags: ['--locale=C', '--encoding=UTF8'],
    postgresFlags: ['-h', '127.0.0.1', '-c', 'unix_socket_directories='],
    onLog: () => {},
    onError: () => {},
  })
  if (fresh) await pg.initialise()
  await pg.start()
  async function stop() {
    await closePool()
    await new Promise((r) => setTimeout(r, 80))
    await pg.stop()
    if (!saved) await rm(directory, { recursive: true, force: true })
  }
  try {
    if (fresh) await pg.createDatabase('oro_stocks_demo')
    const base = '@127.0.0.1:' + port + '/oro_stocks_demo'
    process.env.DIRECT_URL = 'postgresql://postgres:' + password + base
    process.env.DATABASE_URL = 'postgresql://ps_runtime:' + usrPass + base
    if (fresh) await withOwner((c) => c.query("create role ps_runtime login password '" + usrPass + "'"))
    await migrate()
    async function restoreCopy() {
      if (saved) throw Error('Restauration de test réservée aux bases temporaires')
      // Uniquement le cluster temporaire des tests, arrêté avant la copie physique.
      await closePool()
      await pg.stop()
      const source = join(directory, 'db')
      await cp(source, join(directory, 'snapshot'), { recursive: true })
      await rename(source, join(directory, 'original'))
      await cp(join(directory, 'snapshot'), source, { recursive: true })
      await pg.start()
    }
    const empty = await withOwner(
      async (c) => (await c.query('select not exists(select 1 from tenants) as empty')).rows[0].empty,
    )
    return { directory, stop, restoreCopy, empty }
  } catch (e) {
    await stop()
    throw e
  }
}
