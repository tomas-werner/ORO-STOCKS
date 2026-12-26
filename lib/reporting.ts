// P2 reporting — fonctions pures, aucun chiffre inventé.
// Hypothèses affichées à l'écran : trésorerie prévisionnelle = échéances
// restantes regroupées par mois d'échéance, sans probabilité de paiement,
// sans actualisation ; les échéances sans date sont en « nd » explicite.
export type ReportingInput = {
  day: string
  projects: { id: string; name: string }[]
  units: { id: string; project_id: string; status: string; reserved?: boolean }[]
  fundCalls: { amount: string; status: string; due_at: string }[]
  payments: { amount: string }[]
  installments: {
    amount: string
    status: string
    due_at: string | null
    remaining_cents?: number
    overdue?: boolean
  }[]
}
const cents = (v: string) => Math.round(Number(v) * 100) || 0
export function stockFlow(input: ReportingInput) {
  return input.projects.map((p) => {
    const units = input.units.filter((u) => u.project_id === p.id)
    const count = (s: string) =>
      units.filter((u) => (u.reserved ? 'reserved' : u.status) === s).length
    const sold = count('SOLD') + count('CLOSED')
    return {
      project: p.name,
      total: units.length,
      available: count('AVAILABLE'),
      reserved: count('reserved'),
      compromis: count('COMPROMIS'),
      sold,
      absorption_pct: units.length ? Math.round((sold / units.length) * 1000) / 10 : null,
    }
  })
}
export function recoveryReport(input: ReportingInput) {
  const called = input.fundCalls
    .filter((c) => c.status === 'ISSUED')
    .reduce((s, c) => s + cents(c.amount), 0)
  const collected = input.payments.reduce((s, p) => s + cents(p.amount), 0)
  const remaining = input.installments
    .filter((i) => i.status !== 'CANCELLED')
    .reduce((s, i) => s + (i.remaining_cents ?? cents(i.amount)), 0)
  const overdue = input.installments
    .filter((i) => i.overdue)
    .reduce((s, i) => s + (i.remaining_cents ?? cents(i.amount)), 0)
  return {
    called_cents: called,
    collected_cents: collected,
    remaining_cents: remaining,
    overdue_cents: overdue,
    collection_pct: called ? Math.round((collected / called) * 1000) / 10 : null,
  }
}
export function cashForecast(input: ReportingInput, months = 12) {
  const start = input.day.slice(0, 7)
  const buckets = new Map<string, number>()
  let undated_cents = 0
  for (const i of input.installments) {
    if (i.status === 'CANCELLED') continue
    const rest = i.remaining_cents ?? cents(i.amount)
    if (rest <= 0) continue
    if (!i.due_at) {
      undated_cents += rest
      continue
    }
    const month = i.due_at.slice(0, 7)
    if (month < start) buckets.set(start, (buckets.get(start) || 0) + rest)
    else buckets.set(month, (buckets.get(month) || 0) + rest)
  }
  const out: { month: string; expected_cents: number }[] = []
  const [y, m] = start.split('-').map(Number)
  for (let k = 0; k < months; k++) {
    const d = new Date(Date.UTC(y, m - 1 + k, 1))
    const month = d.toISOString().slice(0, 7)
    out.push({ month, expected_cents: buckets.get(month) || 0 })
  }
  return {
    months: out,
    undated_cents,
    assumptions:
      'Échéances restantes par mois d’échéance, retard regroupé sur le mois courant, sans probabilité de paiement ni actualisation. Sans date = nd.',
  }
}
