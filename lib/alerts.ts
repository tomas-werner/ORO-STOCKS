// Lot 8 — centre d'alertes interne unifié. Fonctions pures : aucune
// notification n'est envoyée à l'extérieur, tout reste dans l'application
// (lecture, action directe, journal d'acquittement).
export const ALERT_CENTER_NOTICE =
  "Centre d'alertes interne : aucun envoi externe (ni e-mail, ni SMS, ni messagerie). " +
  'Les seuils sont réglés par la société sous sa responsabilité, sans validation métier externe ; ' +
  'ils ne remplacent pas un notaire, un expert-comptable ni un conseil juridique.'

export type AlertCategory =
  | 'FUND_CALL'
  | 'CHEQUE'
  | 'OPTION'
  | 'NOTARY'
  | 'TITLE'
  | 'VEFA'
  | 'RECOVERY'
  | 'ANOMALY'
export type InternalAlert = {
  id: string
  category: AlertCategory
  kind: string
  severity: 'danger' | 'warning'
  message: string
  due_at: string | null
  deal_id: string | null
  unit_id: string | null
  action: { kind: 'deal' | 'unit' | 'settings'; target: string; label: string }
}
type Loose = { kind: string; severity?: string; message: string; deal_id?: string | null; unit_id?: string | null }
const sev = (s?: string): 'danger' | 'warning' => (s === 'danger' ? 'danger' : 'warning')
const dayMs = 86400000
export const daysUntil = (day: string, date: string) =>
  Math.round((Date.parse(date.slice(0, 10)) - Date.parse(day)) / dayMs)

export function internalAlerts(input: {
  day: string
  horizonDays: number
  optionAlertDays: number
  vefaAlerts: Loose[]
  collectionAlerts: Loose[]
  titleAlerts: Loose[]
  fundCalls: { id: string; deal_id: string; reference: string; amount: string; due_at: string; status: string }[]
  options: { id: string; unit_id: string; client_name: string; expires_at: string; status: string }[]
  notifications: { id: string; subject: string; status: string; deal_id: string | null; due_at: string | null }[]
  dealLabel?: (dealId: string) => string
  unitLabel?: (unitId: string) => string
}): InternalAlert[] {
  const out: InternalAlert[] = []
  const push = (a: InternalAlert) => out.push(a)
  for (const a of input.vefaAlerts)
    if (a.kind !== 'CALL_OVERDUE')
      push({ id: 'vefa:' + a.kind + ':' + (a.deal_id || a.message), category: 'VEFA', kind: a.kind, severity: sev(a.severity), message: a.message, due_at: null, deal_id: a.deal_id || null, unit_id: a.unit_id || null, action: a.deal_id ? { kind: 'deal', target: a.deal_id, label: 'Ouvrir le dossier' } : { kind: 'settings', target: 'vefa', label: 'VEFA & jalons' } })
  for (const a of input.collectionAlerts)
    push({ id: 'col:' + a.kind + ':' + (a.deal_id || a.message), category: a.kind.startsWith('CHEQUE') ? 'CHEQUE' : 'RECOVERY', kind: a.kind, severity: sev(a.severity), message: a.message, due_at: null, deal_id: a.deal_id || null, unit_id: a.unit_id || null, action: a.deal_id ? { kind: 'deal', target: a.deal_id, label: 'Ouvrir le dossier' } : { kind: 'settings', target: 'cheques', label: 'Chèques & recouvrement' } })
  for (const a of input.titleAlerts)
    push({ id: 'tf:' + a.kind + ':' + (a.unit_id || a.message), category: 'TITLE', kind: a.kind, severity: sev(a.severity), message: a.message, due_at: null, deal_id: a.deal_id || null, unit_id: a.unit_id || null, action: a.unit_id ? { kind: 'unit', target: a.unit_id, label: 'Ouvrir le lot' } : { kind: 'settings', target: 'titles', label: 'Suivi TF' } })
  // Échéances d'appels de fonds : échus ou dans l'horizon paramétré.
  for (const c of input.fundCalls) {
    if (c.status !== 'ISSUED') continue
    const d = daysUntil(input.day, c.due_at)
    if (d > input.horizonDays) continue
    push({
      id: 'call:' + c.id, category: 'FUND_CALL', kind: d < 0 ? 'FUND_CALL_OVERDUE' : 'FUND_CALL_DUE',
      severity: d < 0 ? 'danger' : 'warning',
      message: `Appel de fonds ${c.reference} ${input.dealLabel?.(c.deal_id) || ''} : ${c.amount} DH ${d < 0 ? `échu depuis ${-d} j` : d === 0 ? "échéance aujourd'hui" : `échéance dans ${d} j`} (${c.due_at.slice(0, 10)}).`,
      due_at: c.due_at.slice(0, 10), deal_id: c.deal_id, unit_id: null,
      action: { kind: 'deal', target: c.deal_id, label: 'Ouvrir le dossier' },
    })
  }
  for (const o of input.options) {
    if (o.status !== 'ACTIVE') continue
    const d = daysUntil(input.day, o.expires_at)
    if (d > input.optionAlertDays) continue
    push({
      id: 'option:' + o.id, category: 'OPTION', kind: 'OPTION_EXPIRING',
      severity: d <= 1 ? 'danger' : 'warning',
      message: `Option ${input.unitLabel?.(o.unit_id) || ''} (${o.client_name}) ${d < 0 ? 'expirée' : d === 0 ? "expire aujourd'hui" : `expire dans ${d} j`} (${o.expires_at.slice(0, 10)}).`,
      due_at: o.expires_at.slice(0, 10), deal_id: null, unit_id: o.unit_id,
      action: { kind: 'unit', target: o.unit_id, label: 'Ouvrir le lot' },
    })
  }
  for (const n of input.notifications) {
    if (n.status !== 'PREPARED') continue
    push({
      id: 'notary:' + n.id, category: 'NOTARY', kind: 'NOTARY_REMINDER_PREPARED', severity: 'warning',
      message: `Relance notaire préparée, non envoyée : ${n.subject}`,
      due_at: n.due_at, deal_id: n.deal_id, unit_id: null,
      action: n.deal_id ? { kind: 'deal', target: n.deal_id, label: 'Ouvrir le dossier' } : { kind: 'settings', target: 'notifications', label: 'Relances préparées' },
    })
  }
  const seen = new Set<string>()
  return out
    .filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)))
    .sort((a, b) =>
      a.severity === b.severity
        ? (a.due_at || '9999').localeCompare(b.due_at || '9999') || a.message.localeCompare(b.message)
        : a.severity === 'danger' ? -1 : 1,
    )
}
export const alertCategoryLabel: Record<AlertCategory, string> = {
  FUND_CALL: 'Appels de fonds', CHEQUE: 'Chèques impayés / échéances', OPTION: 'Options expirantes',
  NOTARY: 'Relances notaire', TITLE: 'TF en retard', VEFA: 'VEFA', RECOVERY: 'Recouvrement',
  ANOMALY: 'Anomalies stock',
}
