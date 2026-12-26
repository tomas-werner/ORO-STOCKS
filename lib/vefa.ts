// Lot 3 VEFA — calculs purs, partagés serveur et interface.
// Aucune règle VEFA en dur : pourcentages, jalons et seuils viennent des
// profils paramétrables par société/programme. Les garde-fous produisent
// des alertes, jamais des blocages juridiques ; ils ne remplacent pas la
// validation d'un notaire.
import { asCents, dateFR, money } from './shared'

export const VEFA_NOTICE =
  'Paramètres VEFA propres à votre société ou à ce programme : pourcentages, jalons et seuils sont modifiables et ne constituent pas des règles légales. Les alertes signalent un point à vérifier ; elles ne bloquent pas la vente et ne remplacent pas la validation d’un notaire.'

export type VefaLine = { percent: string | number; [k: string]: unknown }

// Montants d'échéancier au centime : chaque ligne est arrondie, la dernière
// absorbe l'écart pour que la somme égale exactement le prix convenu.
export function scheduleAmounts(priceCents: number, lines: VefaLine[]): number[] {
  const totalPct = lines.reduce((s, l) => s + Math.round(Number(l.percent) * 100), 0)
  if (!lines.length || totalPct !== 10000)
    throw new Error('Les pourcentages actifs doivent totaliser 100 %')
  let allocated = 0
  return lines.map((line, i) => {
    if (i === lines.length - 1) return priceCents - allocated
    const cents = Math.round((priceCents * Number(line.percent)) / 100)
    allocated += cents
    return cents
  })
}

// Imputation des paiements enregistrés sur les échéances, dans l'ordre de
// l'échéancier (FIFO). Le lot 4 affinera avec les encaissements réels.
export function allocatePaid<T extends { amount: string | number }>(
  installments: T[],
  paidCents: number,
) {
  let rest = Math.max(0, paidCents)
  return installments.map((inst) => {
    const amount = asCents(inst.amount)
    const paid = Math.min(amount, rest)
    rest -= paid
    return { ...inst, paid_cents: paid, remaining_cents: amount - paid }
  })
}

export const paidPercent = (paidCents: number, priceCents: number) =>
  priceCents > 0 ? Math.round((paidCents / priceCents) * 10000) / 100 : 0

export const slugKey = (label: string) =>
  label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86400000)

export type VefaAlert = {
  kind: string
  severity: 'warning' | 'danger'
  project_id?: string
  deal_id?: string
  message: string
}

type AlertInput = {
  day: string
  projects: { id: string; name: string; archived_at?: string | null }[]
  compliance: {
    project_id: string
    permit_number: string | null
    permit_expires_at: string | null
    guarantee_kind: string | null
    guarantee_reference: string | null
    guarantee_expires_at: string | null
  }[]
  // Seuils résolus par programme (profil programme, sinon profil société).
  rules: Record<
    string,
    {
      prenotation_threshold_pct: number
      guarantee_alert_days: number
      permit_alert_days: number
      hasProfile: boolean
    }
  >
  deals: {
    id: string
    project_id: string
    lot_code: string
    client: string
    status: string
    agreed_price: string
    paid_cents: number
  }[]
  installments: {
    deal_id: string
    milestone_key: string
    label: string
    status: string
    due_at: string | null
    remaining_cents: number
  }[]
  milestones: { project_id: string; milestone_key: string; label: string; status: string }[]
  prenotations: { deal_id: string; status: string; threshold_pct: string }[]
}

// Alertes VEFA : permis, garantie, prénotation, appels en retard, jalons
// atteints non appelés, échéancier absent ou incohérent. Jamais bloquantes.
export function vefaAlerts(input: AlertInput): VefaAlert[] {
  const alerts: VefaAlert[] = []
  const compliance = new Map(input.compliance.map((c) => [c.project_id, c]))
  const activeDeals = input.deals.filter((d) => ['DRAFT', 'ACTIVE'].includes(d.status))
  for (const project of input.projects) {
    if (project.archived_at) continue
    const rules = input.rules[project.id] ?? {
      prenotation_threshold_pct: 50,
      guarantee_alert_days: 30,
      permit_alert_days: 30,
      hasProfile: false,
    }
    const c = compliance.get(project.id)
    const dealsHere = activeDeals.filter((d) => d.project_id === project.id)
    if (!c?.permit_number)
      alerts.push({
        kind: 'PERMIT_MISSING',
        severity: 'warning',
        project_id: project.id,
        message: `${project.name} : permis de construire non renseigné — à vérifier avant commercialisation.`,
      })
    else if (c.permit_expires_at) {
      const left = daysBetween(input.day, c.permit_expires_at)
      if (left < 0)
        alerts.push({
          kind: 'PERMIT_EXPIRED',
          severity: 'danger',
          project_id: project.id,
          message: `${project.name} : permis de construire ${c.permit_number} expiré le ${dateFR(c.permit_expires_at)}.`,
        })
      else if (left <= rules.permit_alert_days)
        alerts.push({
          kind: 'PERMIT_EXPIRING',
          severity: 'warning',
          project_id: project.id,
          message: `${project.name} : permis de construire ${c.permit_number} expire le ${dateFR(c.permit_expires_at)} (dans ${left} j).`,
        })
    }
    if (!c?.guarantee_kind && !c?.guarantee_reference)
      alerts.push({
        kind: 'GUARANTEE_MISSING',
        severity: 'warning',
        project_id: project.id,
        message: `${project.name} : garantie d’achèvement non renseignée — à vérifier avec la banque et le notaire.`,
      })
    else if (c.guarantee_expires_at) {
      const left = daysBetween(input.day, c.guarantee_expires_at)
      if (left < 0)
        alerts.push({
          kind: 'GUARANTEE_EXPIRED',
          severity: 'danger',
          project_id: project.id,
          message: `${project.name} : garantie d’achèvement expirée le ${dateFR(c.guarantee_expires_at)}.`,
        })
      else if (left <= rules.guarantee_alert_days)
        alerts.push({
          kind: 'GUARANTEE_EXPIRING',
          severity: 'warning',
          project_id: project.id,
          message: `${project.name} : garantie d’achèvement expire le ${dateFR(c.guarantee_expires_at)} (dans ${left} j).`,
        })
    }
    if (!rules.hasProfile && dealsHere.length)
      alerts.push({
        kind: 'PROFILE_MISSING',
        severity: 'warning',
        project_id: project.id,
        message: `${project.name} : aucun profil VEFA actif (programme ou société) — échéanciers non générables.`,
      })
  }
  const prenotation = new Map(input.prenotations.map((p) => [p.deal_id, p]))
  const byDeal = new Map<string, AlertInput['installments']>()
  for (const inst of input.installments) {
    const list = byDeal.get(inst.deal_id) || []
    list.push(inst)
    byDeal.set(inst.deal_id, list)
  }
  const reached = new Set(
    input.milestones
      .filter((m) => m.status === 'REACHED')
      .map((m) => m.project_id + ':' + m.milestone_key),
  )
  for (const deal of activeDeals) {
    const rules = input.rules[deal.project_id]
    const pct = paidPercent(deal.paid_cents, asCents(deal.agreed_price))
    const pre = prenotation.get(deal.id)
    const threshold = pre ? Number(pre.threshold_pct) : (rules?.prenotation_threshold_pct ?? 50)
    if (pct >= threshold && !['REGISTERED', 'NOT_APPLICABLE'].includes(pre?.status || ''))
      alerts.push({
        kind: 'PRENOTATION_DUE',
        severity: 'warning',
        project_id: deal.project_id,
        deal_id: deal.id,
        message: `Lot ${deal.lot_code} (${deal.client}) : ${pct.toLocaleString('fr-FR')} % payé, seuil de prénotation (${threshold.toLocaleString('fr-FR')} %) atteint — prénotation ${pre?.status === 'REQUESTED' ? 'demandée, inscription à suivre' : 'à demander au notaire'}.`,
      })
    const lines = (byDeal.get(deal.id) || []).filter((i) => i.status !== 'CANCELLED')
    if (!lines.length) {
      if (rules?.hasProfile)
        alerts.push({
          kind: 'SCHEDULE_MISSING',
          severity: 'warning',
          project_id: deal.project_id,
          deal_id: deal.id,
          message: `Lot ${deal.lot_code} (${deal.client}) : échéancier VEFA non généré.`,
        })
      continue
    }
    // Somme des échéances reconstituée : reste à appeler + paiements imputés.
    const scheduled = lines.reduce(
      (s, i) => s + i.remaining_cents,
      Math.min(deal.paid_cents, asCents(deal.agreed_price)),
    )
    if (scheduled !== asCents(deal.agreed_price))
      alerts.push({
        kind: 'SCHEDULE_MISMATCH',
        severity: 'warning',
        project_id: deal.project_id,
        deal_id: deal.id,
        message: `Lot ${deal.lot_code} (${deal.client}) : l’échéancier ne totalise plus le prix convenu (correction de prix ?) — régénérer avant tout nouvel appel.`,
      })
    for (const inst of lines) {
      if (inst.status === 'CALLED' && inst.due_at && inst.due_at < input.day && inst.remaining_cents > 0)
        alerts.push({
          kind: 'CALL_OVERDUE',
          severity: 'danger',
          project_id: deal.project_id,
          deal_id: deal.id,
          message: `Lot ${deal.lot_code} (${deal.client}) : appel de fonds « ${inst.label} » échu le ${dateFR(inst.due_at)}, reste ${money(inst.remaining_cents / 100)}.`,
        })
      if (
        inst.status === 'PLANNED' &&
        inst.remaining_cents > 0 &&
        reached.has(deal.project_id + ':' + inst.milestone_key)
      )
        alerts.push({
          kind: 'MILESTONE_UNCALLED',
          severity: 'warning',
          project_id: deal.project_id,
          deal_id: deal.id,
          message: `Lot ${deal.lot_code} (${deal.client}) : jalon « ${inst.label} » atteint, appel de fonds non émis (${money(inst.remaining_cents / 100)}).`,
        })
    }
  }
  return alerts.sort((a, b) =>
    a.severity === b.severity ? a.message.localeCompare(b.message) : a.severity === 'danger' ? -1 : 1,
  )
}

// ---------------------------------------------------------------------------
// Lot A P1 (1.10.0) — statuts fins dérivés, cadence de relances, empreinte.
// Dérivés des données existantes (statut stocké, échéance, couverture FIFO
// paiements + chèques vivants), jamais stockés : aucune divergence possible
// avec la source. Aucun seuil en dur : la cadence vient de business_settings.
// ---------------------------------------------------------------------------

export type DerivedStatus =
  'A_VENIR' | 'EXIGIBLE' | 'PARTIELLEMENT_REGLEE' | 'REGLEE' | 'EN_RETARD' | 'ANNULEE'

export const derivedStatusLabels: Record<DerivedStatus, string> = {
  A_VENIR: 'À venir',
  EXIGIBLE: 'Exigible',
  PARTIELLEMENT_REGLEE: 'Partiellement réglée',
  REGLEE: 'Réglée',
  EN_RETARD: 'En retard',
  ANNULEE: 'Annulée',
}

export type DerivedState = {
  status: DerivedStatus
  label: string
  // Couverture partielle (paiements + chèques vivants) strictement entre 0
  // et le montant : conservée même quand EN_RETARD prime pour l'action.
  partial: boolean
  overdue_days: number
  remaining_cents: number
}

type CoverInput = {
  // Statut stocké : PLANNED/CALLED/CANCELLED (échéance) ou
  // ISSUED/CANCELLED (appel).
  status: string
  due_at: string | null
  amount_cents: number
  // Reste non couvert après imputation FIFO ; à défaut, déduit de
  // paid_cents + cheque_cents.
  remaining_cents?: number
  paid_cents?: number
  cheque_cents?: number
}

function derive(input: CoverInput, day: string, called: boolean): DerivedState {
  const covered =
    input.remaining_cents !== undefined
      ? input.amount_cents - input.remaining_cents
      : (input.paid_cents ?? 0) + (input.cheque_cents ?? 0)
  const remaining = Math.max(0, input.amount_cents - Math.max(0, covered))
  const partial = covered > 0 && remaining > 0
  const overdue =
    called && input.due_at !== null && input.due_at < day && remaining > 0
      ? daysBetween(input.due_at, day)
      : 0
  const status: DerivedStatus =
    input.status === 'CANCELLED'
      ? 'ANNULEE'
      : remaining === 0
        ? 'REGLEE'
        : overdue > 0
          ? 'EN_RETARD'
          : partial
            ? 'PARTIELLEMENT_REGLEE'
            : called
              ? 'EXIGIBLE'
              : 'A_VENIR'
  return {
    status,
    label: derivedStatusLabels[status],
    partial,
    overdue_days: overdue,
    remaining_cents: remaining,
  }
}

// Échéance : PLANNED non couverte = à venir, CALLED non échue = exigible,
// couverte en partie = partiellement réglée, couverte = réglée même sans
// appel, CALLED échue avec reste = en retard.
export const installmentDerivedStatus = (input: CoverInput, day: string): DerivedState =>
  derive(input, day, input.status === 'CALLED')

// Appel de fonds : ISSUED non échu = exigible. La couverture est celle de
// l'échéance appelée après imputation FIFO (remaining_cents), pas un
// paiement rattaché directement à l'appel, qui n'existe pas dans le modèle.
export const fundCallDerivedStatus = (input: CoverInput, day: string): DerivedState =>
  derive(input, day, input.status === 'ISSUED')

// Cadence de relances : décalages en jours après l'échéance, ex. [0,7,15,30].
// Entrée société (business_settings.reminder_cadence_days) validée ici :
// entiers 0..365, triés, dédoublonnés, 8 niveaux maximum.
export function parseReminderCadence(value: string | number[] | null | undefined): number[] {
  const raw =
    value === null || value === undefined || value === ''
      ? []
      : Array.isArray(value)
        ? value
        : value.split(',').map((part) => Number(part.trim()))
  if (!raw.length || raw.length > 8 || raw.some((n) => !Number.isInteger(n) || n < 0 || n > 365))
    throw new Error('Cadence de relances invalide : 1 à 8 décalages entiers entre 0 et 365 jours')
  return [...new Set(raw)].sort((a, b) => a - b)
}

export type ReminderState = {
  // Niveau atteint (0 = aucune relance due), date de la prochaine relance.
  level: number
  due: boolean
  next_at: string | null
  overdue_days: number
}

const plusDaysISO = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10)

// Où en est la relance d'une échéance/appel à la date du jour, selon la
// cadence société. Purement dérivé : aucun envoi, aucun journal ici.
export function reminderState(due_at: string, cadence: string | number[], day: string): ReminderState {
  const offsets = parseReminderCadence(cadence)
  const elapsed = daysBetween(due_at, day)
  const level = offsets.filter((offset) => elapsed >= offset).length
  return {
    level,
    due: level > 0,
    next_at: level < offsets.length ? plusDaysISO(due_at, offsets[level]) : null,
    overdue_days: Math.max(0, elapsed),
  }
}

// Sérialisation stable (clés triées récursivement) pour l'empreinte
// d'idempotence : même contenu = même chaîne, quel que soit l'ordre des clés.
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + stableStringify(v)).join(',') + '}'
}
