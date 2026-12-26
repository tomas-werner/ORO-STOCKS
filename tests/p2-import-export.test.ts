import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EXPORT_ENTITIES,
  buildFullExport,
  entityCsv,
  parseCsvText,
  simulateUnitImport,
  simulateUnitImportCsv,
} from '../lib/import-export'

const HEADERS = ['lot_code', 'tf_individuel', 'kind', 'area', 'base_price', 'availability', 'tf_mere']
const good = ['A12', '12345/61', 'Appartement', '85,50', '950000', 'Disponible', '6789/61']

test('P2-A simulation : aperçu des lots valides, zéro écriture', () => {
  const r = simulateUnitImport(HEADERS, [good, ['B03', '12346/61', 'Parking', '12', '50 000', 'Disponible', '6789/61']], {
    strict: true,
    projectTfMere: '6789 / 61',
  })
  assert.equal(r.simulation, true)
  assert.equal(r.writes, 0)
  assert.equal(r.ok, true)
  assert.equal(r.errors.length, 0)
  assert.equal(r.preview.length, 2)
  assert.deepEqual(r.preview[0], {
    line: 2, lot_code: 'A12', tf_individuel: '12345/61', kind: 'Appartement',
    area: '85.50', base_price: '950000.00', tf_mere: '6789/61',
  })
  assert.equal(r.summary.totalPrice, '1 000 000,00')
  assert.equal(r.summary.totalArea, '97,50')
  assert.deepEqual(r.summary.mix, { Appartement: 1, Commerce: 0, Parking: 1 })
})

test('P2-A simulation : toutes les erreurs, ligne par ligne, langage simple', () => {
  const r = simulateUnitImport(HEADERS, [
    ['', '', 'Studio', 'abc', '-5', 'Vendu', ''],
    ['C01', '999/61', 'Commerce', '0', '0', 'Disponible', '111/61'],
    good,
  ], { strict: true, projectTfMere: '6789/61' })
  assert.equal(r.ok, false)
  // La ligne 2 cumule ses erreurs au lieu de s'arrêter à la première.
  const line2 = r.errors.filter((e) => e.line === 2)
  assert.ok(line2.length >= 6, JSON.stringify(line2))
  assert.ok(line2.some((e) => e.field === 'lot_code' && e.message.includes('numéro du lot est vide')))
  assert.ok(line2.some((e) => e.field === 'kind' && e.message.includes('Appartement, Commerce, Parking')))
  assert.ok(line2.some((e) => e.field === 'area' && e.message.includes('85,50')))
  assert.ok(line2.some((e) => e.field === 'availability' && e.message.includes('lots libres')))
  assert.ok(line2.some((e) => e.field === 'tf_mere' && e.message.includes('titre foncier mère')))
  // Ligne 3 : surface et prix à zéro + TF mère du mauvais programme.
  const line3 = r.errors.filter((e) => e.line === 3)
  assert.equal(line3.length, 3)
  assert.ok(line3.some((e) => e.code === 'mother_mismatch'))
  // La ligne valide reste dans l'aperçu malgré les erreurs voisines.
  assert.deepEqual(r.preview.map((u) => u.lot_code), ['A12'])
  assert.equal(r.summary.invalid, 2)
  assert.equal(r.summary.valid, 1)
})

test('P2-A simulation : doublons dans le fichier et avec l’existant', () => {
  const r = simulateUnitImport(HEADERS, [
    good,
    ['a12', '12347/61', 'Appartement', '80', '900000', 'Disponible', '6789/61'],
    ['D04', '12345 / 61', 'Appartement', '80', '900000', 'Disponible', '6789/61'],
    ['E05', '555/61', 'Appartement', '80', '900000', 'Disponible', '6789/61'],
  ], { existingLotCodes: ['E05'], existingTfIndividuels: ['777/61'] })
  assert.equal(r.ok, false)
  const lotDup = r.duplicates.find((d) => d.field === 'lot_code' && d.value === 'A12')
  assert.deepEqual(lotDup?.lines, [2, 3])
  assert.equal(lotDup?.existing, false)
  const tfDup = r.duplicates.find((d) => d.field === 'tf_individuel')
  assert.deepEqual(tfDup?.lines, [2, 4])
  const existingDup = r.duplicates.find((d) => d.value === 'E05')
  assert.equal(existingDup?.existing, true)
  assert.ok(existingDup?.message.includes('déjà enregistré'))
  // Aucune ligne en doublon dans l'aperçu.
  assert.equal(r.preview.length, 0)
  assert.equal(r.summary.duplicateLines, 4)
})

test('P2-A simulation : en-têtes alias, inconnues, manquantes, normalisations', () => {
  const alias = simulateUnitImport(
    ['Lot', 'TF individuel', 'Type', 'Surface (m²)', 'Prix de base', 'Disponibilité', 'TF mère'],
    [['a01', '001/61', 'Appartement', '70,25', '700000', 'Disponible', '6789/61']],
    { strict: true },
  )
  assert.equal(alias.ok, true)
  assert.equal(alias.preview[0].lot_code, 'A01')
  assert.ok(alias.warnings.some((w) => w.code === 'normalized'))

  const bad = simulateUnitImport(['lot_code', 'kind', 'colonne_surprise'], [['A1', 'Parking', 'x']], { strict: true })
  assert.equal(bad.ok, false)
  assert.deepEqual(bad.headers.unknown, ['colonne_surprise'])
  assert.ok(bad.headers.missing.includes('tf_mere'))
  assert.ok(bad.errors.some((e) => e.code === 'unknown_header' && e.line === 1))
  assert.ok(bad.errors.some((e) => e.code === 'missing_header'))

  const numeric = simulateUnitImport(HEADERS, [[12, 12345, 'Parking', 12, 50000, 'Disponible', 6789]], { strict: true })
  assert.ok(numeric.errors.filter((e) => e.code === 'numeric_id').length >= 2)
  assert.ok(numeric.errors[0].message.includes('format Texte'))
})

test('P2-A simulation CSV : modèle, guillemets, séparateurs, vide', () => {
  const csv =
    'lot_code;tf_individuel;kind;area;base_price;availability;tf_mere\r\n' +
    'A12;12345/61;Appartement;85,50;950000;Disponible;6789/61\r\n' +
    '"B;03";12346/61;Parking;12,00;50000;Disponible;6789/61\r\n'
  const r = simulateUnitImportCsv(csv, { strict: true })
  assert.equal(r.ok, true)
  assert.deepEqual(r.preview.map((u) => u.lot_code), ['A12', 'B;03'])
  assert.deepEqual(parseCsvText('a,b\n"x""y",2'), [['a', 'b'], ['x"y', '2']])
  const empty = simulateUnitImportCsv(HEADERS.join(';') + '\n')
  assert.equal(empty.ok, false)
  assert.ok(empty.errors.some((e) => e.code === 'empty'))
  const tooMany = simulateUnitImport(HEADERS, [good, good], { maxRows: 1 })
  assert.ok(tooMany.errors.some((e) => e.code === 'too_many_rows'))
})

test('P2-A export : manifeste JSON + CSV par entité, secrets retirés', () => {
  const { manifest, files } = buildFullExport(
    {
      units: [
        { id: 'u1', lot_code: 'A12', base_price: '950000.00', custom_data: { vue: 'mer' } },
        { id: 'u2', lot_code: '=FORMULE', base_price: '50000.00' },
      ],
      clients: [
        { id: 'c1', name: 'Client; Test', cin_masked: '••61', cin_last2: '61', cin_ciphertext: 'secret' },
      ],
      users: [{ id: 'x1', email: 'a@example.org', totp_ciphertext: 'secret', password_hash: 'secret' }],
      generated_documents: [{ id: 'd1', sha256_hash: 'abc123', token_hash: 'secret' }],
    },
    { exportedAt: '2026-12-26T12:00:00.000Z', company: 'Société Test', sourceVersion: '1.10.0' },
  )
  assert.equal(manifest.format, 'oro-stocks-export')
  assert.equal(manifest.totalRows, 5)
  assert.equal(manifest.complete, false) // entités connues manquantes : dit, pas caché
  assert.ok(manifest.missingEntities.includes('deals'))
  assert.deepEqual(manifest.excludedSensitiveKeys, [
    'cin_ciphertext', 'cin_last2', 'password_hash', 'token_hash', 'totp_ciphertext',
  ])
  assert.equal(files[0].name, 'manifeste.json')
  assert.equal(JSON.parse(files[0].content).company, 'Société Test')
  const units = files.find((f) => f.name === 'units.csv')!
  assert.ok(units.content.startsWith('\uFEFFid;lot_code;base_price;custom_data\r\n'))
  assert.ok(units.content.includes('"{""vue"":""mer""}"'))
  assert.ok(units.content.includes("'=FORMULE")) // anti-injection formule
  const clients = files.find((f) => f.name === 'clients.csv')!
  assert.ok(clients.content.includes('"Client; Test"'))
  assert.ok(!clients.content.includes('secret'))
  const docs = files.find((f) => f.name === 'generated_documents.csv')!
  assert.ok(docs.content.includes('abc123')) // SHA-256 document conservé
  assert.ok(!docs.content.includes('token_hash'))
})

test('P2-A export : complet seulement si tout est fourni et non tronqué', () => {
  const all = Object.fromEntries(EXPORT_ENTITIES.map((n) => [n, []]))
  const full = buildFullExport(all, { exportedAt: '2026-12-26T12:00:00.000Z' })
  assert.equal(full.manifest.complete, true)
  assert.equal(full.files.length, EXPORT_ENTITIES.length + 1)
  const truncated = buildFullExport(all, { truncatedEntities: ['units'] })
  assert.equal(truncated.manifest.complete, false)
  assert.deepEqual(truncated.manifest.truncatedEntities, ['units'])
  // Entité inconnue : exportée quand même, nom de fichier assaini.
  const extra = buildFullExport({ 'Mon Entité!': [{ a: 1 }] })
  assert.ok(extra.files.some((f) => f.name === 'mon-entit.csv'))
  assert.deepEqual(entityCsv([]), { csv: '\uFEFF\r\n', columns: [] })
})
