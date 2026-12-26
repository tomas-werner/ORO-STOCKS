import { createHash } from 'node:crypto'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import {
  businessSettings,
  deals,
  deliveryChecklistItems,
  deliveryChecklists,
  portalRequests,
  savCases,
} from '../../db/schema'
import { allow, check, today } from '../shared'
import {
  canTransitionChecklist,
  canTransitionItem,
  canTransitionSav,
  canonicalPvPayload,
  checklistProgress,
  completionBlockers,
  deliveryKindLabel,
  effectiveSteps,
  pvFingerprintMatches,
  savDueDate,
  validateSteps,
  type ChecklistItemStatus,
  type ChecklistStatus,
  type DeliveryKind,
  type DeliveryStep,
  type SavPriority,
  type SavStatus,
} from '../delivery'
import type { Actor, Tx } from './db'
import { withIdempotency } from './vefa'

// Lot P2-C — lecture/écriture serveur minimale checklist dossier +
// livraison / SAV léger. Non encore branché dans lib/server/actions.ts
// (fichier énorme, hors périmètre du lot) : ces fonctions prennent la
// transaction et l'acteur déjà authentifiés par scoped(), comme
// lib/server/vefa.ts, et seront appelées par les actions du branchement.
// Écritures conditionnées par row_version (migration 013) : conflit =
// 409 à présenter, jamais d'écrasement silencieux. Transitions et
// terminaison aussi gardées en base (ps_delivery_guard, migration 014).

export type DeliverySettings = {
  delivery_enabled: boolean
  delivery_pv_required: boolean
  sav_default_due_days: number
  delivery_dossier_template: DeliveryStep[]
  delivery_handover_template: DeliveryStep[]
}
const DEFAULT_DELIVERY_SETTINGS: DeliverySettings = {
  delivery_enabled: true,
  delivery_pv_required: false,
  sav_default_due_days: 14,
  delivery_dossier_template: [],
  delivery_handover_template: [],
}
export async function getDeliverySettings(tx: Tx, tenant_id: string): Promise<DeliverySettings> {
  const [row] = await tx
    .select({
      delivery_enabled: businessSettings.delivery_enabled,
      delivery_pv_required: businessSettings.delivery_pv_required,
      sav_default_due_days: businessSettings.sav_default_due_days,
      delivery_dossier_template: businessSettings.delivery_dossier_template,
      delivery_handover_template: businessSettings.delivery_handover_template,
    })
    .from(businessSettings)
    .where(eq(businessSettings.tenant_id, tenant_id))
  return row ? { ...row } : { ...DEFAULT_DELIVERY_SETTINGS }
}
// Paramètres société (DAF, comme les règles de vente). Modèle d'étapes
// vide = retour au modèle de départ. Insert SQL ciblé : les autres
// colonnes de business_settings prennent leurs défauts de base.
export async function updateDeliverySettings(
  tx: Tx,
  actor: Actor,
  input: Partial<DeliverySettings>,
): Promise<DeliverySettings> {
  allow(actor.role, 'DAF')
  const current = await getDeliverySettings(tx, actor.tenant_id)
  const next: DeliverySettings = { ...current, ...input }
  check(
    Number.isInteger(next.sav_default_due_days) &&
      next.sav_default_due_days >= 1 &&
      next.sav_default_due_days <= 365,
    'Délai SAV par défaut : 1 à 365 jours',
    422,
  )
  for (const template of [next.delivery_dossier_template, next.delivery_handover_template])
    if (Array.isArray(template) && template.length) validateSteps(template)
    else check(Array.isArray(template), "Modèle d'étapes invalide", 422)
  await tx.execute(sql`
    INSERT INTO business_settings
      (tenant_id, delivery_enabled, delivery_pv_required, sav_default_due_days,
       delivery_dossier_template, delivery_handover_template, updated_by, updated_at)
    VALUES (${actor.tenant_id}, ${next.delivery_enabled}, ${next.delivery_pv_required},
      ${next.sav_default_due_days},
      ${JSON.stringify(next.delivery_dossier_template)}::jsonb,
      ${JSON.stringify(next.delivery_handover_template)}::jsonb,
      ${actor.id}, now())
    ON CONFLICT (tenant_id) DO UPDATE SET
      delivery_enabled = EXCLUDED.delivery_enabled,
      delivery_pv_required = EXCLUDED.delivery_pv_required,
      sav_default_due_days = EXCLUDED.sav_default_due_days,
      delivery_dossier_template = EXCLUDED.delivery_dossier_template,
      delivery_handover_template = EXCLUDED.delivery_handover_template,
      updated_by = EXCLUDED.updated_by, updated_at = now()`)
  return next
}

const day = (value: string | null | undefined, label: string) => {
  if (value == null || value === '') return null
  check(/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)), label + ' invalide', 422)
  return value
}
const text = (value: string | null | undefined, label: string, min: number, max: number) => {
  const trimmed = (value || '').trim()
  check(trimmed.length >= min && trimmed.length <= max, `${label} : ${min} à ${max} caractères`, 422)
  return trimmed
}
async function dealOf(tx: Tx, tenant_id: string, deal_id: string) {
  const [deal] = await tx
    .select({ id: deals.id, status: deals.status })
    .from(deals)
    .where(and(eq(deals.tenant_id, tenant_id), eq(deals.id, deal_id)))
  check(deal, 'Dossier introuvable', 404)
  return deal
}
async function checklistOf(tx: Tx, tenant_id: string, checklist_id: string) {
  const [checklist] = await tx
    .select()
    .from(deliveryChecklists)
    .where(and(eq(deliveryChecklists.tenant_id, tenant_id), eq(deliveryChecklists.id, checklist_id)))
  check(checklist, 'Checklist introuvable', 404)
  const items = await tx
    .select()
    .from(deliveryChecklistItems)
    .where(
      and(
        eq(deliveryChecklistItems.tenant_id, tenant_id),
        eq(deliveryChecklistItems.checklist_id, checklist_id),
      ),
    )
    .orderBy(asc(deliveryChecklistItems.sort_order))
  return { checklist, items }
}

// Bornes de lecture (correctif audit 1.14.0) : listes plafonnées et points
// chargés seulement pour les checklists retenues, jamais toute la société.
export const DELIVERY_LIMITS = { checklists: 200, items: 5000, savCases: 200 } as const
export async function listDelivery(tx: Tx, tenant_id: string, deal_id?: string) {
  const checklistRows = await tx
    .select()
    .from(deliveryChecklists)
    .where(
      deal_id
        ? and(eq(deliveryChecklists.tenant_id, tenant_id), eq(deliveryChecklists.deal_id, deal_id))
        : eq(deliveryChecklists.tenant_id, tenant_id),
    )
    .orderBy(desc(deliveryChecklists.created_at))
    .limit(DELIVERY_LIMITS.checklists + 1)
  const checklists = checklistRows.slice(0, DELIVERY_LIMITS.checklists)
  const items = checklists.length
    ? await tx
        .select()
        .from(deliveryChecklistItems)
        .where(
          and(
            eq(deliveryChecklistItems.tenant_id, tenant_id),
            inArray(
              deliveryChecklistItems.checklist_id,
              checklists.map((c) => c.id),
            ),
          ),
        )
        .orderBy(asc(deliveryChecklistItems.sort_order))
        .limit(DELIVERY_LIMITS.items)
    : []
  const savRows = await tx
    .select()
    .from(savCases)
    .where(
      deal_id
        ? and(eq(savCases.tenant_id, tenant_id), eq(savCases.deal_id, deal_id))
        : eq(savCases.tenant_id, tenant_id),
    )
    .orderBy(desc(savCases.created_at))
    .limit(DELIVERY_LIMITS.savCases + 1)
  return {
    checklists: checklists.map((checklist) => {
      const own = items.filter((i) => i.checklist_id === checklist.id)
      return { ...checklist, items: own, progress: checklistProgress(own) }
    }),
    savCases: savRows.slice(0, DELIVERY_LIMITS.savCases),
    truncated: {
      checklists: checklistRows.length > DELIVERY_LIMITS.checklists,
      savCases: savRows.length > DELIVERY_LIMITS.savCases,
    },
  }
}

export async function createChecklist(
  tx: Tx,
  actor: Actor,
  input: {
    deal_id: string
    kind: DeliveryKind
    title?: string
    due_at?: string | null
    steps?: unknown
  },
) {
  allow(actor.role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  const settings = await getDeliverySettings(tx, actor.tenant_id)
  check(settings.delivery_enabled, 'Checklist / livraison désactivée dans les paramètres société', 409)
  check(input.kind === 'DOSSIER' || input.kind === 'LIVRAISON', 'Type de checklist invalide', 422)
  await dealOf(tx, actor.tenant_id, input.deal_id)
  const steps =
    input.steps === undefined
      ? effectiveSteps(
          input.kind === 'DOSSIER'
            ? settings.delivery_dossier_template
            : settings.delivery_handover_template,
          input.kind,
        )
      : validateSteps(input.steps)
  const [checklist] = await tx
    .insert(deliveryChecklists)
    .values({
      tenant_id: actor.tenant_id,
      deal_id: input.deal_id,
      kind: input.kind,
      title: input.title ? text(input.title, 'Titre', 2, 160) : deliveryKindLabel[input.kind],
      due_at: day(input.due_at, 'Échéance'),
      created_by: actor.id,
    })
    .returning()
  const items = await tx
    .insert(deliveryChecklistItems)
    .values(
      steps.map((step, i) => ({
        tenant_id: actor.tenant_id,
        checklist_id: checklist.id,
        sort_order: i + 1,
        item_key: step.key,
        label: step.label,
        is_required: step.required,
      })),
    )
    .returning()
  return { checklist, items }
}

export async function addChecklistItem(
  tx: Tx,
  actor: Actor,
  input: {
    checklist_id: string
    label: string
    key?: string
    required?: boolean
    due_at?: string | null
  },
) {
  allow(actor.role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  const { checklist, items } = await checklistOf(tx, actor.tenant_id, input.checklist_id)
  check(
    checklist.status === 'OPEN' || checklist.status === 'IN_PROGRESS',
    'Checklist terminée ou annulée : réouvrir avant d’ajouter un point',
    409,
  )
  const [step] = validateSteps([{ key: input.key, label: input.label, required: input.required }])
  check(!items.some((i) => i.item_key === step.key), 'Étape déjà présente : ' + step.key, 409)
  const [item] = await tx
    .insert(deliveryChecklistItems)
    .values({
      tenant_id: actor.tenant_id,
      checklist_id: checklist.id,
      sort_order: items.reduce((max, i) => Math.max(max, i.sort_order), 0) + 1,
      item_key: step.key,
      label: step.label,
      is_required: step.required,
      due_at: day(input.due_at, 'Échéance'),
    })
    .returning()
  return item
}

export async function updateChecklistItem(
  tx: Tx,
  actor: Actor,
  input: {
    item_id: string
    row_version: number
    status?: ChecklistItemStatus
    label?: string
    is_required?: boolean
    due_at?: string | null
    body?: string | null
  },
) {
  allow(actor.role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  const [item] = await tx
    .select()
    .from(deliveryChecklistItems)
    .where(
      and(
        eq(deliveryChecklistItems.tenant_id, actor.tenant_id),
        eq(deliveryChecklistItems.id, input.item_id),
      ),
    )
  check(item, 'Point de checklist introuvable', 404)
  const { checklist } = await checklistOf(tx, actor.tenant_id, item.checklist_id)
  check(
    checklist.status === 'OPEN' || checklist.status === 'IN_PROGRESS',
    'Checklist terminée ou annulée : réouvrir avant de modifier ses points',
    409,
  )
  const status = input.status ?? (item.status as ChecklistItemStatus)
  check(
    canTransitionItem(item.status as ChecklistItemStatus, status),
    `Transition interdite : ${item.status} -> ${status}`,
    409,
  )
  const body = input.body === undefined ? item.body : input.body?.trim() || null
  check(status !== 'BLOCKED' || !!body, 'Réserve / blocage : décrire le point bloqué', 422)
  const [updated] = await tx
    .update(deliveryChecklistItems)
    .set({
      status,
      label: input.label === undefined ? item.label : text(input.label, 'Libellé', 2, 160),
      is_required: input.is_required ?? item.is_required,
      due_at: input.due_at === undefined ? item.due_at : day(input.due_at, 'Échéance'),
      body,
      done_at: status === 'DONE' ? (item.done_at ?? new Date().toISOString()) : null,
      done_by: status === 'DONE' ? (item.done_by ?? actor.id) : null,
      updated_at: sql`now()`,
    })
    .where(
      and(
        eq(deliveryChecklistItems.tenant_id, actor.tenant_id),
        eq(deliveryChecklistItems.id, item.id),
        eq(deliveryChecklistItems.row_version, input.row_version),
      ),
    )
    .returning()
  check(updated, 'Conflit de version : recharger le point avant de modifier', 409)
  return updated
}

export async function transitionChecklist(
  tx: Tx,
  actor: Actor,
  input: { checklist_id: string; row_version: number; status: ChecklistStatus; cancel_reason?: string },
) {
  allow(actor.role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  const { checklist, items } = await checklistOf(tx, actor.tenant_id, input.checklist_id)
  check(
    canTransitionChecklist(checklist.status as ChecklistStatus, input.status),
    `Transition interdite : ${checklist.status} -> ${input.status}`,
    409,
  )
  if (input.status === 'COMPLETED') {
    const settings = await getDeliverySettings(tx, actor.tenant_id)
    const blockers = completionBlockers(checklist, items, {
      pvRequired: settings.delivery_pv_required,
    })
    // Fraîcheur du PV (correctif audit 1.14.0) : si un PV est enregistré,
    // son empreinte doit correspondre à l'état actuel des étapes ; un point
    // modifié après l'enregistrement rend le PV périmé et bloque la
    // terminaison jusqu'à réenregistrement du PV.
    if (checklist.pv_sha256_hash) {
      const verification = await verifyPv(tx, actor.tenant_id, checklist.id)
      if (!verification.matches)
        blockers.push('PV périmé : les étapes ont changé depuis son enregistrement, réenregistrer le PV avant de terminer')
    }
    check(!blockers.length, 'Checklist non terminable : ' + blockers.join(' ; '), 409)
  }
  const now = new Date().toISOString()
  const [updated] = await tx
    .update(deliveryChecklists)
    .set({
      status: input.status,
      completed_at: input.status === 'COMPLETED' ? now : null,
      completed_by: input.status === 'COMPLETED' ? actor.id : null,
      cancelled_at: input.status === 'CANCELLED' ? now : null,
      cancel_reason:
        input.status === 'CANCELLED' ? text(input.cancel_reason, "Motif d'annulation", 2, 500) : null,
      updated_at: sql`now()`,
    })
    .where(
      and(
        eq(deliveryChecklists.tenant_id, actor.tenant_id),
        eq(deliveryChecklists.id, checklist.id),
        eq(deliveryChecklists.row_version, input.row_version),
      ),
    )
    .returning()
  check(updated, 'Conflit de version : recharger la checklist avant de modifier', 409)
  return updated
}

// Enregistre le PV (référence + date) et son empreinte SHA-256 calculée
// sur le contenu canonique, état des étapes inclus. Reposer un PV
// recalcule l'empreinte ; l'audit trace avant/après.
export async function recordPv(
  tx: Tx,
  actor: Actor,
  input: { checklist_id: string; row_version: number; pv_reference: string; pv_signed_at: string },
) {
  allow(actor.role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  const { checklist, items } = await checklistOf(tx, actor.tenant_id, input.checklist_id)
  // Correctif audit 1.14.0 : pas de PV sur checklist terminée (l'empreinte
  // figée à la terminaison ne se réécrit pas) ; réouvrir d'abord, tracé.
  check(
    checklist.status === 'OPEN' || checklist.status === 'IN_PROGRESS',
    'Checklist terminée ou annulée : PV impossible, réouvrir avant de réenregistrer le PV',
    409,
  )
  const pv_reference = text(input.pv_reference, 'Référence du PV', 1, 120)
  const pv_signed_at = day(input.pv_signed_at, 'Date du PV')
  check(pv_signed_at, 'Date du PV requise', 422)
  const pv_sha256_hash = createHash('sha256')
    .update(
      canonicalPvPayload({
        checklist_id: checklist.id,
        deal_id: checklist.deal_id,
        kind: checklist.kind,
        pv_reference,
        pv_signed_at,
        items,
      }),
    )
    .digest('hex')
  const [updated] = await tx
    .update(deliveryChecklists)
    .set({ pv_reference, pv_signed_at, pv_sha256_hash, updated_at: sql`now()` })
    .where(
      and(
        eq(deliveryChecklists.tenant_id, actor.tenant_id),
        eq(deliveryChecklists.id, checklist.id),
        eq(deliveryChecklists.row_version, input.row_version),
      ),
    )
    .returning()
  check(updated, 'Conflit de version : recharger la checklist avant de modifier', 409)
  return updated
}
export async function verifyPv(tx: Tx, tenant_id: string, checklist_id: string) {
  const { checklist, items } = await checklistOf(tx, tenant_id, checklist_id)
  if (!checklist.pv_sha256_hash || !checklist.pv_reference || !checklist.pv_signed_at)
    return { recorded: false, matches: false, pv_sha256_hash: checklist.pv_sha256_hash }
  const recomputed = createHash('sha256')
    .update(
      canonicalPvPayload({
        checklist_id: checklist.id,
        deal_id: checklist.deal_id,
        kind: checklist.kind,
        pv_reference: checklist.pv_reference,
        pv_signed_at: checklist.pv_signed_at,
        items,
      }),
    )
    .digest('hex')
  return {
    recorded: true,
    matches: pvFingerprintMatches(checklist.pv_sha256_hash, recomputed),
    pv_sha256_hash: checklist.pv_sha256_hash,
  }
}

async function createSavCaseOnce(
  tx: Tx,
  actor: Actor,
  input: {
    deal_id: string
    title: string
    body: string
    priority?: SavPriority
    due_at?: string | null
    checklist_item_id?: string | null
    portal_request_id?: string | null
  },
) {
  allow(actor.role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  const settings = await getDeliverySettings(tx, actor.tenant_id)
  check(settings.delivery_enabled, 'Livraison / SAV désactivé dans les paramètres société', 409)
  await dealOf(tx, actor.tenant_id, input.deal_id)
  if (input.checklist_item_id) {
    const [link] = await tx
      .select({ deal_id: deliveryChecklists.deal_id })
      .from(deliveryChecklistItems)
      .innerJoin(
        deliveryChecklists,
        and(
          eq(deliveryChecklists.tenant_id, deliveryChecklistItems.tenant_id),
          eq(deliveryChecklists.id, deliveryChecklistItems.checklist_id),
        ),
      )
      .where(
        and(
          eq(deliveryChecklistItems.tenant_id, actor.tenant_id),
          eq(deliveryChecklistItems.id, input.checklist_item_id),
        ),
      )
    check(link && link.deal_id === input.deal_id, 'Point de checklist hors de ce dossier', 422)
  }
  if (input.portal_request_id) {
    const [request] = await tx
      .select({ deal_id: portalRequests.deal_id })
      .from(portalRequests)
      .where(
        and(
          eq(portalRequests.tenant_id, actor.tenant_id),
          eq(portalRequests.id, input.portal_request_id),
        ),
      )
    check(request && request.deal_id === input.deal_id, 'Demande portail hors de ce dossier', 422)
  }
  const [sav] = await tx
    .insert(savCases)
    .values({
      tenant_id: actor.tenant_id,
      deal_id: input.deal_id,
      checklist_item_id: input.checklist_item_id || null,
      portal_request_id: input.portal_request_id || null,
      title: text(input.title, 'Titre SAV', 2, 160),
      body: text(input.body, 'Description SAV', 2, 4000),
      priority: input.priority ?? 'NORMAL',
      due_at: day(input.due_at, 'Échéance') ?? savDueDate(today(), settings.sav_default_due_days),
      created_by: actor.id,
    })
    .returning()
  return sav
}

// Idempotence SAV (correctif audit 1.14.0) : clé d'en-tête client rejouée
// sans doublon, même clé + contenu différent = 409, comme l'échéancier.
export async function createSavCase(
  tx: Tx,
  actor: Actor,
  input: Parameters<typeof createSavCaseOnce>[2],
) {
  return withIdempotency(tx, actor, 'sav.create', undefined, { ...input }, async () => {
    const sav = await createSavCaseOnce(tx, actor, input)
    return { id: sav.id }
  })
}

export async function transitionSavCase(
  tx: Tx,
  actor: Actor,
  input: { sav_id: string; row_version: number; status: SavStatus; cancel_reason?: string },
) {
  allow(actor.role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  const [sav] = await tx
    .select()
    .from(savCases)
    .where(and(eq(savCases.tenant_id, actor.tenant_id), eq(savCases.id, input.sav_id)))
  check(sav, 'Cas SAV introuvable', 404)
  check(
    canTransitionSav(sav.status as SavStatus, input.status),
    `Transition interdite : ${sav.status} -> ${input.status}`,
    409,
  )
  const now = new Date().toISOString()
  const resolved = input.status === 'RESOLVED' || input.status === 'CLOSED'
  const [updated] = await tx
    .update(savCases)
    .set({
      status: input.status,
      resolved_at: resolved ? (sav.resolved_at ?? now) : null,
      resolved_by: resolved ? (sav.resolved_by ?? actor.id) : null,
      closed_at: input.status === 'CLOSED' ? now : null,
      cancel_reason:
        input.status === 'CANCELLED' ? text(input.cancel_reason, "Motif d'annulation", 2, 500) : null,
      updated_at: sql`now()`,
    })
    .where(
      and(
        eq(savCases.tenant_id, actor.tenant_id),
        eq(savCases.id, sav.id),
        eq(savCases.row_version, input.row_version),
      ),
    )
    .returning()
  check(updated, 'Conflit de version : recharger le cas SAV avant de modifier', 409)
  return updated
}
