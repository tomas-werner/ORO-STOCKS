import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { temporaryDatabase } from './local'
import { seed } from './fixtures'
const pg = await temporaryDatabase()
try {
  await seed(pg.directory)
  const port = Number(process.env.PORT || 3000)
  const origin = new URL(process.env.PS_DEMO_ORIGIN || 'http://localhost:' + port)
  if (!['127.0.0.1', 'localhost'].includes(origin.hostname))
    throw Error('La démonstration est locale uniquement')
  console.log('Démonstration éphémère, données fictives. Ouvrir ' + origin.origin)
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
        PS_DEMO_FILES: pg.directory,
        REALTIME_URL: process.env.DATABASE_URL,
        DIRECT_URL: '',
        CLOUDINARY_API_KEY: '',
        CLOUDINARY_CLOUD_NAME: '',
        CLOUDINARY_API_SECRET: '',
        GOOGLE_CLIENT_ID: '',
        GOOGLE_CLIENT_SECRET: '',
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
  await pg.stop()
}
