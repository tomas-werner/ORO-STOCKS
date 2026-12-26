import test from 'node:test'
import assert from 'node:assert/strict'
import { stockFlow, recoveryReport, cashForecast } from '../lib/reporting'
const input = {
  day: '2026-12-26',
  projects: [{ id: 'p1', name: 'Programme A' }],
  units: [
    { id: 'u1', project_id: 'p1', status: 'AVAILABLE' },
    { id: 'u2', project_id: 'p1', status: 'SOLD' },
    { id: 'u3', project_id: 'p1', status: 'AVAILABLE', reserved: true },
  ],
  fundCalls: [{ amount: '1000.00', status: 'ISSUED', due_at: '2026-12-01' }],
  payments: [{ amount: '400.00' }],
  installments: [
    { amount: '1000.00', status: 'CALLED', due_at: '2026-12-01', remaining_cents: 60000, overdue: true },
    { amount: '500.00', status: 'PLANNED', due_at: '2027-02-15', remaining_cents: 50000 },
    { amount: '200.00', status: 'PLANNED', due_at: null, remaining_cents: 20000 },
  ],
}
test('reporting écoulement, recouvrement, trésorerie', () => {
  assert.deepEqual(stockFlow(input)[0], {
    project: 'Programme A', total: 3, available: 1, reserved: 1, compromis: 0, sold: 1, absorption_pct: 33.3,
  })
  const r = recoveryReport(input)
  assert.equal(r.called_cents, 100000)
  assert.equal(r.remaining_cents, 130000)
  assert.equal(r.overdue_cents, 60000)
  const f = cashForecast(input, 3)
  assert.equal(f.months[0].expected_cents, 60000)
  assert.equal(f.months[2].expected_cents, 50000)
  assert.equal(f.undated_cents, 20000)
})
