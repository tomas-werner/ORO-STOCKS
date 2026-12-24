// Substitut statique de preview quand l'application ne peut pas tourner
// dans l'environnement (PostgreSQL embarqué refusé en root). Lecture seule,
// données fictives, version étiquetée depuis package.json. Ne remplace pas
// la preview applicative (npm run build:preview) sur une machine adaptée.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
const pkg = JSON.parse(await readFile('package.json', 'utf8'))
const version = process.argv[3] || pkg.version
const out = process.argv[2] || `.local/ORO-STOCKS-${version}-test.html`
const features: Record<string, string[]> = {
  '1.8.0': [
    'Second facteur TOTP branché à la connexion (enrôlement, anti-rejeu, réinitialisation admin motivée)',
    "Annulation encadrée d'une résiliation (fenêtre paramétrée par société, motif, audit)",
    'Déblocage tracé du séquestre après résiliation (paramètres société, mention notaire/expert-comptable)',
    'Lots 1 à 7 : fiabilité, options/liste d’attente, VEFA/appels de fonds, chèques en portefeuille, TF/portail FR-AR/CIN chiffrée, production, autonomie',
  ],
  '1.9.0': [
    "Centre d'alertes interne unifié (appels de fonds, chèques impayés, options expirantes, relances notaire, TF en retard), actions directes, journal, aucun envoi externe",
    'Exports comptables par période CSV/XLSX (ventes, encaissements, TVA, séquestres), mention expert-comptable',
    'Nettoyage des orphelins encadré (admin, motif, confirmation, audit, jamais automatique)',
    'Tout 1.8.0 : TOTP, annulation résiliation, séquestre tracé',
  ],
}
const list = (features[version] || features['1.9.0']).map((f) => `<li>${f}</li>`).join('')
const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>ORO-STOCKS ${version} · Preview de test (lecture seule, données fictives)</title>
<style>body{font-family:system-ui,sans-serif;margin:0;background:#f4f2ea;color:#222520}header{background:#104c32;color:#fff;padding:28px}main{max-width:980px;margin:auto;padding:24px}section{background:#fff;border-radius:14px;padding:20px;margin:16px 0}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #e5e0d0;text-align:left}.badge{background:#faf1d8;border-radius:999px;padding:2px 10px}.danger{background:#feeaeb}label{display:block;padding:6px 0}</style></head><body>
<header><h1>ORO-STOCKS · version ${version}</h1><p>Preview de test <strong>en lecture seule</strong> · <strong>données fictives</strong> · substitut statique honnête : la génération applicative complète exige PostgreSQL embarqué, refusé en root dans l’environnement de génération. Aucune saisie ici ne modifie quoi que ce soit.</p></header><main>
<section><h2>Nouveautés ${version}</h2><ul>${list}</ul>
<p>Paramètres réglables par chaque société sous sa responsabilité, sans validation métier externe. Ne remplace pas un notaire, un expert-comptable ni un conseil juridique.</p></section>
<section><h2>Cockpit (fictif)</h2><table><tr><th>Indicateur</th><th>Valeur fictive</th></tr>
<tr><td>Lots disponibles / réservés / vendus</td><td>42 / 9 / 31</td></tr>
<tr><td>Fonds en séquestre</td><td>3 850 000 DH</td></tr><tr><td>TVA sur encaissements</td><td>612 400 DH</td></tr>
<tr><td>Alertes internes non acquittées</td><td>5</td></tr></table></section>
<section><h2>Alertes internes (exemples fictifs)</h2><table><tr><th>Type</th><th>Message</th><th>Niveau</th></tr>
<tr><td>Appel de fonds</td><td>AF-2026-041 · A-101 échu depuis 4 j</td><td><span class="badge danger">Urgent</span></td></tr>
<tr><td>Chèque impayé</td><td>Chèque 50 000 DH impayé · B-204</td><td><span class="badge danger">Urgent</span></td></tr>
<tr><td>Option</td><td>Option C-302 expire dans 2 j</td><td><span class="badge">À vérifier</span></td></tr>
<tr><td>Relance notaire</td><td>Relance préparée, non envoyée : acte A-101</td><td><span class="badge">À vérifier</span></td></tr>
<tr><td>TF</td><td>Éclatement TF en retard · programme Les Orangers</td><td><span class="badge">À vérifier</span></td></tr></table>
<p>Aucun envoi externe : actions directes et journal d’acquittement dans l’application.</p></section>
<section><h2>Modules</h2><ul><li>Stock &amp; Lots</li><li>Dossiers &amp; Actes</li><li>Coffre Notaire</li><li>Finance &amp; TVA (exports comptables par période en 1.9.0)</li><li>Paramètres (règles société, centre d’alertes, orphelins encadrés)</li><li>Portail acquéreur FR/AR</li></ul></section>
<section><h2>Parcours de test à cocher (dans l’application réelle)</h2>
${['Ouvrir le centre d’alertes, acquitter une alerte, vérifier le journal','Exporter comptabilité XLSX du mois, contrôler Notice + 4 journaux','Exporter CSV, vérifier mention expert-comptable','Orphelins : rapport lecture seule, tenter sans confirmation (refus), puis admin+motif+SUPPRIMER','Vérifier qu’aucune alerte n’envoie d’e-mail/SMS','TOTP : connexion avec code, rejeu refusé','Résiliation : annulation dans la fenêtre, audit présent'].map((t) => `<label><input type="checkbox"> ${t}</label>`).join('')}
</section>
<section><h2>Limites de ce substitut</h2><p>Il ne fait tourner ni la base, ni les formulaires, ni les exports réels. Pour tester pour de vrai : déployer la branche ou lancer <code>npm run build:preview</code> hors root, puis suivre le parcours ci-dessus.</p></section>
</main></body></html>`
await mkdir(path.dirname(path.resolve(out)), { recursive: true })
await writeFile(out, html)
console.log('Preview statique', version, '→', out, html.length, 'octets')
