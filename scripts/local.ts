import EmbeddedPostgres from 'embedded-postgres'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { mkdtemp, rm, cp, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { migrate, withOwner } from './database'
import { closePool } from '../lib/server/db'
export async function temporaryDatabase() {
  const directory = await mkdtemp(join(tmpdir(), 'ps-demo-'))
  const server = createServer()
  const port = await new Promise<number>((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', () => {
      const addr = server.address()
      if (addr && typeof addr === 'object') server.close(() => resolve(addr.port))
    }),
  )
  const password = randomBytes(20).toString('hex'),
    usrPass = randomBytes(20).toString('hex')
  const pg = new EmbeddedPostgres({
    databaseDir: join(directory, 'db'),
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
  await pg.initialise()
  await pg.start()
  async function stop() {
    await closePool()
    await new Promise((r) => setTimeout(r, 80))
    await pg.stop()
    await rm(directory, { recursive: true, force: true })
  }
  try {
    await pg.createDatabase('oro_stocks_demo')
    const base = '@127.0.0.1:' + port + '/oro_stocks_demo'
    process.env.DIRECT_URL = 'postgresql://postgres:' + password + base
    process.env.DATABASE_URL = 'postgresql://ps_runtime:' + usrPass + base
    await withOwner((c) => c.query("create role ps_runtime login password '" + usrPass + "'"))
    await migrate()
    async function restoreCopy() {
      // Uniquement le cluster temporaire des tests, arrêté avant la copie physique.
      await closePool()
      await pg.stop()
      const source = join(directory, 'db')
      await cp(source, join(directory, 'snapshot'), { recursive: true })
      await rename(source, join(directory, 'original'))
      await cp(join(directory, 'snapshot'), source, { recursive: true })
      await pg.start()
    }
    return { directory, stop, restoreCopy }
  } catch (e) {
    await stop()
    throw e
  }
}
