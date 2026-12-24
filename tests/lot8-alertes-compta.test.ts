import { test } from 'node:test'
import assert from 'node:assert/strict'
import { internalAlerts, ALERT_CENTER_NOTICE } from '../lib/alerts'
import { accountingJournals, validPeriod, ACCOUNTING_NOTICE } from '../lib/accounting'
import { orphanCleanupDecision, ORPHAN_NOTICE } from '../lib/orphans'

test('Lot 8 centre alertes : appels, impayés, options, notaire, TF unifiés', () => {
  const alerts = internalAlerts({
    day: '2026-12-24', horizonDays: 14, optionAlertDays: 3,
    vefaAlerts: [{ kind: 'CALL_OVERDUE', severity: 'danger', message: 'ancien', deal_id: 'd1' }],
    collectionAlerts: [{ kind: 'CHEQUE_UNPAID', severity: 'danger', message: 'Chèque impayé 50 000 DH', deal_id: 'd1' }],
    titleAlerts: [{ kind: 'TITLE_SPLIT_STALE', severity: 'warning', message: 'TF en retard', unit_id: 'u1' }],
    fundCalls: [
      { id: 'c1', deal_id: 'd1', reference: 'AF-1', amount: '100000.00', due_at: '2026-12-20', status: 'ISSUED' },
      { id: 'c2', deal_id: 'd1', reference: 'AF-2', amount: '1.00', due_at: '2027-03-01', status: 'ISSUED' },
      { id: 'c3', deal_id: 'd1', reference: 'AF-3', amount: '1.00', due_at: '2026-12-25', status: 'CANCELLED' },
    ],
    options: [{ id: 'o1', unit_id: 'u1', client_name: 'Client Fictif', expires_at: '2026-12-26T10:00:00Z', status: 'ACTIVE' }],
    notifications: [{ id: 'n1', subject: 'Relance acte', status: 'PREPARED', deal_id: 'd1', due_at: null }],
    dealLabel: () => '· A-101', unitLabel: () => 'A-101',
  })
  assert.deepEqual(alerts.map((a) => a.category).sort(), ['CHEQUE', 'FUND_CALL', 'NOTARY', 'OPTION', 'TITLE'])
  assert.equal(alerts[0].severity, 'danger')
  assert.ok(alerts.every((a) => a.action.label.length > 0))
  assert.match(ALERT_CENTER_NOTICE, /aucun envoi externe/)
})

test('Lot 8 exports comptables : journaux période, TVA, séquestres', () => {
  assert.equal(validPeriod('2026-12-01', '2026-12-31'), null)
  assert.ok(validPeriod('2026-12-31', '2026-12-01'))
  const { rows, totals } = accountingJournals({
    from: '2026-12-01', to: '2026-12-31', kinds: ['VENTES', 'ENCAISSEMENTS', 'TVA', 'SEQUESTRES'],
    deals: [{ id: 'd1234567', created_at: '2026-12-05T10:00:00Z', agreed_price: '1000000.00', status: 'ACTIVE', project: 'P', lot: 'A-101', client: 'Client' },
            { id: 'd9999999', created_at: '2026-11-05T10:00:00Z', agreed_price: '1.00', status: 'ACTIVE', project: 'P', lot: 'A-102', client: 'Hors période' }],
    payments: [{ id: 'p1', deal_id: 'd1234567', paid_at: '2026-12-10', amount: '110000.00', vat_amount: '10000.00', vat_rate: '10.00', method: 'VIREMENT', reference: 'VIR-1', is_escrow: true, is_released: true, released_at: '2026-12-20', project: 'P', lot: 'A-101', client: 'Client' }],
  })
  assert.equal(totals.VENTES.count, 1)
  assert.equal(totals.ENCAISSEMENTS.ttc_cents, 11000000)
  assert.equal(totals.TVA.vat_cents, 1000000)
  assert.equal(totals.SEQUESTRES.count, 2)
  assert.equal(totals.SEQUESTRES.escrow_cents, 0)
  assert.ok(rows.every((r) => r.date >= '2026-12-01' && r.date <= '2026-12-31'))
  assert.match(ACCOUNTING_NOTICE, /ne remplace pas un expert-comptable/)
})

test('Lot 8 orphelins : jamais automatique, admin/motif/confirmation/références', () => {
  const base = { role: 'ADMIN', enabled: true, publicIds: ['immo/a.pdf'], referenced: ['immo/b.pdf'], reason: 'Rapport du 24/12 rapproché', confirmation: 'SUPPRIMER' }
  assert.equal(orphanCleanupDecision(base).allowed, true)
  assert.equal(orphanCleanupDecision({ ...base, role: 'DAF' }).allowed, false)
  assert.equal(orphanCleanupDecision({ ...base, enabled: false }).allowed, false)
  assert.equal(orphanCleanupDecision({ ...base, confirmation: 'oui' }).allowed, false)
  assert.equal(orphanCleanupDecision({ ...base, reason: '' }).allowed, false)
  assert.equal(orphanCleanupDecision({ ...base, publicIds: ['immo/b.pdf'] }).allowed, false)
  assert.equal(orphanCleanupDecision({ ...base, publicIds: ['autre/a.pdf'] }).allowed, false)
  assert.match(ORPHAN_NOTICE, /aucune suppression automatique/)
})
