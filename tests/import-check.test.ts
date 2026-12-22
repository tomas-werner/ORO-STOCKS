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
  assert.equal(report.total, '600 000,55')
  assert.equal(report.area, '85,24')
  assert.equal((await data()).units.length, 0)
  await t.test('Refus du changement de projet, de prix ou de l’absence de confirmation', async () => {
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
    assert.equal((await submit(row, undefined, q)).status, 409)
  })
})
