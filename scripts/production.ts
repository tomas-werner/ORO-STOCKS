import { parse } from 'dotenv'
import { readFile, lstat, access } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { inspectRuntime } from './runtime'

async function run() {
  const path = '.env.runtime'
  if (['.env', '.env.production', '.env.production.local', '.env.local'].some(existsSync))
    throw Error('séparation')
  const info = await lstat(path)
  if (!info.isFile() || (info.mode & 0o077) !== 0 || info.uid !== process.getuid?.())
    throw Error('droits')
  const config = parse(await readFile(path))
  const env = await inspectRuntime(config)
  if (process.argv.includes('--check')) return
  await access('.next/BUILD_ID')
  const server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', env.PORT],
    {
      stdio: 'inherit',
      env: {
        ...env,
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
      },
    },
  )
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => server.kill(sig))
  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.once('exit', (status, signal) => (status === 0 || signal ? ok() : fail(Error('serveur'))))
  })
}
run().catch(() => {
  console.error(
    'Démarrage refusé. Vérifier .env.runtime privé (0600), l’absence des fichiers .env de préparation, le build et les connexions. Voir docs/PRODUCTION.md.',
  )
  process.exitCode = 1
})
