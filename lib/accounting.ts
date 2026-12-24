// Lot 8 — exports comptables par période. Journaux de préparation pour
// l'expert-comptable : ils ne remplacent ni sa validation, ni un logiciel
// comptable, ni un conseil fiscal. Paramètres réglés par la société.
export const ACCOUNTING_NOTICE =
  "Export de préparation comptable : il ne remplace pas un expert-comptable, " +
  'un logiciel de comptabilité ni un conseil fiscal. Vérifiez période, taux de TVA ' +
  'et séquestres avec votre expert-comptable ; la société est responsable de ses paramètres, ' +
  'sans validation métier externe.'
export const JOURNAL_KINDS = ['VENTES', 'ENCAISSEMENTS', 'TVA', 'SEQUESTRES'] as const
export type JournalKind = (typeof JOURNAL_KINDS)[number]
export type AccountingRow = {
  journal: JournalKind; date: string; reference: string; project: string; lot: string
  client: string; label: string; ht_cents: number; vat_cents: number; ttc_cents: number
  escrow_cents: number; status: string
}
const cents = (v: string | number) => Math.round(Number(v) * 100)
export function validPeriod(from: string, to: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return 'Dates de période invalides (AAAA-MM-JJ)'
  if (from > to) return 'Début de période après la fin'
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 366 * 3) return 'Période supérieure à 3 ans : réduisez-la'
  return null
}
const inPeriod = (date: string, from: string, to: string) => date.slice(0, 10) >= from && date.slice(0, 10) <= to

export function accountingJournals(input: {
  from: string; to: string; kinds: JournalKind[]
  deals: { id: string; created_at: string; agreed_price: string; status: string; project: string; lot: string; client: string }[]
  payments: { id: string; deal_id: string; paid_at: string; amount: string; vat_amount: string; vat_rate: string; method: string; reference: string; is_escrow: boolean; is_released: boolean; released_at: string | null; project: string; lot: string; client: string }[]
}): { rows: AccountingRow[]; totals: Record<JournalKind, { count: number; ttc_cents: number; vat_cents: number; escrow_cents: number }> } {
  const rows: AccountingRow[] = []
  const want = new Set(input.kinds)
  if (want.has('VENTES'))
    for (const d of input.deals)
      if (inPeriod(d.created_at, input.from, input.to))
        rows.push({ journal: 'VENTES', date: d.created_at.slice(0, 10), reference: d.id.slice(0, 8), project: d.project, lot: d.lot, client: d.client, label: 'Prix convenu du dossier', ht_cents: cents(d.agreed_price), vat_cents: 0, ttc_cents: cents(d.agreed_price), escrow_cents: 0, status: d.status })
  for (const p of input.payments) {
    const ttc = cents(p.amount), vat = cents(p.vat_amount)
    const base = { date: p.paid_at.slice(0, 10), reference: p.reference, project: p.project, lot: p.lot, client: p.client, ht_cents: ttc - vat, vat_cents: vat, ttc_cents: ttc, escrow_cents: p.is_escrow && !p.is_released ? ttc : 0, status: p.is_escrow ? (p.is_released ? 'Séquestre débloqué' : 'En séquestre') : 'Encaissé' }
    if (want.has('ENCAISSEMENTS') && inPeriod(p.paid_at, input.from, input.to))
      rows.push({ journal: 'ENCAISSEMENTS', label: `Encaissement ${p.method}`, ...base })
    if (want.has('TVA') && vat !== 0 && inPeriod(p.paid_at, input.from, input.to))
      rows.push({ journal: 'TVA', label: `TVA sur encaissement (${p.vat_rate} %)`, ...base })
    if (want.has('SEQUESTRES') && p.is_escrow && inPeriod(p.paid_at, input.from, input.to))
      rows.push({ journal: 'SEQUESTRES', label: 'Entrée en séquestre', ...base, escrow_cents: ttc })
    if (want.has('SEQUESTRES') && p.is_escrow && p.is_released && p.released_at && inPeriod(p.released_at, input.from, input.to))
      rows.push({ journal: 'SEQUESTRES', label: 'Déblocage de séquestre', ...base, date: p.released_at.slice(0, 10), escrow_cents: -ttc, status: 'Débloqué' })
  }
  rows.sort((a, b) => a.journal.localeCompare(b.journal) || a.date.localeCompare(b.date) || a.reference.localeCompare(b.reference))
  const totals = Object.fromEntries(JOURNAL_KINDS.map((k) => [k, { count: 0, ttc_cents: 0, vat_cents: 0, escrow_cents: 0 }])) as ReturnType<typeof accountingJournals>['totals']
  for (const r of rows) { const t = totals[r.journal]; t.count++; t.ttc_cents += r.ttc_cents; t.vat_cents += r.vat_cents; t.escrow_cents += r.escrow_cents }
  return { rows, totals }
}
export const accountingHeader = ['Journal','Date','Référence','Projet','Lot','Acquéreur','Libellé','HT (DH)','TVA (DH)','TTC (DH)','Séquestre (DH)','Statut']
export const accountingLine = (r: AccountingRow) => [r.journal, r.date, r.reference, r.project, r.lot, r.client, r.label, r.ht_cents/100, r.vat_cents/100, r.ttc_cents/100, r.escrow_cents/100, r.status]
