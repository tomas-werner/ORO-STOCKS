import { demoAccount } from '../lib/server/db'
// Produit une visite statique. La source est toujours une nouvelle base temporaire.
import { build } from 'esbuild'
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import path from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { temporaryDatabase } from './local'
import { seed, demoEmail } from './fixtures'
import { snapshot } from '../lib/server/read'
import { scoped } from '../lib/server/db'
const dir = path.resolve(process.argv[2] || '.local/visite')
await mkdir(dir, { recursive: true })
const pg = await temporaryDatabase()
try {
  await seed(pg.directory)
  const data = await scoped(await demoAccount(demoEmail), snapshot)
  data.audit = data.audit.slice(0, 40)
  data.integrations = null
  const entry = `import React from "react";import {createRoot} from "react-dom/client";import Workspace from "./components/Workspace";const data=${JSON.stringify(data)};createRoot(document.getElementById("app")).render(<Workspace initial={data}/>)`
  await build({
    stdin: { contents: entry, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true,
    jsx: 'automatic',
    minify: true,
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' },
    outfile: path.join(dir, 'app.js'),
    legalComments: 'eof',
  })
  const from = path.resolve('app/globals.css')
  const style = await postcss([tailwind({ optimize: true })]).process(await readFile(from, 'utf8'), {
    from,
  })
  await writeFile(path.join(dir, 'app.css'), style.css)
  for (const font of ['inter.woff2', 'manrope.woff2'])
    await copyFile('public/' + font, path.join(dir, font))
  await copyFile('app/icon.svg', path.join(dir, 'icon.svg'))
  await writeFile(
    path.join(dir, 'licences.txt'),
    (
      await Promise.all(
        ['inter.txt', 'manrope.txt', 'tablecn.md', 'propdesk.txt'].map((f) =>
          readFile('licences/' + f, 'utf8'),
        ),
      )
    ).join('\n\n'),
  )
  await writeFile(
    path.join(dir, 'index.html'),
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>ORO STOCKS · Visite interactive</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/app.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>',
  )
} finally {
  await pg.stop()
}
