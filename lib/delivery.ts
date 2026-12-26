// Lot P2-C — checklist dossier + livraison / SAV léger. Fonctions pures,
// partagées serveur et interface. Aucune règle VEFA ou juridique en dur :
// les étapes ci-dessous sont des modèles de départ que chaque société
// modifie sous sa responsabilité (modèle société en base, ou étapes
// fournies à la création, puis libellés/ordre/caractère obligatoire
// ajustables point par point). Le procès-verbal (PV) de livraison est
// tracé par référence, date et empreinte SHA-256 du contenu canonique :
// l'empreinte prouve que le contenu enregistré n'a pas changé, elle ne
// vaut ni signature ni validation juridique et ne remplace pas un
// notaire, un expert-comptable ni un conseil juridique.
export const DELIVERY_NOTICE =
  'Checklist dossier, livraison et SAV propres à votre société : étapes, délais et caractère obligatoire sont vos paramètres, modifiables sous votre responsabilité, sans validation métier externe. ' +
  "L'empreinte SHA-256 du PV trace le contenu enregistré ; elle ne vaut ni signature ni validation juridique et ne remplace pas un notaire, un expert-comptable ni un conseil juridique."

export type DeliveryKind = 'DOSSIER' | 'LIVRAISON'
export type ChecklistStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
export type ChecklistItemStatus = 'PENDING' | 'DONE' | 'NOT_APPLICABLE' | 'BLOCKED'
export type SavStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED' | 'CANCELLED'
export type SavPriority = 'LOW' | 'NORMAL' | 'HIGH'

export type DeliveryStep = { key: string; label: string; required: boolean }

export const deliveryKindLabel: Record<DeliveryKind, string> = {
  DOSSIER: 'Checklist dossier',
  LIVRAISON: 'Livraison',
}
export const checklistStatusLabel: Record<ChecklistStatus, string> = {
  OPEN: 'Ouverte',
  IN_PROGRESS: 'En cours',
  COMPLETED: 'Terminée',
  CANCELLED: 'Annulée',
}
export const checklistItemStatusLabel: Record<ChecklistItemStatus, string> = {
  PENDING: 'À faire',
  DONE: 'Fait',
  NOT_APPLICABLE: 'Sans objet',
  BLOCKED: 'Bloqué / réserve',
}
export const savStatusLabel: Record<SavStatus, string> = {
  OPEN: 'Ouvert',
  IN_PROGRESS: 'En cours',
  RESOLVED: 'Résolu',
  CLOSED: 'Clôturé',
  CANCELLED: 'Annulé',
}
export const savPriorityLabel: Record<SavPriority, string> = {
  LOW: 'Basse',
  NORMAL: 'Normale',
  HIGH: 'Haute',
}

// Modèles de départ, volontairement génériques et opérationnels : chaque
// société les remplace par ses propres étapes (voir effectiveSteps).
export const DEFAULT_DOSSIER_STEPS: DeliveryStep[] = [
  { key: 'identite_acquereur', label: "Pièces d'identité de l'acquéreur vérifiées", required: true },
  { key: 'compromis_signe', label: 'Compromis signé et enregistré au dossier', required: true },
  { key: 'financement', label: 'Financement / accord de crédit suivi', required: false },
  { key: 'acte_vente', label: 'Acte de vente signé', required: true },
  { key: 'expedition_recue', label: "Expédition de l'acte reçue", required: true },
  { key: 'titre_individuel', label: 'Titre foncier individuel suivi', required: false },
  { key: 'solde_regle', label: 'Solde du prix réglé ou écart tracé', required: true },
]
export const DEFAULT_HANDOVER_STEPS: DeliveryStep[] = [
  { key: 'visite_contradictoire', label: 'Visite contradictoire réalisée', required: true },
  { key: 'reserves_notees', label: 'Réserves notées (ou absence de réserve)', required: true },
  { key: 'compteurs_releves', label: 'Compteurs relevés', required: false },
  { key: 'cles_remises', label: 'Clés et badges remis', required: true },
  { key: 'documents_remis', label: 'Documents du lot remis à l’acquéreur', required: false },
  { key: 'pv_signe', label: 'Procès-verbal de livraison signé', required: true },
]
export const defaultSteps = (kind: DeliveryKind): DeliveryStep[] =>
  (kind === 'DOSSIER' ? DEFAULT_DOSSIER_STEPS : DEFAULT_HANDOVER_STEPS).map((s) => ({ ...s }))

export const stepKeyFromLabel = (label: string) =>
  label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || 'etape'

const STEP_KEY = /^[a-z][a-z0-9_]{1,63}$/
// Valide un modèle d'étapes (société ou création) : 1 à 60 étapes, clés
// uniques au format slug, libellés bornés. Lève une erreur lisible plutôt
// que de corriger en silence.
export function validateSteps(input: unknown): DeliveryStep[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 60)
    throw new Error('Modèle d’étapes : 1 à 60 étapes requises')
  const seen = new Set<string>()
  return input.map((raw, i) => {
    const step = (raw || {}) as Record<string, unknown>
    const label = typeof step.label === 'string' ? step.label.trim() : ''
    if (label.length < 2 || label.length > 160)
      throw new Error(`Étape ${i + 1} : libellé de 2 à 160 caractères requis`)
    const key =
      typeof step.key === 'string' && step.key.trim() ? step.key.trim() : stepKeyFromLabel(label)
    if (!STEP_KEY.test(key)) throw new Error(`Étape ${i + 1} : clé invalide « ${key} »`)
    if (seen.has(key)) throw new Error(`Étape en double dans le modèle : « ${key} »`)
    seen.add(key)
    return { key, label, required: step.required !== false }
  })
}
// Modèle effectif : le modèle société stocké (tableau non vide) prime,
// sinon le modèle de départ. Un modèle société invalide est signalé,
// jamais remplacé en silence côté serveur ; la variante Safe sert à
// l'affichage, qui ne doit pas casser sur une donnée héritée.
export function effectiveSteps(stored: unknown, kind: DeliveryKind): DeliveryStep[] {
  if (Array.isArray(stored) && stored.length) return validateSteps(stored)
  return defaultSteps(kind)
}
export function effectiveStepsSafe(stored: unknown, kind: DeliveryKind): DeliveryStep[] {
  try {
    return effectiveSteps(stored, kind)
  } catch {
    return defaultSteps(kind)
  }
}

// Transitions autorisées. Réouverture possible (COMPLETED -> IN_PROGRESS,
// RESOLVED -> IN_PROGRESS) : corriger reste possible, tracé par l'audit.
export const CHECKLIST_TRANSITIONS: Record<ChecklistStatus, ChecklistStatus[]> = {
  OPEN: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: ['IN_PROGRESS'],
  CANCELLED: [],
}
export const ITEM_TRANSITIONS: Record<ChecklistItemStatus, ChecklistItemStatus[]> = {
  PENDING: ['DONE', 'NOT_APPLICABLE', 'BLOCKED'],
  BLOCKED: ['PENDING', 'DONE', 'NOT_APPLICABLE'],
  DONE: ['PENDING'],
  NOT_APPLICABLE: ['PENDING'],
}
export const SAV_TRANSITIONS: Record<SavStatus, SavStatus[]> = {
  OPEN: ['IN_PROGRESS', 'RESOLVED', 'CANCELLED'],
  IN_PROGRESS: ['RESOLVED', 'CANCELLED'],
  RESOLVED: ['IN_PROGRESS', 'CLOSED'],
  CLOSED: [],
  CANCELLED: [],
}
export const canTransitionChecklist = (from: ChecklistStatus, to: ChecklistStatus) =>
  from === to || CHECKLIST_TRANSITIONS[from].includes(to)
export const canTransitionItem = (from: ChecklistItemStatus, to: ChecklistItemStatus) =>
  from === to || ITEM_TRANSITIONS[from].includes(to)
export const canTransitionSav = (from: SavStatus, to: SavStatus) =>
  from === to || SAV_TRANSITIONS[from].includes(to)

export type ChecklistItemLike = {
  item_key: string
  label: string
  is_required: boolean
  status: ChecklistItemStatus | string
}
export function checklistProgress(items: ChecklistItemLike[]) {
  const done = items.filter((i) => i.status === 'DONE').length
  const notApplicable = items.filter((i) => i.status === 'NOT_APPLICABLE').length
  const blocked = items.filter((i) => i.status === 'BLOCKED').length
  const applicable = items.length - notApplicable
  return {
    total: items.length,
    applicable,
    done,
    blocked,
    not_applicable: notApplicable,
    pending: items.filter((i) => i.status === 'PENDING').length,
    required_remaining: items.filter(
      (i) => i.is_required && i.status !== 'DONE' && i.status !== 'NOT_APPLICABLE',
    ).length,
    percent: applicable > 0 ? Math.round((done / applicable) * 100) : 100,
  }
}
// Ce qui empêche de terminer : point obligatoire non fait/sans objet,
// point bloqué (réserve ouverte), et PV sans empreinte si la société a
// activé l'exigence PV (paramètre société, pas une règle légale).
export function completionBlockers(
  checklist: { kind: DeliveryKind | string; pv_sha256_hash?: string | null },
  items: ChecklistItemLike[],
  options: { pvRequired?: boolean } = {},
): string[] {
  const blockers: string[] = []
  if (!items.length) blockers.push('Checklist sans étape')
  for (const item of items) {
    if (item.status === 'BLOCKED') blockers.push(`Réserve / blocage ouvert : ${item.label}`)
    else if (item.is_required && item.status !== 'DONE' && item.status !== 'NOT_APPLICABLE')
      blockers.push(`Étape obligatoire non terminée : ${item.label}`)
  }
  if (options.pvRequired && checklist.kind === 'LIVRAISON' && !isSha256Hex(checklist.pv_sha256_hash))
    blockers.push('PV de livraison sans empreinte SHA-256 (exigence activée par la société)')
  return blockers
}

const dayMs = 86400000
export const addDays = (day: string, days: number) =>
  new Date(Date.parse(day.slice(0, 10)) + days * dayMs).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / dayMs)
// Échéance SAV par défaut : délai société (sav_default_due_days) à
// compter du jour d'ouverture, sauf échéance explicite à la création.
export const savDueDate = (openedDay: string, dueDays: number) =>
  addDays(openedDay, Math.min(365, Math.max(1, Math.round(dueDays) || 1)))
export function savDerivedStatus(
  sav: { status: SavStatus | string; due_at?: string | null },
  day: string,
) {
  const open = sav.status === 'OPEN' || sav.status === 'IN_PROGRESS'
  const overdueDays = open && sav.due_at ? daysBetween(sav.due_at, day) : 0
  return { open, overdue: overdueDays > 0, overdue_days: Math.max(0, overdueDays) }
}
export function checklistDerivedStatus(
  checklist: { status: ChecklistStatus | string; due_at?: string | null },
  day: string,
) {
  const open = checklist.status === 'OPEN' || checklist.status === 'IN_PROGRESS'
  const overdueDays = open && checklist.due_at ? daysBetween(checklist.due_at, day) : 0
  return { open, overdue: overdueDays > 0, overdue_days: Math.max(0, overdueDays) }
}

// PV : contenu canonique déterministe (versionné) dont le serveur calcule
// l'empreinte SHA-256. Toute modification ultérieure d'un champ couvert
// (référence, date, statut des étapes) change l'empreinte recalculée.
export const PV_PAYLOAD_VERSION = 'oro-pv-v1'
export function canonicalPvPayload(input: {
  checklist_id: string
  deal_id: string
  kind: string
  pv_reference: string
  pv_signed_at: string
  items: { item_key: string; status: string }[]
}): string {
  const items = [...input.items]
    .sort((a, b) => a.item_key.localeCompare(b.item_key))
    .map((i) => ({ item_key: i.item_key, status: i.status }))
  return JSON.stringify({
    version: PV_PAYLOAD_VERSION,
    checklist_id: input.checklist_id,
    deal_id: input.deal_id,
    kind: input.kind,
    pv_reference: input.pv_reference.trim(),
    pv_signed_at: input.pv_signed_at.slice(0, 10),
    items,
  })
}
export const isSha256Hex = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
export const pvFingerprintMatches = (stored: unknown, recomputed: unknown) =>
  isSha256Hex(stored) && isSha256Hex(recomputed) && stored === recomputed
