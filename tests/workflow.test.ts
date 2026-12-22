import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx, withOwner } from '../scripts/database'
import { db, scoped, login, context, type Principal } from '../lib/server/db'
import { execute } from '../lib/server/actions'
import { snapshot } from '../lib/server/read'
import { receipt, today } from '../lib/shared'
import { dataRows } from '../lib/model'
import { acts, logs, units, users } from '../db/schema'
import { eq, sql } from 'drizzle-orm'
import { importUnits, parseUnits, exportGrid, csv } from '../lib/server/files'
import Excel from 'exceljs'
import { ticket, confirm, downloadLink, deliver, pdfHash } from '../lib/server/documents'
import { PDFDocument } from 'pdf-lib'
import { past } from '../scripts/fixtures'
import { NextRequest } from 'next/server'
import { POST } from '../app/api/actions/route'
import { GET } from '../app/api/data/route'
import { encode } from 'next-auth/jwt'
const user = (r: string) => ({ email: 'ps.' + r + '@gmail.com', sub: 'id-' + r })
const admin = user('admin'),
  legal = user('juridique'),
  biz = user('commercial'),
  daf = user('daf'),
  compta = user('comptable')
const cmd = async (w: Principal, input: unknown) => scoped(w, (tx, u) => execute(tx, u, input))
const read = (w: Principal = admin) => scoped(w, snapshot)
test('Délai strict, relance et réception', () => {
  const status = { sent_at: past(30), reminded_at: null, signed_at: null, received_at: null }
  assert.equal(receipt(status).late, false)
  assert.equal(receipt({ ...status, sent_at: past(31) }).late, true)
  assert.equal(receipt({ ...status, sent_at: past(41), reminded_at: past(6) }).age, 6)
  assert.equal(receipt({ ...status, signed_at: today() }).state, 'waiting')
  assert.equal(receipt({ ...status, received_at: today(), sent_at: past(42) }).late, false)
})
test('Transaction de bout en bout sur PostgreSQL', async (t) => {
  const pg = await temporaryDatabase()
  t.after(pg.stop)
  process.env.AUTH_SECRET = 'X'.repeat(48)
  process.env.NEXTAUTH_URL = 'http://localhost:3000'
  Object.assign(process.env, {
    ORO_AUTH_MODE: 'google',
    GOOGLE_CLIENT_ID: 'simulation',
    GOOGLE_CLIENT_SECRET: 'simulation',
  })
  const a = await ownerTx((tx) => initCompany(tx, 'Atlas', admin.email))
  const b = await ownerTx((tx) =>
    initCompany(tx, 'Société 2', 'ps.other@gmail.com', 'Admin 2', 'id-other'),
  )
  await t.test('Gmail vérifié, liaison au sub et compte inactif', async () => {
    assert.equal(await login('unknown@gmail.com', 'foo', null, true), false)
    assert.equal(await login(admin.email, admin.sub, null, false), false)
    assert.equal(await login(admin.email, admin.sub, null, true), true)
    assert.equal(await login(admin.email, 'wrong', null, true), false)
    for (const role of ['COMMERCIAL', 'COMPTABLE', 'JURIDIQUE', 'DAF']) {
      const p = user(role.toLowerCase())
      await cmd(admin, { action: 'user', name: role, email: p.email, role, is_active: true })
      assert.ok(await login(p.email, p.sub, null, true))
    }
    await cmd(admin, {
      action: 'user',
      email: biz.email,
      name: 'Vente',
      role: 'COMMERCIAL',
      is_active: false,
    })
    await assert.rejects(read(biz))
    assert.equal(await login(biz.email, biz.sub, null, true), false)
    await cmd(admin, {
      action: 'user',
      email: biz.email,
      name: 'Commercial',
      role: 'COMMERCIAL',
      is_active: true,
    })
  })
  await t.test('Routes HTTP, session, vérification de l’origine', async () => {
    const url = 'http://localhost:3000/api/'
    assert.equal((await GET(new NextRequest(url + 'data'))).status, 401)
    const tok = await encode({ secret: process.env.AUTH_SECRET!, token: admin })
    const headers = {
      authorization: 'Bearer ' + tok,
      'x-requested-with': 'ORO STOCKS',
      origin: 'https://example.org',
    }
    assert.equal(
      (await POST(new NextRequest(url + 'actions', { method: 'POST', headers, body: '{}' }))).status,
      403,
    )
    assert.equal((await GET(new NextRequest(url + 'data', { headers }))).status, 200)
  })
  const pid = (await cmd(admin, { action: 'project', name: 'Alia', city: 'Rabat', tf_mere: '82/01' })).id
  const nid = (await cmd(admin, { action: 'notary', name: 'Me Test', city: 'Rabat' })).id
  const unit = {
    action: 'unit',
    project_id: pid,
    lot_code: 'A-1',
    area: 61,
    kind: 'Appartement',
    base_price: 250000,
  }
  const uid = (await cmd(legal, unit)).id
  const deal = { action: 'deal', unit_id: uid, notary_id: nid, client: 'Test', agreed_price: 240000 }
  await t.test('RLS, clés inter-sociétés et révocation des droits', async () => {
    await assert.rejects(read({ ...admin, tenant: b.tenant_id }))
    await scoped(user('other'), async (tx) => assert.equal((await tx.select().from(units)).length, 0))
    await assert.rejects(cmd(user('other'), { ...unit, lot_code: 'B' }))
    await assert.rejects(cmd(biz, { ...unit, lot_code: 'C' }))
    await assert.rejects(
      cmd(legal, { action: 'user', role: 'ADMIN', name: 'X', email: legal.email, is_active: true }),
    )
    assert.equal((await read(daf)).team.length, 0)
  })
  await t.test('Huit réservations concurrentes, un dossier et un acquéreur', async () => {
    const outcomes = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) => cmd(biz, { ...deal, client: 'Client ' + i })),
    )
    assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1)
    assert.equal((await read()).clients.length, 1)
    assert.equal((await read(biz)).units.length, 0)
    assert.equal((await read(biz)).deals.length, 0)
  })
  const did = (await read()).deals[0].id
  const start = (act_type: string) =>
    cmd(legal, { action: 'act', act_type, sent_at: past(33), deal_id: did })
  const validate = (id: string) => ({ action: 'validate', id })
  await t.test('Saut d’étape et changement manuel du statut interdits', async () => {
    await assert.rejects(start('ACTE_VENTE'))
    await assert.rejects(
      scoped(admin, async (tx) => tx.update(units).set({ status: 'SOLD' }).where(eq(units.id, uid))),
    )
  })
  const act = (await start('COMPROMIS')).id
  await t.test('Réception, document, contrôle SHA-256 et URL temporaire', async () => {
    await assert.rejects(cmd(legal, validate(act)))
    await cmd(legal, { action: 'remind', id: act, reminded_at: past(2) })
    await cmd(legal, {
      action: 'tracking',
      id: act,
      signed_at: past(1),
      received_at: today(),
      ref_number: 'ABC',
    })
    const pdf = await PDFDocument.create()
    pdf.addPage()
    const bytes = Buffer.from(await pdf.save())
    process.env.PS_DEMO = '1'
    Object.assign(process.env, { NODE_ENV: 'development' })
    process.env.PS_DEMO_FILES = pg.directory
    const input = { id: act, hash: pdfHash(bytes) }
    const { proof } = await scoped(legal, (tx, u) => ticket(tx, u, input))
    await assert.rejects(scoped(biz, (tx, u) => ticket(tx, u, input)))
    await assert.rejects(
      confirm(legal, { ...proof, token: 'a'.repeat(64) }, new File([new Uint8Array(bytes)], 'x.pdf')),
    )
    await assert.rejects(confirm(legal, proof, new File(['%PDF-fauxfaux%%EOF'], 'x.pdf')))
    await confirm(legal, proof, new File([new Uint8Array(bytes)], 'x.pdf'))
    const { url } = await scoped(daf, (tx, u) => downloadLink(tx, u, { id: act, download: false }))
    const params = new URL(url, 'http://localhost').searchParams
    await assert.rejects(deliver(biz, act, params))
    assert.deepEqual(Buffer.from(await (await deliver(daf, act, params)).arrayBuffer()), bytes)
    params.set('until', '1')
    await assert.rejects(deliver(daf, act, params))
    process.env.PS_DEMO = '0'
    await assert.rejects(cmd(daf, validate(act)))
    await cmd(legal, validate(act))
    await assert.rejects(cmd(legal, validate(act)))
    assert.equal((await read()).units[0].status, 'COMPROMIS')
  })
  await t.test('Séquestre, TVA TTC, déblocage unique et dépassement', async () => {
    const p = {
      action: 'payment',
      deal_id: did,
      reference: 'V1',
      method: 'Chèque',
      amount: 12000,
      vat_rate: 20,
      is_escrow: true,
      paid_at: today(),
    }
    await assert.rejects(cmd(legal, p))
    const pid = (await cmd(compta, p)).id
    const r = dataRows(await read(daf)).finance[0]
    assert.deepEqual([r.escrow, r.received, r.balance, r.vat, r.escrowVat], [12000, 0, 228000, 0, 2000])
    const release = { action: 'release', id: pid, released_at: today() }
    await cmd(compta, release)
    await assert.rejects(cmd(compta, release))
    const s = dataRows(await read(daf)).finance[0]
    assert.deepEqual([s.escrow, s.received, s.balance, s.vat], [0, 12000, 228000, 2000])
    await assert.rejects(cmd(compta, { ...p, reference: 'V2', amount: 230000 }))
  })
  await t.test('Vente puis expédition, pas de revente après clôture', async () => {
    for (const [stage, status] of [
      ['ACTE_VENTE', 'SOLD'],
      ['EXPEDITION', 'CLOSED'],
    ]) {
      const id = (await start(stage)).id
      await scoped(legal, async (tx) =>
        tx
          .update(acts)
          .set({
            ref_number: 'Ref',
            signed_at: today(),
            received_at: today(),
            registered_at: today(),
            dgi_receipt_number: 'A',
            ancfcc_requisition_no: 'B',
            cloudinary_asset_id: randomUUID(),
            cloudinary_public_id: randomUUID(),
            cloudinary_version: 1,
            sha256_hash: 'a'.repeat(64),
          })
          .where(eq(acts.id, id)),
      )
      await cmd(legal, validate(id))
      assert.equal((await read()).units[0].status, status)
    }
    await assert.rejects(cmd(biz, deal))
  })
  await t.test('Résiliation soumise à la DAF et retour au stock', async () => {
    const unit_id = (await cmd(admin, { ...unit, lot_code: 'A-2' })).id
    const deal_id = (await cmd(legal, { ...deal, unit_id, sent_at: today() })).id
    const { id } = await cmd(legal, {
      action: 'act',
      act_type: 'RESILIATION',
      sent_at: today(),
      deal_id,
      cancellation_reason: 'Désistement',
    })
    await scoped(legal, async (tx) =>
      tx
        .update(acts)
        .set({
          ref_number: 'R',
          signed_at: today(),
          received_at: today(),
          cloudinary_asset_id: randomUUID(),
          cloudinary_public_id: randomUUID(),
          cloudinary_version: 1,
          sha256_hash: 'b'.repeat(64),
        })
        .where(eq(acts.id, id)),
    )
    await assert.rejects(cmd(legal, validate(id)))
    await cmd(daf, validate(id))
    assert.equal((await read(biz)).units[0].id, unit_id)
    await cmd(biz, { ...deal, unit_id })
    assert.equal((await read()).deals.filter((d) => d.unit_id === unit_id).length, 2)
  })
  await t.test('Colonnes typées, vues, export Excel / CSV et archivage', async () => {
    const { id } = await cmd(admin, {
      action: 'field',
      entity_type: 'units',
      field_type: 'NUMBER',
      label: 'Étage',
    })
    const key = (await read()).fields[0].field_key
    const patch = { action: 'custom', entity_type: 'units', id: uid }
    await assert.rejects(cmd(admin, { ...patch, values: { [key]: '4' } }))
    await cmd(legal, { ...patch, values: { [key]: 4 } })
    await cmd(admin, { action: 'view', entity_type: 'units', name: 'Lots', hidden: ['tf'] })
    assert.equal((await read(legal)).views.length, 0)
    const exp = (format: string) => ({ grid: 'units', ids: [uid], format, hidden: ['tf'] })
    await assert.rejects(scoped(biz, (tx, u) => exportGrid(tx, u, exp('xlsx'))))
    const book = new Excel.Workbook()
    await book.xlsx.load(
      await (await scoped(admin, (tx, u) => exportGrid(tx, u, exp('xlsx')))).arrayBuffer(),
    )
    const sheet = book.worksheets[0]
    assert.ok((sheet.getRow(1).values as string[]).includes('Étage'))
    assert.ok(!(sheet.getRow(1).values as string[]).includes('Titre foncier'))
    assert.equal(sheet.getRow(2).getCell(sheet.columnCount).value, 4)
    assert.match(await (await scoped(admin, (tx, u) => exportGrid(tx, u, exp('csv')))).text(), /Étage/)
    assert.ok(csv([['=TEST']]).includes("'="))
    await cmd(admin, { action: 'editField', id, is_archived: true, sort_order: 2, label: 'Étage' })
    assert.equal((await read(legal)).fields.length, 0)
    assert.equal((await read()).units.find((u) => u.id === uid)?.custom_data[key], 4)
  })
  await t.test('Imports CSV et XLSX atomiques', async () => {
    const header = ['lot_code', 'tf_individuel', 'kind', 'area', 'base_price']
    const file = new File([csv([header, ['G-1', '35/8', 'Parking', 15, 50000]])], 'lots.csv')
    const rows = await parseUnits(file, pid)
    await scoped(admin, (tx, u) => importUnits(tx, u, rows))
    const book = new Excel.Workbook()
    book.addWorksheet('Lots').addRows([header, ['G-2', '36/8', 'Parking', 14, 50000]])
    const x = await parseUnits(
      new File([new Uint8Array(await book.xlsx.writeBuffer())], 'lots.xlsx'),
      pid,
    )
    await assert.rejects(scoped(admin, (tx, u) => importUnits(tx, u, [...x, ...rows])))
    assert.ok(!(await read()).units.find((u) => u.lot_code === 'G-2'))
    await scoped(admin, (tx, u) => importUnits(tx, u, x))
  })
  await t.test('Journal protégé contre écrasement et suppression', async () => {
    assert.ok((await read()).audit.length > 0)
    await assert.rejects(scoped(admin, async (tx) => tx.delete(logs)))
    await assert.rejects(withOwner((c) => c.query('truncate audit_logs')))
  })
})
