import { test } from 'node:test'
import assert from 'node:assert/strict'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx } from '../scripts/database'
import { demoAccount, scoped, type Principal } from '../lib/server/db'
import { execute } from '../lib/server/actions'
import { snapshot } from '../lib/server/read'
import { allocateCover, collectionAlerts, collectionTotals, recoveryFor } from '../lib/cheques'
import { defaultSettings, today } from '../lib/shared'

const past = (days: number) => new Date(Date.parse(today()) - days * 86400000).toISOString().slice(0, 10)
const future = (days: number) => past(-days)

test('Lot 4 calculs purs : couverture, reste à recouvrer, alertes', () => {
  const allocated = allocateCover([{ amount: '100.00' }, { amount: '50.00' }], 6000, [
    { amount: '70.00', due_at: future(10) },
  ])
  assert.deepEqual(
    allocated.map((a) => [a.paid_cents, a.cheque_cents, a.remaining_cents]),
    [
      [6000, 4000, 0],
      [0, 3000, 2000],
    ],
  )
  const rec = recoveryFor({
    deal_id: 'd1',
    price_cents: 100000,
    paid_cents: 25000,
    day: today(),
    cheques: [
      { deal_id: 'd1', amount: '200.00', status: 'IN_PORTFOLIO', due_at: past(2) },
      { deal_id: 'd1', amount: '100.00', status: 'UNPAID', due_at: past(20) },
      { deal_id: 'd1', amount: '50.00', status: 'CLEARED', due_at: past(30) },
    ],
    overdueCallCents: 10000,
  })
  assert.equal(rec.remaining_cents, 75000)
  assert.equal(rec.covered_cents, 30000)
  assert.equal(rec.net_cents, 45000)
  assert.equal(rec.overdue_cents, 30000)
  const alerts = collectionAlerts({
    day: today(),
    settings: { cheque_due_alert_days: 7, remittance_settlement_days: 10, recovery_alert_days: 30 },
    cheques: [
      {
        id: 'c1',
        deal_id: 'd1',
        amount: '10.00',
        status: 'IN_PORTFOLIO',
        due_at: future(3),
        cheque_number: '1',
        bank: 'B',
        lot_code: 'A-1',
        client: 'X',
      },
      {
        id: 'c2',
        deal_id: 'd1',
        amount: '10.00',
        status: 'REMITTED',
        due_at: past(15),
        remitted_at: past(12),
        cheque_number: '2',
        bank: 'B',
        lot_code: 'A-1',
        client: 'X',
      },
    ],
    remittances: [],
    recoveries: [{ ...rec, lot_code: 'A-1', client: 'X', overdue_since_days: 45 }],
  })
  assert.deepEqual(alerts.map((a) => a.kind).sort(), [
    'CHEQUE_DUE_SOON',
    'RECOVERY_OVERDUE',
    'REMITTANCE_STALE',
  ])
  const totals = collectionTotals(
    [
      { deal_id: 'd1', amount: '10.00', status: 'IN_PORTFOLIO', due_at: future(5) },
      { deal_id: 'd1', amount: '20.00', status: 'UNPAID', due_at: past(5) },
    ],
    today(),
  )
  assert.equal(totals.due_30d_cents, 1000)
  assert.equal(totals.unpaid_cents, 2000)
})

test('Lot 4 : portefeuille, remises, encaissement, impayé, recouvrement', async (t) => {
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
  const nid = (
    await cmd(admin, { action: 'notary', name: 'Me Test', city: 'Rabat', email: 'etude@example.com' })
  ).id
  const mkDeal = async (code: string, price: number) => {
    const unit = await cmd(legal, {
      action: 'unit',
      project_id: pid,
      lot_code: code,
      area: 61,
      kind: 'Appartement',
      base_price: price,
    })
    return (
      await cmd(legal, {
        action: 'deal',
        unit_id: unit.id,
        notary_id: nid,
        client: 'Acquéreur ' + code,
        agreed_price: price,
      })
    ).id
  }
  const deal1 = await mkDeal('A-1', 1000000)
  const cheque = (over: Record<string, unknown> = {}) => ({
    action: 'cheque',
    deal_id: deal1,
    instrument_kind: 'CHEQUE',
    cheque_number: '1001',
    bank: 'Banque Test',
    amount: 100000,
    vat_rate: 20,
    received_at: today(),
    due_at: future(30),
    ...over,
  })

  await t.test('Réception : plafond prix, doublon numéro, rôles, pas un paiement', async () => {
    await assert.rejects(cmd(biz, cheque()))
    await assert.rejects(cmd(legal, cheque()))
    await assert.rejects(cmd(compta, cheque({ amount: 1000000.01 })), /dépassent|prix/)
    const first = await cmd(compta, cheque())
    assert.ok(first.id)
    ;(t as unknown as { c1: string }).c1 = first.id
    // Même numéro + même banque (casse/espaces ignorés) : doublon refusé.
    await assert.rejects(cmd(compta, cheque({ cheque_number: ' 1001 ', bank: 'banque test' })))
    // Plafond : paiements + portefeuille <= prix convenu.
    await assert.rejects(cmd(daf, cheque({ cheque_number: '1002', amount: 900000.01 })), /dépassent/)
    const data = await read()
    assert.equal(data.payments.length, 0)
    const rec = data.recovery.find((r) => r.deal_id === deal1)!
    assert.equal(rec.portfolio_cents, 10000000)
    assert.equal(rec.net_cents, 90000000)
    assert.equal(data.vefaPaid.find((v) => v.deal_id === deal1)?.paid_pct, 0)
    // Commercial et juridique ne voient ni chèques ni recouvrement.
    for (const w of [biz, legal]) {
      const scopedData = await read(w)
      assert.equal(scopedData.cheques.length, 0)
      assert.equal(scopedData.collectionSummary, null)
    }
  })
  const c1 = (t as unknown as { c1: string }).c1

  await t.test('Remise en banque : bordereau, total, double remise refusée', async () => {
    const c2 = await cmd(compta, cheque({ cheque_number: '1003', amount: 50000, due_at: future(5) }))
    ;(t as unknown as { c2: string }).c2 = c2.id
    await assert.rejects(
      cmd(compta, {
        action: 'bankRemittance',
        bank: 'Banque Test',
        deposited_at: today(),
        cheque_ids: [],
      }),
    )
    const remittance = await cmd(daf, {
      action: 'bankRemittance',
      bank: 'Banque Test',
      deposited_at: today(),
      cheque_ids: [c1, c2.id],
    })
    assert.match(remittance.reference!, /^RB-\d{4}-0001$/)
    assert.equal(remittance.amount, '150000.00')
    assert.equal(remittance.count, 2)
    ;(t as unknown as { rb1: string }).rb1 = remittance.id
    await assert.rejects(
      cmd(compta, {
        action: 'bankRemittance',
        bank: 'Banque Test',
        deposited_at: today(),
        cheque_ids: [c1],
      }),
      /déjà remis/,
    )
    const data = await read()
    assert.equal(data.cheques.filter((c) => c.status === 'REMITTED').length, 2)
    assert.equal(data.collectionSummary?.remitted_cents, 15000000)
    // Annulation d'un chèque remis interdite.
    await assert.rejects(cmd(daf, { action: 'cancelCheque', id: c1, reason: 'Erreur' }), /déjà remis/)
  })
  const c2 = (t as unknown as { c2: string }).c2
  const rb1 = (t as unknown as { rb1: string }).rb1

  await t.test('Encaissement : paiement créé, TVA, % payé avance, remise réglée', async () => {
    await assert.rejects(
      cmd(compta, { action: 'chequeOutcome', id: c2, outcome: 'UNPAID', date: today() }),
      /Motif/,
    )
    const cleared = await cmd(compta, {
      action: 'chequeOutcome',
      id: c1,
      outcome: 'CLEARED',
      date: today(),
    })
    assert.ok(cleared.payment_id)
    let data = await read()
    const payment = data.payments.find((p) => p.id === cleared.payment_id)!
    assert.equal(payment.amount, '100000.00')
    assert.equal(payment.method, 'Chèque')
    assert.equal(payment.vat_amount, '16666.67')
    assert.equal(payment.is_released, true)
    assert.equal(data.vefaPaid.find((v) => v.deal_id === deal1)?.paid_pct, 10)
    assert.ok(data.audit.some((a) => a.action === 'CHEQUE_CLEARED'))
    // Second sort bancaire refusé.
    await assert.rejects(
      cmd(compta, { action: 'chequeOutcome', id: c1, outcome: 'CLEARED', date: today() }),
      /non remis/,
    )
    // Impayé sur le second : créance rouverte, remise réglée.
    await cmd(daf, {
      action: 'chequeOutcome',
      id: c2,
      outcome: 'UNPAID',
      date: today(),
      reason: 'Provision insuffisante',
    })
    data = await read()
    assert.equal(data.remittances.find((b) => b.id === rb1)?.status, 'SETTLED')
    const rec = data.recovery.find((r) => r.deal_id === deal1)!
    assert.equal(rec.paid_cents, 10000000)
    assert.equal(rec.unpaid_cents, 5000000)
    assert.equal(rec.net_cents, 85000000)
    assert.equal(rec.overdue_cents, 5000000)
    assert.ok(data.collectionAlerts.some((a) => a.kind === 'CHEQUE_UNPAID'))
    assert.ok(data.audit.some((a) => a.action === 'CHEQUE_UNPAID'))
    // Remise réglée non annulable.
    await assert.rejects(cmd(daf, { action: 'cancelRemittance', id: rb1, reason: 'Erreur' }), /réglée/)
  })

  await t.test('Re-remise d’un impayé puis annulation de remise et de chèque', async () => {
    const rb2 = await cmd(compta, {
      action: 'bankRemittance',
      bank: 'Banque Test',
      deposited_at: today(),
      cheque_ids: [c2],
    })
    assert.match(rb2.reference!, /^RB-\d{4}-0002$/)
    await cmd(daf, { action: 'cancelRemittance', id: rb2.id, reason: 'Bordereau refait' })
    let data = await read()
    assert.equal(data.cheques.find((c) => c.id === c2)?.status, 'UNPAID')
    assert.equal(data.remittances.find((b) => b.id === rb2.id)?.status, 'CANCELLED')
    assert.ok(data.audit.some((a) => a.action === 'REMITTANCE_CANCELLED'))
    // Annulation motivée de l'impayé : reste net rouvre, numéro réutilisable.
    await cmd(daf, { action: 'cancelCheque', id: c2, reason: 'Restitué contre virement' })
    data = await read()
    const rec = data.recovery.find((r) => r.deal_id === deal1)!
    assert.equal(rec.unpaid_cents, 0)
    assert.equal(rec.net_cents, 90000000)
    const again = await cmd(compta, cheque({ cheque_number: '1003', amount: 1000 }))
    assert.ok(again.id)
    await cmd(compta, { action: 'cancelCheque', id: again.id, reason: 'Test terminé' })
  })

  await t.test('Couverture VEFA : pas de double appel, prix corrigé borné', async () => {
    await cmd(daf, {
      action: 'vefaProfile',
      project_id: null,
      name: 'Profil société',
      prenotation_threshold_pct: 50,
      guarantee_alert_days: 30,
      permit_alert_days: 30,
      fund_call_due_days: 15,
      activate: true,
      lines: [
        { label: 'Signature', milestone_key: 'signature', percent: 20, trigger_type: 'SIGNING' },
        { label: 'Livraison', milestone_key: 'livraison', percent: 80, trigger_type: 'DELIVERY' },
      ],
    })
    const deal2 = await mkDeal('A-2', 500000)
    await cmd(compta, { action: 'generateSchedule', deal_id: deal2 })
    let data = await read()
    const first = data.installments.find((i) => i.deal_id === deal2 && i.sort_order === 1)!
    assert.equal(first.amount, '100000.00')
    // Chèque couvrant toute la première échéance : appel refusé.
    await cmd(compta, {
      action: 'cheque',
      deal_id: deal2,
      installment_id: first.id,
      cheque_number: '2001',
      bank: 'Banque Test',
      amount: 100000,
      vat_rate: 0,
      received_at: today(),
      due_at: future(60),
    })
    data = await read()
    const covered = data.installments.find((i) => i.id === first.id)!
    assert.equal(covered.cheque_amount, '100000.00')
    assert.equal(covered.remaining_amount, '0.00')
    await assert.rejects(cmd(compta, { action: 'issueFundCall', id: first.id }), /couverte/)
    // Échéance d'un autre dossier refusée en base.
    const other = data.installments.find((i) => i.deal_id === deal2 && i.sort_order === 2)!
    await assert.rejects(
      cmd(compta, {
        action: 'cheque',
        deal_id: deal1,
        installment_id: other.id,
        cheque_number: '2002',
        bank: 'Banque Test',
        amount: 1000,
        vat_rate: 0,
        received_at: today(),
        due_at: future(10),
      }),
      /autre dossier/,
    )
    // Prix corrigé inférieur aux chèques vivants refusé.
    await assert.rejects(
      cmd(daf, {
        action: 'correctDeal',
        id: deal2,
        agreed_price: 90000,
        client: 'Acquéreur A-2',
        reason: 'Baisse de prix',
      }),
      /chèques/,
    )
    // Paiement direct borné par le portefeuille (déclencheur ps_cash).
    await assert.rejects(
      cmd(compta, {
        action: 'payment',
        deal_id: deal2,
        paid_at: today(),
        amount: 400000.01,
        method: 'Virement',
        reference: 'VIR-X',
        is_escrow: false,
        vat_rate: 0,
      }),
      /prix convenu/,
    )
  })

  await t.test('Alertes paramétrables par société', async () => {
    const deal3 = await mkDeal('A-3', 300000)
    await cmd(compta, {
      action: 'cheque',
      deal_id: deal3,
      cheque_number: '3001',
      bank: 'Banque Test',
      amount: 10000,
      vat_rate: 0,
      received_at: past(40),
      due_at: past(1),
    })
    let data = await read()
    assert.ok(data.collectionAlerts.some((a) => a.kind === 'CHEQUE_OVERDUE_PORTFOLIO'))
    await cmd(compta, {
      action: 'cheque',
      deal_id: deal3,
      cheque_number: '3002',
      bank: 'Banque Test',
      amount: 10000,
      vat_rate: 0,
      received_at: today(),
      due_at: future(20),
    })
    data = await read()
    assert.ok(!data.collectionAlerts.some((a) => a.kind === 'CHEQUE_DUE_SOON'))
    // Élargir la fenêtre d'alerte fait apparaître l'échéance à 20 jours.
    await cmd(daf, {
      action: 'businessSettings',
      ...defaultSettings,
      cheque_due_alert_days: 30,
    })
    data = await read()
    assert.ok(data.collectionAlerts.some((a) => a.kind === 'CHEQUE_DUE_SOON'))
    assert.equal(data.settings.cheque_due_alert_days, 30)
  })
})
