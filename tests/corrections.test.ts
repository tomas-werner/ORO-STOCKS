import { test } from 'node:test'
import assert from 'node:assert/strict'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx } from '../scripts/database'
import { demoAccount, scoped, type Principal } from '../lib/server/db'
import { execute } from '../lib/server/actions'
import { snapshot } from '../lib/server/read'
import { today } from '../lib/shared'

test('Lot 1 : corrections encadrées et archivage', async (t) => {
  const pg = await temporaryDatabase()
  t.after(pg.stop)
  Object.assign(process.env, { NODE_ENV: 'development', PS_DEMO: '1', ORO_PERSIST: '1' })
  await ownerTx((tx) => initCompany(tx, 'Atlas', 'ps.admin@gmail.com'))
  const user = (role: string) => demoAccount('ps.' + role + '@gmail.com')
  const admin = await user('admin')
  const cmd = async (w: Principal, input: unknown) => scoped(w, (tx, u) => execute(tx, u, input))
  const read = (w: Principal = admin) => scoped(w, snapshot)
  for (const role of ['COMMERCIAL', 'COMPTABLE', 'JURIDIQUE', 'DAF'])
    await cmd(admin, {
      action: 'user',
      name: role,
      email: 'ps.' + role.toLowerCase() + '@gmail.com',
      role,
      is_active: true,
    })
  const [legal, biz, daf, compta] = await Promise.all(
    ['juridique', 'commercial', 'daf', 'comptable'].map(user),
  )
  const pid = (await cmd(admin, { action: 'project', name: 'Alia', city: 'Rabat', tf_mere: '82/01' })).id
  const nid = (await cmd(admin, { action: 'notary', name: 'Me Test', city: 'Rabat' })).id
  const uid = (
    await cmd(legal, {
      action: 'unit',
      project_id: pid,
      lot_code: 'A-1',
      area: 61,
      kind: 'Appartement',
      base_price: 250000,
    })
  ).id

  await t.test('Correction lot tracée, rôle et motif exigés', async () => {
    await assert.rejects(
      cmd(biz, { action: 'correctUnit', id: uid, area: 62, base_price: 255000, reason: 'Erreur de saisie' }),
    )
    await assert.rejects(
      cmd(legal, { action: 'correctUnit', id: uid, area: 62, base_price: 255000, reason: '' }),
    )
    await cmd(legal, {
      action: 'correctUnit',
      id: uid,
      area: 62.5,
      base_price: 255000,
      reason: 'Surface du plan définitif',
    })
    const unit = (await read()).units[0]
    assert.equal(unit.area, '62.50')
    assert.equal(unit.base_price, '255000.00')
    const trace = (await read()).audit.find((a) => a.action === 'CORRECTION')
    assert.equal(trace?.details.reason, 'Surface du plan définitif')
    assert.deepEqual(trace?.details.before, { area: '61.00', base_price: '250000.00' })
  })

  const did = (
    await cmd(biz, {
      action: 'deal',
      unit_id: uid,
      notary_id: nid,
      client: 'Test',
      agreed_price: 240000,
    })
  ).id
  const pay = (
    await cmd(compta, {
      action: 'payment',
      deal_id: did,
      paid_at: today(),
      amount: 100000,
      method: 'Virement',
      reference: 'VIR-1',
      is_escrow: false,
      vat_rate: 20,
    })
  ).id

  await t.test('Correction dossier et paiement, bornes respectées', async () => {
    await assert.rejects(
      cmd(legal, {
        action: 'correctDeal',
        id: did,
        agreed_price: 90000,
        client: 'Test',
        reason: 'Prix inférieur aux paiements',
      }),
    )
    await cmd(daf, {
      action: 'correctDeal',
      id: did,
      agreed_price: 245000,
      client: 'Test Corrigé',
      phone: '0600000000',
      reason: 'Avenant signé',
    })
    assert.equal((await read()).clients[0].name, 'Test Corrigé')
    // Paiement encaissé : comptable refusé, DAF accepté, TVA recalculée.
    await assert.rejects(
      cmd(compta, { action: 'correctPayment', id: pay, amount: 110000, reason: 'Erreur de montant' }),
    )
    await cmd(daf, { action: 'correctPayment', id: pay, amount: 120000, reason: 'Relevé bancaire' })
    const payment = (await read(daf)).payments[0]
    assert.equal(payment.amount, '120000.00')
    assert.equal(payment.vat_amount, '20000.00')
    await assert.rejects(
      cmd(daf, { action: 'correctPayment', id: pay, amount: 300000, reason: 'Dépasse le prix' }),
    )
  })

  await t.test('Archivage refusé avec dossier en cours, vue archivée masquée', async () => {
    await assert.rejects(
      cmd(admin, { action: 'archive', entity: 'project', id: pid, archived: true, reason: 'Fin de programme' }),
    )
    await assert.rejects(
      cmd(admin, { action: 'archive', entity: 'notary', id: nid, archived: true, reason: 'Étude fermée' }),
    )
    await cmd(admin, { action: 'view', entity_type: 'units', name: 'Vue test', hidden: [] })
    const view = (await read()).views[0]
    await cmd(admin, { action: 'archive', entity: 'view', id: view.id, archived: true, reason: 'Vue obsolète' })
    assert.equal((await read()).views.length, 0)
    const pid2 = (await cmd(admin, { action: 'project', name: 'Vide', city: 'Salé', tf_mere: '9/02' })).id
    await cmd(admin, { action: 'archive', entity: 'project', id: pid2, archived: true, reason: 'Programme abandonné' })
    assert.ok((await read()).projects.find((p) => p.id === pid2)?.archived_at)
    await assert.rejects(
      cmd(legal, {
        action: 'unit',
        project_id: pid2,
        lot_code: 'B-1',
        area: 50,
        kind: 'Appartement',
        base_price: 100000,
      }),
    )
  })
})
