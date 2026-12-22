import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import ExcelJS from 'exceljs'
import { inspectStock } from '../lib/server/stock-check'
import { demoAccount } from '../lib/server/db'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server'
import { encode } from 'next-auth/jwt'
import { POST } from '../app/api/import/route'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx } from '../scripts/database'
import { scoped } from '../lib/server/db'
import { snapshot } from '../lib/server/read'
import { execute } from '../lib/server/actions'
import { parseUnits } from '../lib/server/files'
import { randomUUID } from 'node:crypto'
const csv = (rows: string) =>
  new File(['lot_code;tf_individuel;kind;area;base_price;availability\n' + rows], 'stock.csv')
const row = 'E-1;61/01;Appartement;85,24;600000,55;Disponible'
test('Refus du statut vendu, du statut vide et des cellules sans titre', async () => {
  for (const r of [row.replace('Disponible', 'Vendu'), row.replace('Disponible', ''), row + ';Vente'])
    await assert.rejects(parseUnits(csv(r), randomUUID()))
})
test('Import HTTP avec vérification et confirmation signée', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  const email = 'test.oro.import@gmail.com'
  await ownerTx((tx) => initCompany(tx, 'Agence', email))
  const who = await demoAccount(email)
  const project = async (name: string) =>
    (
      await scoped(who, (tx, u) =>
        execute(tx, u, { action: 'project', name, city: 'Fès', tf_mere: name }),
      )
    ).id
  const p = await project('A'),
    q = await project('B')
  const secret = (process.env.AUTH_SECRET = randomBytes(48).toString('hex'))
  const origin = (process.env.NEXTAUTH_URL = 'http://localhost:3000')
  Object.assign(process.env, { NODE_ENV: 'development', PS_DEMO: '1', ORO_PERSIST: '1' })
  const token = await encode({ secret, token: { email, sub: randomUUID(), oro: who.access } })
  async function submit(rows: string, confirmation?: string, id = p, checked = true) {
    const form = new FormData()
    form.set('project', id)
    form.set('file', csv(rows))
    if (confirmation) form.set('confirmation', confirmation)
    if (checked) form.set('availableConfirmed', 'on')
    return POST(
      new NextRequest(origin + '/api/import', {
        method: 'POST',
        headers: { origin, authorization: 'Bearer ' + token, 'X-Requested-With': 'ORO STOCKS' },
        body: form,
      }),
    )
  }
  const data = () => scoped(who, snapshot)
  const response = await submit(row)
  assert.equal(response.status, 200)
  const report = await response.json()
  const sha = createHash('sha256')
    .update(new Uint8Array(await csv(row).arrayBuffer()))
    .digest('hex')
  assert.equal(report.sha256, sha)
  assert.deepEqual(report.mix, { Appartement: 1, Commerce: 0, Parking: 0 })
  assert.equal(report.total, '600 000,55')
  assert.equal(report.area, '85,24')
  assert.equal((await data()).units.length, 0)
  await t.test('Refus du changement de projet, de prix ou de l’absence de confirmation', async () => {
    assert.equal((await submit(row + '\n', report.confirmation)).status, 409)
    assert.equal((await submit(row, report.confirmation, q)).status, 409)
    assert.equal((await submit(row.replace('600000', '700000'), report.confirmation)).status, 409)
    assert.equal((await submit(row, report.confirmation, p, false)).status, 422)
    assert.equal((await data()).units.length, 0)
  })
  await t.test('Blocage des doublons, titres absents et prix nuls', async () => {
    for (const bad of [row, row.replace('E-1', 'E-2'), row.replace('61/01', '65/01')])
      assert.equal((await submit(row + '\n' + bad)).status, 409)
    for (const bad of [row.replace('61/01', ''), row.replace('600000,55', '0')])
      assert.equal((await submit(bad)).status, 400)
  })
  await t.test('Une seule confirmation réussit et le titre est protégé entre projets', async () => {
    const results = await Promise.all([
      submit(row, report.confirmation),
      submit(row, report.confirmation),
    ])
    assert.deepEqual(results.map((x) => x.status).sort(), [200, 409])
    assert.equal((await data()).units.length, 1)
    const imports = (await data()).audit.filter((a) => a.action === 'IMPORT')
    assert.equal(imports.length, 1)
    assert.equal(imports[0].details.sha256, sha)
    assert.equal(imports[0].details.total, report.total)
    assert.equal(imports[0].record_id, p)
    assert.equal((await submit(row, undefined, q)).status, 409)
  })
})

test('Import partagé : titre mère, titre individuel et disponibilité obligatoires', async () => {
  const saved = { ...process.env }
  try {
    Object.assign(process.env, {
      PS_DEMO: '0',
      NEXTAUTH_URL: 'https://test.example.org',
      DATABASE_URL: 'postgresql://localhost/unused',
      AUTH_SECRET: randomBytes(48).toString('hex'),
    })
    const id = randomUUID()
    const headers = 'lot_code;tf_individuel;kind;area;base_price;availability;tf_mere'
    const input = (str: string, columns = headers) =>
      parseUnits(new File([columns + '\n' + str], 'essai.csv'), id)
    await assert.rejects(parseUnits(csv(row), id), /TF mère/)
    await assert.rejects(input(row + ';   '), /TF mère absent/)
    await assert.rejects(
      input(
        row + ';01/02',
        headers.replace('availability', 'statut').replace('tf_mere', 'disponibilité'),
      ),
      /En-têtes/,
    )
    await assert.rejects(input(row + ';01/02', headers.replace('availability;', '')), /disponibilité/)
    await assert.rejects(input(row + ';01/02', headers.replace('tf_individuel;', '')), /TF individuel/)
    const [record] = await input(
      row + ';01/02',
      headers.replace('tf_mere', 'TF mère').replace('availability', 'Disponibilité'),
    )
    assert.equal(record.sourceTitle, '01/02')
  } finally {
    process.env = saved
  }
})

test('Classeur Excel : le TF mère de chaque ligne doit correspondre au projet, même après un premier contrôle', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  const email = 'approbation@example.org'
  await ownerTx((tx) => initCompany(tx, 'Agence de test', email))
  const who = await demoAccount(email)
  process.env.AUTH_SECRET = randomBytes(48).toString('hex')
  const project = await scoped(who, (tx, user) =>
    execute(tx, user, { action: 'project', tf_mere: '012/03', city: 'Fès', name: 'Test de titre' }),
  )
  const parse = async (second: string) => {
    const book = new ExcelJS.Workbook()
    const sheet = book.addWorksheet('Lots')
    sheet.addRows([
      ['Lot', 'Titre foncier', 'Type', 'Surface', 'Prix de base', 'Statut', 'TF mère'],
      ['P1', '256/03', 'Parking', 15, 50000, 'Disponible', '012/03'],
      ['P2', '257/03', 'Parking', 14, 55000, 'Disponible', second],
    ])
    return parseUnits(
      new File([new Uint8Array(await book.xlsx.writeBuffer())], 'stock.xlsx'),
      project.id,
    )
  }
  const valid = await parse('012 / 03')
  const wrong = await parse('12/03')
  const inspect = (rows: typeof valid, confirmation: string | null = null) =>
    scoped(who, (tx, user) => inspectStock(tx, user, rows, confirmation, 'a'.repeat(64)))
  await assert.rejects(inspect(wrong), /Ligne 3/)
  const report = await inspect(valid)
  assert.ok('confirmation' in report)
  assert.equal(report.total, '105 000,00')
  await assert.rejects(inspect(valid, '123'), /Contrôle expiré/)
  await assert.rejects(inspect(wrong, report.confirmation), /TF mère/)
  assert.equal((await scoped(who, snapshot)).units.length, 0)
  await inspect(valid, report.confirmation)
  assert.equal((await scoped(who, snapshot)).units.length, 2)
})

test('Le modèle fourni est vide et la feuille de guide ne peut pas créer un lot', async () => {
  const template = await readFile('public/ORO_STOCKS_Referentiel.xlsx')
  await assert.rejects(
    parseUnits(new File([new Uint8Array(template)], 'reference.xlsx'), randomUUID(), true),
    /Entre 1 et 2 000 lots/,
  )
})
test('Excel partagé refuse les lignes masquées, formules, dates et titres numériques', async () => {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('Lots disponibles')
  sheet.addRows([
    ['Lot', 'TF individuel', 'Type', 'Surface (m²)', 'Prix de base', 'Disponibilité', 'TF mère'],
    ['A-001', '001245/03', 'Appartement', 78.5, 750000, 'Disponible', '000810/03'],
  ])
  const run = async () =>
    parseUnits(
      new File([new Uint8Array(await book.xlsx.writeBuffer())], 'stock.xlsx'),
      randomUUID(),
      true,
    )
  assert.equal((await run())[0].tf_individuel, '001245/03')
  sheet.getRow(2).hidden = true
  await assert.rejects(run(), /masquée/)
  sheet.getRow(2).hidden = false
  sheet.getCell('B2').value = 1245
  await assert.rejects(run(), /format texte/)
  sheet.getCell('B2').value = new Date()
  await assert.rejects(run(), /sans date/)
  sheet.getCell('B2').value = '001245/03'
  sheet.getCell('E2').value = { formula: '1+1', result: 2 }
  await assert.rejects(run(), /formule/)
})
test('Montant avec espaces de milliers accepté, groupes incorrects refusés', async () => {
  const valid = await parseUnits(csv(row.replace('600000', '600 000')), randomUUID())
  assert.equal(valid[0].base_price, '600000.55')
  await assert.rejects(parseUnits(csv(row.replace('600000', '6 00 000')), randomUUID()), /prix/)
})
