import { startLocalBackups } from './automatic-local'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { durableDatabase, temporaryDatabase } from './local'
import { seed } from './fixtures'
const durable = process.argv.includes('--durable')
if (durable && process.platform !== 'win32') process.umask(0o077)
const pg = durable ? await durableDatabase() : await temporaryDatabase()
let closeBackups: (() => Promise<void>) | undefined
try {
  if (pg.empty) await seed(pg.directory)
  if (durable) closeBackups = await startLocalBackups(pg.directory)
  const port = Number(process.env.PORT || 3000)
  const origin = new URL(process.env.PS_DEMO_ORIGIN || 'http://localhost:' + port)
  if (!['127.0.0.1', 'localhost'].includes(origin.hostname))
    throw Error('La démonstration est locale uniquement')
  console.log(
    durable
      ? 'Recette locale persistante • données fictives • ' + pg.directory
      : 'Démonstration éphémère, données fictives.',
  )
  console.log('Ouvrir ' + origin.origin + '/domaine.html')
  const child = spawn(
    process.execPath,
    [
      'node_modules/next/dist/bin/next',
      'dev',
      '--webpack',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        NODE_ENV: 'development',
        NEXTAUTH_URL: origin.origin,
        AUTH_SECRET: randomBytes(48).toString('hex'),
        PS_DEMO: '1',
        ORO_PERSIST: durable ? '1' : '0',
        PS_DEMO_FILES: pg.directory,
        REALTIME_URL: process.env.DATABASE_URL,
        DIRECT_URL: '',
        CLOUDINARY_API_KEY: '',
        CLOUDINARY_CLOUD_NAME: '',
        CLOUDINARY_API_SECRET: '',
        NEXT_TELEMETRY_DISABLED: '1',
      },
    },
  )
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => child.kill(s))
  await new Promise<void>((resolve, reject) => {
    child.once('exit', (code) =>
      code ? reject(Error('Next.js a quitté avec le code ' + code)) : resolve(),
    )
    child.once('error', reject)
  })
} finally {
  await closeBackups?.()
  await pg.stop()
}
