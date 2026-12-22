// Lot 4 encaissements — calculs purs, partagés serveur et interface.
// Un chèque/effet en portefeuille, remis ou impayé couvre une créance sans
// être un paiement : le % payé VEFA et la TVA ne bougent qu'à l'encaissement
// confirmé, qui crée le paiement. Délais d'alerte paramétrables par société.
import { asCents, dateFR, money } from './shared'

export const COLLECTION_NOTICE =
  'Un chèque en portefeuille ou remis en banque n’est pas encaissé : il couvre le reste à recouvrer sans compter dans le % payé ni dans la TVA. Seul l’encaissement confirmé crée le paiement. Un impayé reste dû et peut être remis à nouveau ou annulé avec motif.'

export const LIVE_CHEQUE_STATUSES = ['IN_PORTFOLIO', 'REMITTED', 'UNPAID'] as const
export const isLiveCheque = (status: string) =>
  (LIVE_CHEQUE_STATUSES as readonly string[]).includes(status)

export const chequeStatusLabel = (status: string) =>
  ({
    IN_PORTFOLIO: 'En portefeuille',
    REMITTED: 'Remis en banque',
    CLEARED: 'Encaissé',
    UNPAID: 'Impayé',
    CANCELLED: 'Annulé',
    DEPOSITED: 'Déposée',
    SETTLED: 'Réglée',
  })[status] || status

export type ChequeLike = {
  id?: string
  deal_id: string
  amount: string | number
  status: string
  due_at: string
  received_at?: string
  remitted_at?: string | null
  cheque_number?: string
  bank?: string
  instrument_kind?: string
}

// Imputation sur l'échéancier VEFA : paiements d'abord (FIFO), puis
// instruments vivants (par échéance croissante). Le reste net est ce qui
// reste à appeler/recouvrer sans double compte.
export function allocateCover<T extends { amount: string | number }>(
  installments: T[],
  paidCents: number,
  liveCheques: { amount: string | number; due_at: string }[],
) {
  let paidRest = Math.max(0, paidCents)
  const withPaid = installments.map((inst) => {
    const amount = asCents(inst.amount)
    const paid = Math.min(amount, paidRest)
    paidRest -= paid
    return { ...inst, paid_cents: paid, cheque_cents: 0, remaining_cents: amount - paid }
  })
  let chequeRest = liveCheques
    .slice()
    .sort((a, b) => a.due_at.localeCompare(b.due_at))
    .reduce((s, c) => s + asCents(c.amount), 0)
  for (const inst of withPaid) {
    const covered = Math.min(inst.remaining_cents, Math.max(0, chequeRest))
    inst.cheque_cents = covered
    inst.remaining_cents -= covered
    chequeRest -= covered
  }
  return withPaid
}

export type Recovery = {
  deal_id: string
  price_cents: number
  paid_cents: number
  portfolio_cents: number
  remitted_cents: number
  unpaid_cents: number
  covered_cents: number
  remaining_cents: number
  net_cents: number
  overdue_cents: number
}

// Reste à recouvrer d'un dossier, au centime : prix - paiements, ventilé
// entre instruments vivants et reste net non couvert. L'échu additionne les
// impayés, les instruments échus non remis et les appels échus non couverts
// (plafonné au reste, sans double compte entre appels et instruments).
export function recoveryFor(input: {
  deal_id: string
  price_cents: number
  paid_cents: number
  cheques: ChequeLike[]
  day: string
  overdueCallCents?: number
}): Recovery {
  const live = input.cheques.filter((c) => isLiveCheque(c.status))
  const sum = (list: ChequeLike[]) => list.reduce((s, c) => s + asCents(c.amount), 0)
  const portfolio = sum(live.filter((c) => c.status === 'IN_PORTFOLIO'))
  const remitted = sum(live.filter((c) => c.status === 'REMITTED'))
  const unpaid = sum(live.filter((c) => c.status === 'UNPAID'))
  const covered = portfolio + remitted + unpaid
  const remaining = Math.max(0, input.price_cents - input.paid_cents)
  const overdueCheques = sum(
    live.filter((c) => c.status === 'UNPAID' || (c.status === 'IN_PORTFOLIO' && c.due_at < input.day)),
  )
  const overdue = Math.min(
    remaining,
    Math.max(
      overdueCheques,
      Math.min(input.overdueCallCents || 0, remaining - covered + overdueCheques),
    ),
  )
  return {
    deal_id: input.deal_id,
    price_cents: input.price_cents,
    paid_cents: input.paid_cents,
    portfolio_cents: portfolio,
    remitted_cents: remitted,
    unpaid_cents: unpaid,
    covered_cents: covered,
    remaining_cents: remaining,
    net_cents: Math.max(0, remaining - covered),
    overdue_cents: Math.max(0, overdue),
  }
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86400000)

export type CollectionAlert = {
  kind: string
  severity: 'warning' | 'danger'
  deal_id?: string
  cheque_id?: string
  remittance_id?: string
  message: string
}

export function collectionAlerts(input: {
  day: string
  settings: {
    cheque_due_alert_days: number
    remittance_settlement_days: number
    recovery_alert_days: number
  }
  cheques: (ChequeLike & { lot_code: string; client: string })[]
  remittances: { id: string; reference: string; bank: string; deposited_at: string; status: string }[]
  recoveries: (Recovery & { lot_code: string; client: string; overdue_since_days: number | null })[]
}): CollectionAlert[] {
  const alerts: CollectionAlert[] = []
  const name = (c: { instrument_kind?: string; cheque_number?: string; bank?: string }) =>
    `${c.instrument_kind === 'EFFET' ? 'Effet' : 'Chèque'} ${c.cheque_number || ''} (${c.bank || ''})`.trim()
  for (const c of input.cheques) {
    const who = `Lot ${c.lot_code} (${c.client})`
    if (c.status === 'UNPAID')
      alerts.push({
        kind: 'CHEQUE_UNPAID',
        severity: 'danger',
        deal_id: c.deal_id,
        cheque_id: c.id,
        message: `${who} : ${name(c)} impayé de ${money(asCents(c.amount) / 100)} — à recouvrer, remettre à nouveau ou annuler avec motif.`,
      })
    else if (c.status === 'IN_PORTFOLIO') {
      const left = daysBetween(input.day, c.due_at)
      if (left < 0)
        alerts.push({
          kind: 'CHEQUE_OVERDUE_PORTFOLIO',
          severity: 'danger',
          deal_id: c.deal_id,
          cheque_id: c.id,
          message: `${who} : ${name(c)} échu le ${dateFR(c.due_at)} toujours en portefeuille (${money(asCents(c.amount) / 100)}) — à remettre en banque.`,
        })
      else if (left <= input.settings.cheque_due_alert_days)
        alerts.push({
          kind: 'CHEQUE_DUE_SOON',
          severity: 'warning',
          deal_id: c.deal_id,
          cheque_id: c.id,
          message: `${who} : ${name(c)} à échéance le ${dateFR(c.due_at)} (${money(asCents(c.amount) / 100)}) — préparer la remise en banque.`,
        })
    } else if (c.status === 'REMITTED' && c.remitted_at) {
      const age = daysBetween(c.remitted_at, input.day)
      if (age > input.settings.remittance_settlement_days)
        alerts.push({
          kind: 'REMITTANCE_STALE',
          severity: 'warning',
          deal_id: c.deal_id,
          cheque_id: c.id,
          message: `${who} : ${name(c)} remis le ${dateFR(c.remitted_at)} sans sort bancaire depuis ${age} j (${money(asCents(c.amount) / 100)}) — vérifier auprès de la banque.`,
        })
    }
  }
  for (const r of input.recoveries)
    if (
      r.net_cents > 0 &&
      r.overdue_since_days !== null &&
      r.overdue_since_days > input.settings.recovery_alert_days
    )
      alerts.push({
        kind: 'RECOVERY_OVERDUE',
        severity: 'danger',
        deal_id: r.deal_id,
        message: `Lot ${r.lot_code} (${r.client}) : reste net à recouvrer de ${money(r.net_cents / 100)}, échu depuis ${r.overdue_since_days} j — relance de recouvrement à prévoir.`,
      })
  return alerts.sort((a, b) =>
    a.severity === b.severity ? a.message.localeCompare(b.message) : a.severity === 'danger' ? -1 : 1,
  )
}

export function collectionTotals(cheques: ChequeLike[], day: string) {
  const live = cheques.filter((c) => isLiveCheque(c.status))
  const sum = (list: ChequeLike[]) => list.reduce((s, c) => s + asCents(c.amount), 0)
  const in30 = live.filter(
    (c) => c.status === 'IN_PORTFOLIO' && c.due_at >= day && daysBetween(day, c.due_at) <= 30,
  )
  return {
    portfolio_cents: sum(live.filter((c) => c.status === 'IN_PORTFOLIO')),
    portfolio_count: live.filter((c) => c.status === 'IN_PORTFOLIO').length,
    due_30d_cents: sum(in30),
    remitted_cents: sum(live.filter((c) => c.status === 'REMITTED')),
    remitted_count: live.filter((c) => c.status === 'REMITTED').length,
    unpaid_cents: sum(live.filter((c) => c.status === 'UNPAID')),
    unpaid_count: live.filter((c) => c.status === 'UNPAID').length,
  }
}
