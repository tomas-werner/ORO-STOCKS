// Lot 5 suivi TF — calculs purs, partagés serveur et interface.
// TF mère du programme, quote-part exacte en fraction, éclatement, TF
// individuel, mainlevées : le suivi est journalisé lot par lot. Les délais
// d'alerte sont paramétrables par société, jamais des délais légaux en dur.

export const TITLE_NOTICE =
  'Suivi foncier interne : TF mère du programme, quote-part du lot, éclatement et TF individuel, mainlevées. Les références ANCFCC saisies ici ne remplacent ni le titre ni la vérification auprès de la conservation foncière et du notaire.'

export const TITLE_STATUSES = [
  'MOTHER_ONLY',
  'SPLIT_REQUESTED',
  'SPLIT_REGISTERED',
  'TRANSFERRED',
] as const

export const titleStatusLabel = (status: string) =>
  ({
    MOTHER_ONLY: 'TF mère seul',
    SPLIT_REQUESTED: 'Éclatement demandé',
    SPLIT_REGISTERED: 'TF individuel créé',
    TRANSFERRED: 'Transféré à l’acquéreur',
  })[status] || status

export const TITLE_EVENT_KINDS = [
  'SPLIT_REQUESTED',
  'SPLIT_REGISTERED',
  'TF_ISSUED',
  'TRANSFER_REGISTERED',
  'MORTGAGE_REGISTERED',
  'RELEASE_REQUESTED',
  'RELEASE_RECEIVED',
  'PRENOTATION_REGISTERED',
  'CORRECTION',
  'NOTE',
] as const

export const titleEventLabel = (kind: string) =>
  ({
    SPLIT_REQUESTED: 'Éclatement demandé',
    SPLIT_REGISTERED: 'Éclatement enregistré',
    TF_ISSUED: 'TF individuel délivré',
    TRANSFER_REGISTERED: 'Transfert enregistré',
    MORTGAGE_REGISTERED: 'Hypothèque inscrite',
    RELEASE_REQUESTED: 'Mainlevée demandée',
    RELEASE_RECEIVED: 'Mainlevée reçue',
    PRENOTATION_REGISTERED: 'Prénotation inscrite',
    CORRECTION: 'Correction tracée',
    NOTE: 'Note foncière',
  })[kind] || kind

export type QuotePart = { numerator: number; denominator: number }

// Quote-part exacte : fraction réduite et pourcentage à 4 décimales,
// calculés en entiers (BigInt) pour ne jamais dériver au centime près.
export function quotePartText(part: QuotePart | null | undefined) {
  if (!part || !part.denominator) return null
  const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b))
  const num = BigInt(part.numerator),
    den = BigInt(part.denominator),
    g = gcd(num, den)
  const scaled = (num * 1000000n) / den // pourcentage × 10 000, tronqué
  const pct = Number(scaled) / 10000
  return {
    fraction: `${num / g}/${den / g}`,
    percent: pct,
    text: `${num / g}/${den / g} · ${pct.toLocaleString('fr-FR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 4,
    })} %`,
  }
}

// Somme exacte des quote-parts d'un programme : fraction réduite, comparée
// à 1 sans flottant. Au-delà de 100 %, la saisie est refusée côté serveur.
export function quotePartSum(parts: (QuotePart | null | undefined)[]) {
  let num = 0n,
    den = 1n
  for (const part of parts) {
    if (!part || !part.denominator) continue
    num = num * BigInt(part.denominator) + BigInt(part.numerator) * den
    den = den * BigInt(part.denominator)
    const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b))
    const g = gcd(num < 0n ? -num : num, den)
    if (g > 1n) {
      num /= g
      den /= g
    }
  }
  return {
    numerator: num,
    denominator: den,
    percent: den === 0n ? 0 : Number((num * 1000000n) / den) / 10000,
    over: num > den,
    complete: num === den,
  }
}

export type TitleLike = {
  unit_id: string
  status: string
  tf_individuel: string | null
  quote_part_numerator: number | null
  quote_part_denominator: number | null
  split_requested_at: string | null
}

export type TitleAlert = {
  kind: string
  severity: 'warning' | 'danger'
  unit_id?: string
  project_id?: string
  message: string
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86400000)

// Alertes foncières : lot vendu/clôturé sans TF individuel, éclatement en
// attente au-delà du délai paramétré, quote-parts du programme au-delà de
// 100 % ou incomplètes quand tous les lots sont renseignés, mainlevée
// demandée sans réception au-delà du délai paramétré.
export function titleAlerts(input: {
  day: string
  alertDays: number
  projects: { id: string; name: string; tf_mere: string }[]
  units: { id: string; project_id: string; lot_code: string; status: string }[]
  titles: TitleLike[]
  encumbrances: { unit_id: string; bank: string; requested_at: string | null; released_at: string | null }[]
}): TitleAlert[] {
  const alerts: TitleAlert[] = []
  const titleByUnit = new Map(input.titles.map((t) => [t.unit_id, t]))
  const unitById = new Map(input.units.map((u) => [u.id, u]))
  const projectById = new Map(input.projects.map((p) => [p.id, p]))
  for (const unit of input.units) {
    const title = titleByUnit.get(unit.id)
    const where = `Lot ${unit.lot_code} (${projectById.get(unit.project_id)?.name || ''})`
    if (['SOLD', 'CLOSED'].includes(unit.status) && !title?.tf_individuel)
      alerts.push({
        kind: 'TITLE_MISSING_SOLD',
        severity: 'danger',
        unit_id: unit.id,
        project_id: unit.project_id,
        message: `${where} : lot ${unit.status === 'CLOSED' ? 'clôturé' : 'vendu'} sans TF individuel — éclatement à finaliser avant transfert.`,
      })
    if (
      title?.status === 'SPLIT_REQUESTED' &&
      title.split_requested_at &&
      daysBetween(title.split_requested_at, input.day) > input.alertDays
    )
      alerts.push({
        kind: 'TITLE_SPLIT_STALE',
        severity: 'warning',
        unit_id: unit.id,
        project_id: unit.project_id,
        message: `${where} : éclatement demandé depuis ${daysBetween(title.split_requested_at, input.day)} j sans TF individuel (seuil paramétré ${input.alertDays} j).`,
      })
  }
  for (const enc of input.encumbrances) {
    if (enc.requested_at && !enc.released_at && daysBetween(enc.requested_at, input.day) > input.alertDays) {
      const unit = unitById.get(enc.unit_id)
      alerts.push({
        kind: 'RELEASE_STALE',
        severity: 'warning',
        unit_id: enc.unit_id,
        project_id: unit?.project_id,
        message: `Lot ${unit?.lot_code || ''} : mainlevée demandée à ${enc.bank} depuis ${daysBetween(enc.requested_at, input.day)} j sans réception (seuil paramétré ${input.alertDays} j).`,
      })
    }
  }
  for (const project of input.projects) {
    const units = input.units.filter((u) => u.project_id === project.id)
    const parts = units.map((u) => {
      const t = titleByUnit.get(u.id)
      return t?.quote_part_numerator && t?.quote_part_denominator
        ? { numerator: t.quote_part_numerator, denominator: t.quote_part_denominator }
        : null
    })
    const sum = quotePartSum(parts)
    if (sum.over)
      alerts.push({
        kind: 'QUOTE_PART_OVER',
        severity: 'danger',
        project_id: project.id,
        message: `${project.name} (TF mère ${project.tf_mere}) : quote-parts totalisant ${sum.percent.toLocaleString('fr-FR')} % — au-delà de 100 %, à corriger.`,
      })
    else if (units.length && parts.every(Boolean) && !sum.complete)
      alerts.push({
        kind: 'QUOTE_PART_INCOMPLETE',
        severity: 'warning',
        project_id: project.id,
        message: `${project.name} (TF mère ${project.tf_mere}) : quote-parts renseignées sur tous les lots mais totalisant ${sum.percent.toLocaleString('fr-FR')} % — vérifier les parties communes ou une quote-part manquante.`,
      })
  }
  return alerts.sort((a, b) =>
    a.severity === b.severity ? a.message.localeCompare(b.message) : a.severity === 'danger' ? -1 : 1,
  )
}
