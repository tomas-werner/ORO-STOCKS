// Lot C P3 1.14.0 — extension commerciale, fonctions pures partagées
// serveur et interface. Quatre drapeaux société fermés par défaut ; chaque
// société active ce qu'elle veut, sous sa responsabilité, sans validation
// métier externe. Aucune règle VEFA, fiscale ou juridique en dur : taux de
// commission, délais d'allocation, campagnes et publications sont des
// paramètres société. Ces outils ne remplacent pas un notaire, un
// expert-comptable ni un conseil juridique.
export const COMMERCIAL_NOTICE =
  'Extension commerciale paramétrable par société (allocations agences, file EOI, vitrine, brouillons WhatsApp), fermée par défaut et activée sous votre responsabilité, sans validation métier externe. ' +
  'Elle ne remplace pas un notaire, un expert-comptable ni un conseil juridique.'

export type CommercialFlags = {
  agency_allocations: boolean
  launch_eoi: boolean
  public_showcase: boolean
  whatsapp_drafts: boolean
  public_showcase_slug: string | null
}
export const DEFAULT_COMMERCIAL_FLAGS: CommercialFlags = {
  agency_allocations: false,
  launch_eoi: false,
  public_showcase: false,
  whatsapp_drafts: false,
  public_showcase_slug: null,
}
export const commercialFlagLabel: Record<keyof Omit<CommercialFlags, 'public_showcase_slug'>, string> = {
  agency_allocations: 'Allocations agences & commissions',
  launch_eoi: 'File de lancement EOI',
  public_showcase: 'Vitrine publique des lots',
  whatsapp_drafts: 'Brouillons WhatsApp consentis',
}
export const SHOWCASE_SLUG_RE = /^[a-z0-9][a-z0-9-]{2,63}$/
export const validShowcaseSlug = (slug: string) => SHOWCASE_SLUG_RE.test(slug)

// ---------------------------------------------------------------------------
// Allocations agences non bloquantes + commission sur encaissé débloqué.
// ---------------------------------------------------------------------------
export const ALLOCATION_NOTICE =
  'Allocation non bloquante : informer une agence qu’un lot lui est présenté ne réserve rien, ne change pas le statut du lot et n’empêche ni option ni dossier, y compris via une autre agence. ' +
  'La commission n’est acquise que sur l’encaissé débloqué (paiements débloqués) : un chèque en portefeuille ou un séquestre non débloqué ne crée aucune commission. ' +
  'Taux et base sont figés à l’attribution, unique par dossier ; les règlements sont append-only et plafonnés à l’acquis.'

export type AgencyStatus = 'ACTIVE' | 'ARCHIVED'
export type AllocationStatus = 'ACTIVE' | 'CANCELLED'
export const agencyStatusLabel: Record<AgencyStatus, string> = {
  ACTIVE: 'Active',
  ARCHIVED: 'Archivée',
}
export const allocationStatusLabel: Record<AllocationStatus, string> = {
  ACTIVE: 'Active',
  CANCELLED: 'Annulée',
}
// Expiration dérivée, jamais un statut stocké : passé expires_at, l'allocation
// ne vaut plus présentation, sans écriture ni effet sur le lot.
export function allocationDerivedStatus(
  allocation: { status: AllocationStatus | string; expires_at: string },
  day: string,
) {
  const expired = allocation.status === 'ACTIVE' && allocation.expires_at.slice(0, 10) < day
  return {
    live: allocation.status === 'ACTIVE' && !expired,
    expired,
    label:
      allocation.status === 'CANCELLED'
        ? allocationStatusLabel.CANCELLED
        : expired
          ? 'Expirée'
          : allocationStatusLabel.ACTIVE,
  }
}

const centsOf = (amount: string | number) => {
  const text = String(amount).trim().replace(',', '.')
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text)
  if (!match) return null
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] || '').padEnd(2, '0'))
  return match[1] ? -cents : cents
}
const decimalOf = (cents: bigint) =>
  `${cents < 0n ? '-' : ''}${(cents < 0n ? -cents : cents) / 100n}.${String(
    (cents < 0n ? -cents : cents) % 100n,
  ).padStart(2, '0')}`

// Commission acquise, centimes exacts, arrondi plancher (jamais au-delà de
// l'acquis) : taux figé appliqué à l'encaissé débloqué, plafonné à la base
// figée (prix convenu à l'attribution). `released` ne doit contenir que des
// paiements is_released : le serveur filtre, la base revérifie au règlement.
export function commissionEarnedCents(input: {
  ratePct: string | number
  baseAmount: string | number
  releasedAmount: string | number
}): bigint {
  const rateHundredths = centsOf(input.ratePct) // 2,50 % -> 250
  const base = centsOf(input.baseAmount)
  const released = centsOf(input.releasedAmount)
  if (rateHundredths === null || base === null || released === null) return 0n
  if (rateHundredths <= 0n || base <= 0n || released <= 0n) return 0n
  const capped = released < base ? released : base
  return (capped * rateHundredths) / 10000n
}
export function commissionSummary(input: {
  ratePct: string | number
  baseAmount: string | number
  releasedAmount: string | number
  settledAmount: string | number
}) {
  const earned = commissionEarnedCents(input)
  const settled = centsOf(input.settledAmount) ?? 0n
  const remaining = earned > settled ? earned - settled : 0n
  return {
    released: decimalOf(centsOf(input.releasedAmount) ?? 0n),
    earned: decimalOf(earned),
    settled: decimalOf(settled),
    remaining: decimalOf(remaining),
    earned_cents: Number(earned),
    remaining_cents: Number(remaining),
  }
}
// Un règlement est recevable s'il est positif et ne dépasse pas le reste
// acquis ; la base applique le même plafond en déclencheur.
export function settlementAllowed(
  amount: string | number,
  summary: { remaining_cents: number },
) {
  const cents = centsOf(amount)
  return cents !== null && cents > 0n && cents <= BigInt(summary.remaining_cents)
}

// ---------------------------------------------------------------------------
// File EOI : ordre horodaté, anti-doublon, sans acompte ni droit.
// ---------------------------------------------------------------------------
export const EOI_NOTICE =
  'File d’expression d’intérêt (EOI) : l’inscription donne un rang horodaté dans la campagne, sans acompte, sans droit sur un lot et sans réservation. ' +
  'Elle ne crée ni option ni dossier ; la suite reste une décision commerciale de la société, dans l’ordre de la file ou non, sous sa responsabilité.'
export type CampaignStatus = 'DRAFT' | 'OPEN' | 'CLOSED' | 'CANCELLED'
export type EoiStatus = 'QUEUED' | 'CONTACTED' | 'WITHDRAWN' | 'CLOSED'
export const campaignStatusLabel: Record<CampaignStatus, string> = {
  DRAFT: 'Brouillon',
  OPEN: 'Ouverte',
  CLOSED: 'Clôturée',
  CANCELLED: 'Annulée',
}
export const eoiStatusLabel: Record<EoiStatus, string> = {
  QUEUED: 'En file',
  CONTACTED: 'Contacté',
  WITHDRAWN: 'Retiré',
  CLOSED: 'Clôturé',
}
export const CAMPAIGN_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  DRAFT: ['OPEN', 'CANCELLED'],
  OPEN: ['CLOSED', 'CANCELLED'],
  CLOSED: [],
  CANCELLED: [],
}
export const EOI_TRANSITIONS: Record<EoiStatus, EoiStatus[]> = {
  QUEUED: ['CONTACTED', 'WITHDRAWN', 'CLOSED'],
  CONTACTED: ['WITHDRAWN', 'CLOSED'],
  WITHDRAWN: [],
  CLOSED: [],
}
export const canTransitionCampaign = (from: CampaignStatus, to: CampaignStatus) =>
  from === to || CAMPAIGN_TRANSITIONS[from].includes(to)
export const canTransitionEoi = (from: EoiStatus, to: EoiStatus) =>
  from === to || EOI_TRANSITIONS[from].includes(to)

// Normalisation de contact pour l'anti-doublon : téléphone en chiffres
// (indicatif conservé, 00 initial retiré), e-mail en minuscules. La clé
// stockée est l'empreinte SHA-256 de cette forme, jamais le contact en clair
// dans l'index.
export function normalizePhone(raw: string | null | undefined) {
  const digits = (raw || '').replace(/\D/g, '').replace(/^00/, '')
  return digits.length >= 6 ? digits : ''
}
export function normalizeEmail(raw: string | null | undefined) {
  const email = (raw || '').trim().toLowerCase()
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : ''
}
export function eoiContactKey(input: { phone?: string | null; email?: string | null }) {
  const phone = normalizePhone(input.phone)
  if (phone) return 'tel:' + phone
  const email = normalizeEmail(input.email)
  return email ? 'mail:' + email : ''
}
// Ordre de file : horodatage d'inscription, puis séquence d'insertion en
// départage (deux inscriptions dans la même milliseconde gardent leur ordre
// réel). Rang affiché = position parmi les inscriptions vivantes.
export function eoiQueueOrder<T extends { queued_at: string; queue_seq: number | string }>(
  entries: readonly T[],
): T[] {
  return [...entries].sort(
    (a, b) =>
      a.queued_at.localeCompare(b.queued_at) || Number(a.queue_seq) - Number(b.queue_seq),
  )
}
export function eoiRanks<T extends { id: string; status: string; queued_at: string; queue_seq: number | string }>(
  entries: readonly T[],
) {
  const ranks = new Map<string, number>()
  eoiQueueOrder(entries.filter((e) => e.status === 'QUEUED' || e.status === 'CONTACTED')).forEach(
    (entry, index) => ranks.set(entry.id, index + 1),
  )
  return ranks
}

// ---------------------------------------------------------------------------
// Vitrine publique : liste blanche stricte. Jamais TF (mère ou individuel),
// jamais client, jamais UUID, prix seulement si opt-in prix du lot.
// ---------------------------------------------------------------------------
export const SHOWCASE_NOTICE =
  'Vitrine opt-in double : la société active la vitrine et choisit son adresse publique, puis publie chaque lot un par un ; le prix ne paraît que si sa publication est aussi activée pour ce lot. ' +
  'Seuls les champs de la liste blanche sortent : aucun titre foncier, aucun acquéreur, aucun identifiant interne. Informations non contractuelles, sous la responsabilité de la société.'
export type ShowcaseUnitInput = {
  lot_code: string
  kind: string
  area: string | number
  status: string
  base_price: string | number
  project_name: string
  project_city: string
  is_published: boolean
  publish_price: boolean
  public_label?: string | null
  // Champs internes éventuellement présents à l'entrée : jamais recopiés.
  [key: string]: unknown
}
export type PublicShowcaseUnit = {
  lot: string
  label: string
  kind: string
  area_m2: string
  availability: 'Disponible' | 'Non disponible'
  project: string
  city: string
  price_mad?: string
}
export function publicShowcaseUnit(unit: ShowcaseUnitInput): PublicShowcaseUnit | null {
  if (!unit.is_published) return null
  const projected: PublicShowcaseUnit = {
    lot: unit.lot_code,
    label: (unit.public_label || '').trim() || unit.lot_code,
    kind: unit.kind,
    area_m2: decimalOf(centsOf(unit.area) ?? 0n),
    availability: unit.status === 'AVAILABLE' ? 'Disponible' : 'Non disponible',
    project: unit.project_name,
    city: unit.project_city,
  }
  if (unit.publish_price) projected.price_mad = decimalOf(centsOf(unit.base_price) ?? 0n)
  return projected
}
export const SHOWCASE_PUBLIC_KEYS = [
  'lot',
  'label',
  'kind',
  'area_m2',
  'availability',
  'project',
  'city',
  'price_mad',
] as const

// ---------------------------------------------------------------------------
// Brouillons WhatsApp consentis : préparation interne, aucun envoi.
// ---------------------------------------------------------------------------
export const WHATSAPP_NOTICE =
  'Brouillons WhatsApp internes, réservés aux acquéreurs ayant consenti à la finalité WHATSAPP : l’application prépare le texte, elle n’envoie rien, ne génère aucun lien wa.me et ne connaît aucun fournisseur. ' +
  'L’envoi éventuel est votre geste manuel, hors de l’application, sous votre responsabilité.'
export type WhatsappDraftStatus = 'DRAFT' | 'DISCARDED'
export const whatsappDraftStatusLabel: Record<WhatsappDraftStatus, string> = {
  DRAFT: 'Brouillon (non envoyé)',
  DISCARDED: 'Abandonné',
}
const WHATSAPP_LINK_RE = /wa\.me|api\.whatsapp\.com|whatsapp:\/\//i
export function whatsappDraftError(body: string) {
  const text = body.trim()
  if (text.length < 2 || text.length > 4000) return 'Texte du brouillon : 2 à 4 000 caractères'
  if (WHATSAPP_LINK_RE.test(text))
    return 'Aucun lien wa.me dans un brouillon : texte interne uniquement, aucun envoi'
  return null
}
// Un brouillon n'est jamais « envoyé » : provider et sent_at restent nuls,
// structurellement (contraintes base) et ici pour l'affichage/tests.
export const whatsappDraftNeverSent = (draft: {
  provider?: string | null
  sent_at?: string | null
}) => !draft.provider && !draft.sent_at
