import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { Script } from 'node:vm'
import assert from 'node:assert/strict'
const html = await readFile('.local/visite/domaine.html', 'utf8')
const script = html.slice(html.indexOf('<script>') + 8, html.indexOf('</script>'))
new Script(script)
// Navigation étiquetée depuis 1.13.0 (WCAG) : <nav aria-label="…">, plus
// <nav> nu — l'ancien découpage littéral cassait le contrôle CI 1.13.0.
const nav = html.match(/<nav(?:\s[^>]*)?>([\s\S]*?)<\/nav>/)
assert.ok(nav, 'Navigation principale absente de la présentation')
assert.equal(nav[1].split('<button').length - 1, 6)
assert.equal(html.split('data:font/woff2').length - 1, 2)
assert.doesNotMatch(html, /<script[^>]+src=|<link rel="stylesheet"|@gmail\.com|postgresql:\/\//i)
assert.match(html, /Données fictives/)
assert.match(html, /class="previewNote"/)
console.log('OK présentation autonome, six modules et adresses fictives')
const chrome = process.env.CHROME_BIN || 'google-chrome'
if (spawnSync(chrome, ['--version']).status !== 0) {
  if (process.env.GITHUB_ACTIONS === 'true') throw Error('Chrome requis pour le contrôle en intégration')
  console.log('Chrome indisponible sur ce poste. Test interactif dans GitHub Actions.')
  process.exit(0)
}
// La navigation de test est insérée dans une copie temporaire, hors du livrable.
const probe = async () => {
  const mark = (s) => (document.documentElement.dataset.oroCheck = s)
  const wait = () => new Promise((resolve) => setTimeout(resolve, 130))
  const get = (s) => document.querySelector(s)
  try {
    await wait()
    const mobile = matchMedia('(max-width:930px)').matches
    if (get('.previewNote')) return mark('chargement')
    if (
      mobile &&
      (!get('.mobileTag') || getComputedStyle(get('.mobileTag')).color !== 'rgb(255, 255, 255)')
    )
      return mark('mention')
    const names = [
      'Vue d’ensemble',
      'Stock & Lots',
      'Dossiers & Actes',
      'Coffre Notaire',
      'Finance & TVA',
      'Paramètres',
    ]
    for (const i of [1, 2, 3, 4, 5, 0]) {
      mark('module-' + i)
      if (mobile) {
        get('button[aria-label="Navigation"]').click()
        await wait()
      }
      const button = document.querySelectorAll('nav button')[i]
      if (!button.getClientRects().length) return mark('menu-' + i)
      button.click()
      await wait()
      if (get('h1')?.textContent !== names[i]) return mark('titre-' + i)
      if (i === 5) {
        const tab = Array.from(document.querySelectorAll('.chips button')).find(
          (e) => e.textContent === 'Connexions',
        )
        tab.click()
        await wait()
        if (!document.body.innerText.includes('fonctionne hors ligne')) return mark('connexions')
      }
    }
    if (performance.getEntriesByType('resource').some((e) => e.name.startsWith('http')))
      return mark('reseau')
    mark(mobile ? 'mobile-ok' : 'bureau-ok')
  } catch {
    mark('erreur-' + document.documentElement.dataset.oroCheck)
  }
}
const dir = await mkdtemp(join(tmpdir(), 'oro-preview-'))
try {
  const file = join(dir, 'essai.html')
  await writeFile(
    file,
    html.replace('</body>', () => '<script>(' + probe.toString() + ')()</script></body>'),
  )
  for (const width of [1366, 390]) {
    const r = spawnSync(
      chrome,
      [
        '--headless',
        '--disable-gpu',
        '--disable-background-networking',
        '--no-first-run',
        '--no-default-browser-check',
        '--no-proxy-server',
        '--user-data-dir=' + join(dir, String(width)),
        '--window-size=' + width + ',850',
        '--virtual-time-budget=7000',
        '--dump-dom',
        pathToFileURL(file).href,
      ],
      { encoding: 'utf8', timeout: 45000, maxBuffer: 5e6 },
    )
    const result = r.stdout?.match(/<html[^>]*data-oro-check="([^"]+)"/)?.[1]
    if (!result) console.error(r.status, r.stderr?.slice(-500))
    assert.equal(result, width === 390 ? 'mobile-ok' : 'bureau-ok')
    console.log('OK navigation Chrome hors ligne', width, 'px, six modules et paramètres')
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}
