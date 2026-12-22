import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Workspace from '../components/Workspace'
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
  data.user.email = 'admin@example.org'
  for (const u of data.team) u.email = u.role.toLowerCase() + '@example.org'
  for (const n of data.notaries) n.phone = null
  for (const c of data.clients) c.phone = null
  for (const o of data.options) o.client_phone = null
  for (const w of data.waitlist) w.client_phone = null
  for (const n of data.notifications) {
    n.recipient_email = null
    n.recipient_phone = null
  }
  const fallback =
    '<div class="previewNote"><strong>ORO-STOCKS · Présentation en lecture seule</strong>Données fictives. Pour explorer les six modules, téléchargez le fichier et ouvrez-le dans un navigateur avec JavaScript activé.</div>'

  const firstView = renderToStaticMarkup(createElement(Workspace, { initial: data }))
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
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>ORO-STOCKS · Présentation</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/app.css"></head><body><div id="app">' +
      fallback +
      firstView +
      '</div><script src="/app.js"></script></body></html>',
  )
} finally {
  await pg.stop()
}

// Version autonome à transmettre hors ligne, sans compte ni connexion réseau.
async function inline(name: string, type: string) {
  return 'data:' + type + ';base64,' + (await readFile(path.join(dir, name))).toString('base64')
}
const read = (name: string) => readFile(path.join(dir, name), 'utf8')
let css = await read('app.css')
for (const name of ['inter.woff2', 'manrope.woff2'])
  css = css.replaceAll('/' + name, await inline(name, 'font/woff2'))
const js = await read('app.js')
if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw Error('Ressource invalide')
const licences = (await read('licences.txt'))
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
const doc = (await read('index.html'))
  .replace('/icon.svg', await inline('icon.svg', 'image/svg+xml'))
  .replace('<link rel="stylesheet" href="/app.css">', () => '<style>' + css + '</style>')
  .replace('<script src="/app.js"></script>', () => '<script>' + js + '</script>')
  .replace('</body>', () => '<template id="licences">' + licences + '</template></body>')
if (
  /@gmail\.com|postgres(?:ql)?:\/\/|AUTH_SECRET|CLOUDINARY_API_SECRET|ORO_PARK|\/workspace\//i.test(doc)
)
  throw Error('Élément privé ou adresse de recette dans le fichier')
if (!doc.includes('ORO-STOCKS') || !doc.includes('Données fictives') || doc.includes('src="/app.js"'))
  throw Error('Présentation incomplète')
await writeFile(path.join(dir, 'domaine.html'), doc)
