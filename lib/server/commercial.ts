import { createHash } from 'node:crypto'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import {
  agencies,
  agencyAllocations,
  agencyCommissionSettlements,
  businessSettings,
  clients,
  dealAgencyAttributions,
  deals,
  eoiEntries,
  launchCampaigns,
  payments,
  privacyConsents,
  projects,
  showcaseUnits,
  tenants,
  units,
  whatsappDrafts,
} from '../../db/schema'
import { allow, can, check, today } from '../shared'
import {
  DEFAULT_COMMERCIAL_FLAGS,
  allocationDerivedStatus,
  canTransitionCampaign,
  canTransitionEoi,
  commissionSummary,
  eoiContactKey,
  eoiQueueOrder,
  eoiRanks,
  normalizeEmail,
  normalizePhone,
  publicShowcaseUnit,
  settlementAllowed,
  validShowcaseSlug,
  whatsappDraftError,
  type CampaignStatus,
  type CommercialFlags,
  type EoiStatus,
} from '../commercial'
import { context, db, type Actor, type Tx } from './db'
import { withIdempotency } from './vefa'

// Lot C P3 1.14.0 — serveur extension commerciale. Quatre drapeaux société
// fermés par défaut : chaque écriture revérifie son drapeau, la base garde
// transitions, figements, plafond de commission et append-only
// (migration 016). Aucun envoi externe, aucune réservation créée par l'EOI,
// aucune allocation bloquante, aucune publication sans double opt-in.

export const COMMERCIAL_LIMITS = {
  agencies: 200,
  allocations: 500,
  attributions: 500,
  settlements: 500,
  campaigns: 100,
  eoiEntries: 1000,
  showcaseUnits: 500,
  whatsappDrafts: 200,
} as const

export async function getCommercialFlags(
  tx: Tx,
  tenant_id: string,
): Promise<CommercialFlags> {
  const [row] = await tx
    .select({
      agency_allocations: businessSettings.agency_allocations,
      launch_eoi: businessSettings.launch_eoi,
      public_showcase: businessSettings.public_showcase,
      whatsapp_drafts: businessSettings.whatsapp_drafts,
      public_showcase_slug: businessSettings.public_showcase_slug,
    })
    .from(businessSettings)
    .where(eq(businessSettings.tenant_id, tenant_id))
  return row ? { ...row } : { ...DEFAULT_COMMERCIAL_FLAGS }
}

// Drapeaux société (DAF/ADMIN, comme les autres paramètres). Activer la
// vitrine exige un slug public valide et libre ; le slug ne publie rien
// tant que le drapeau est fermé, et aucun lot n'est publié par ce seul geste.
export async function updateCommercialFlags(
  tx: Tx,
  actor: Actor,
  input: Partial<CommercialFlags>,
): Promise<CommercialFlags> {
  allow(actor.role, 'DAF')
  const current = await getCommercialFlags(tx, actor.tenant_id)
  const next: CommercialFlags = { ...current, ...input }
  if (next.public_showcase_slug !== null) {
    next.public_showcase_slug = next.public_showcase_slug.trim().toLowerCase() || null
    check(
      next.public_showcase_slug === null || validShowcaseSlug(next.public_showcase_slug),
      'Adresse publique de vitrine : 3 à 64 caractères, minuscules, chiffres et tirets',
      422,
    )
  }
  check(
    !next.public_showcase || !!next.public_showcase_slug,
    'Vitrine : choisissez d’abord l’adresse publique (slug) de la société',
    422,
  )
  await tx.execute(sql`
    INSERT INTO business_settings
      (tenant_id, agency_allocations, launch_eoi, public_showcase,
       whatsapp_drafts, public_showcase_slug, updated_by, updated_at)
    VALUES (${actor.tenant_id}, ${next.agency_allocations}, ${next.launch_eoi},
      ${next.public_showcase}, ${next.whatsapp_drafts}, ${next.public_showcase_slug},
      ${actor.id}, now())
    ON CONFLICT (tenant_id) DO UPDATE SET
      agency_allocations = EXCLUDED.agency_allocations,
      launch_eoi = EXCLUDED.launch_eoi,
      public_showcase = EXCLUDED.public_showcase,
      whatsapp_drafts = EXCLUDED.whatsapp_drafts,
      public_showcase_slug = EXCLUDED.public_showcase_slug,
      updated_by = EXCLUDED.updated_by, updated_at = now()`)
  return next
}

const text = (value: string | null | undefined, label: string, min: number, max: number) => {
  const trimmed = (value || '').trim()
  check(trimmed.length >= min && trimmed.length <= max, `${label} : ${min} à ${max} caractères`, 422)
  return trimmed
}
const optionalText = (value: string | null | undefined, label: string, max: number) =>
  value == null || value.trim() === '' ? null : text(value, label, 1, max)
const day = (value: string | null | undefined, label: string) => {
  if (value == null || value === '') return null
  check(/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)), label + ' invalide', 422)
  return value
}
async function requireFlag(tx: Tx, actor: Actor, flag: keyof Omit<CommercialFlags, 'public_showcase_slug'>, label: string) {
  const flags = await getCommercialFlags(tx, actor.tenant_id)
  check(flags[flag], `${label} désactivé dans les paramètres société (drapeau fermé par défaut)`, 409)
  return flags
}

// Lecture bornée pour le snapshot : listes plafonnées, encours de commission
// calculés sur encaissé débloqué seulement. Les montants de commission sont
// réservés DAF/COMPTABLE/ADMIN ; le commercial voit agences et allocations.
export async function listCommercial(tx: Tx, actor: Actor) {
  const t = actor.tenant_id
  const flags = await getCommercialFlags(tx, t)
  const finance = can(actor.role, 'DAF', 'COMPTABLE')
  const agencyList = await tx
    .select()
    .from(agencies)
    .where(eq(agencies.tenant_id, t))
    .orderBy(asc(agencies.name))
    .limit(COMMERCIAL_LIMITS.agencies)
  const allocationList = await tx
    .select()
    .from(agencyAllocations)
    .where(eq(agencyAllocations.tenant_id, t))
    .orderBy(desc(agencyAllocations.created_at))
    .limit(COMMERCIAL_LIMITS.allocations)
  const attributionList = finance
    ? await tx
        .select()
        .from(dealAgencyAttributions)
        .where(eq(dealAgencyAttributions.tenant_id, t))
        .orderBy(desc(dealAgencyAttributions.created_at))
        .limit(COMMERCIAL_LIMITS.attributions)
    : []
  const settlementList = finance
    ? await tx
        .select()
        .from(agencyCommissionSettlements)
        .where(eq(agencyCommissionSettlements.tenant_id, t))
        .orderBy(desc(agencyCommissionSettlements.created_at))
        .limit(COMMERCIAL_LIMITS.settlements)
    : []
  const releasedByDeal = new Map<string, string>()
  if (attributionList.length) {
    const rows = await tx
      .select({
        deal_id: payments.deal_id,
        released: sql<string>`coalesce(sum(${payments.amount}) filter (where ${payments.is_released}),0)::text`,
      })
      .from(payments)
      .where(
        and(
          eq(payments.tenant_id, t),
          inArray(
            payments.deal_id,
            attributionList.map((a) => a.deal_id),
          ),
        ),
      )
      .groupBy(payments.deal_id)
    for (const row of rows) releasedByDeal.set(row.deal_id, row.released)
  }
  const settledByAttribution = new Map<string, number>()
  for (const settlement of settlementList)
    settledByAttribution.set(
      settlement.attribution_id,
      (settledByAttribution.get(settlement.attribution_id) || 0) + Number(settlement.amount),
    )
  // Prospects EOI et brouillons WhatsApp : rôles commerciaux/juridique/DAF
  // seulement, jamais la comptabilité seule.
  const commercialVisible = can(actor.role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  const campaignList = !commercialVisible ? [] : await tx
    .select()
    .from(launchCampaigns)
    .where(eq(launchCampaigns.tenant_id, t))
    .orderBy(desc(launchCampaigns.created_at))
    .limit(COMMERCIAL_LIMITS.campaigns)
  const eoiList = !commercialVisible ? [] : await tx
    .select()
    .from(eoiEntries)
    .where(eq(eoiEntries.tenant_id, t))
    .orderBy(asc(eoiEntries.queued_at), asc(eoiEntries.queue_seq))
    .limit(COMMERCIAL_LIMITS.eoiEntries)
  const ranks = new Map<string, number>()
  for (const campaign of campaignList)
    for (const [id, rank] of eoiRanks(eoiList.filter((e) => e.campaign_id === campaign.id)))
      ranks.set(id, rank)
  const showcaseList = !commercialVisible ? [] : await tx
    .select()
    .from(showcaseUnits)
    .where(eq(showcaseUnits.tenant_id, t))
    .orderBy(desc(showcaseUnits.updated_at))
    .limit(COMMERCIAL_LIMITS.showcaseUnits)
  const draftList = !commercialVisible ? [] : await tx
    .select()
    .from(whatsappDrafts)
    .where(eq(whatsappDrafts.tenant_id, t))
    .orderBy(desc(whatsappDrafts.created_at))
    .limit(COMMERCIAL_LIMITS.whatsappDrafts)
  const currentDay = today()
  return {
    flags,
    agencies: agencyList,
    allocations: allocationList.map((allocation) => ({
      ...allocation,
      derived: allocationDerivedStatus(allocation, currentDay),
    })),
    attributions: attributionList.map((attribution) => ({
      ...attribution,
      commission: commissionSummary({
        ratePct: attribution.commission_rate_pct,
        baseAmount: attribution.commission_base_amount,
        releasedAmount: releasedByDeal.get(attribution.deal_id) || '0',
        settledAmount: (settledByAttribution.get(attribution.id) || 0).toFixed(2),
      }),
    })),
    settlements: settlementList,
    campaigns: campaignList,
    eoiEntries: eoiQueueOrder(eoiList).map((entry) => ({
      ...entry,
      rank: ranks.get(entry.id) ?? null,
    })),
    showcaseUnits: showcaseList,
    whatsappDrafts: draftList,
  }
}
export type CommercialData = Awaited<ReturnType<typeof listCommercial>>

// --- Agences & allocations ---------------------------------------------------
export async function createAgency(
  tx: Tx,
  actor: Actor,
  input: { name: string; contact_name?: string | null; email?: string | null; phone?: string | null },
) {
  allow(actor.role, 'COMMERCIAL', 'DAF')
  await requireFlag(tx, actor, 'agency_allocations', 'Allocations agences')
  const email = optionalText(input.email, 'E-mail agence', 180)
  check(!email || normalizeEmail(email), 'E-mail agence invalide', 422)
  const [agency] = await tx
    .insert(agencies)
    .values({
      tenant_id: actor.tenant_id,
      name: text(input.name, 'Nom de l’agence', 2, 160),
      contact_name: optionalText(input.contact_name, 'Contact agence', 160),
      email: email ? normalizeEmail(email) : null,
      phone: optionalText(input.phone, 'Téléphone agence', 40),
      created_by: actor.id,
    })
    .returning()
  return agency
}
export async function archiveAgency(
  tx: Tx,
  actor: Actor,
  input: { agency_id: string; row_version: number },
) {
  allow(actor.role, 'COMMERCIAL', 'DAF')
  await requireFlag(tx, actor, 'agency_allocations', 'Allocations agences')
  const [updated] = await tx
    .update(agencies)
    .set({ status: 'ARCHIVED', archived_at: sql`now()`, updated_at: sql`now()` })
    .where(
      and(
        eq(agencies.tenant_id, actor.tenant_id),
        eq(agencies.id, input.agency_id),
        eq(agencies.status, 'ACTIVE'),
        eq(agencies.row_version, input.row_version),
      ),
    )
    .returning()
  check(updated, 'Agence introuvable, déjà archivée ou conflit de version', 409)
  return updated
}
// Allocation non bloquante : aucune écriture sur le lot, aucune exclusivité.
export async function createAllocation(
  tx: Tx,
  actor: Actor,
  input: { agency_id: string; unit_id: string; starts_at?: string | null; expires_at: string; body?: string | null },
) {
  allow(actor.role, 'COMMERCIAL', 'DAF')
  await requireFlag(tx, actor, 'agency_allocations', 'Allocations agences')
  const [agency] = await tx
    .select({ id: agencies.id, status: agencies.status })
    .from(agencies)
    .where(and(eq(agencies.tenant_id, actor.tenant_id), eq(agencies.id, input.agency_id)))
  check(agency && agency.status === 'ACTIVE', 'Agence introuvable ou archivée', 404)
  const [unit] = await tx
    .select({ id: units.id })
    .from(units)
    .where(and(eq(units.tenant_id, actor.tenant_id), eq(units.id, input.unit_id)))
  check(unit, 'Lot introuvable', 404)
  const starts_at = day(input.starts_at, 'Début d’allocation') || today()
  const expires_at = day(input.expires_at, 'Expiration d’allocation')
  check(expires_at && expires_at >= starts_at, 'Expiration avant le début d’allocation', 422)
  const [allocation] = await tx
    .insert(agencyAllocations)
    .values({
      tenant_id: actor.tenant_id,
      agency_id: input.agency_id,
      unit_id: input.unit_id,
      starts_at,
      expires_at,
      body: optionalText(input.body, 'Note d’allocation', 2000),
      created_by: actor.id,
    })
    .returning()
  return allocation
}
export async function cancelAllocation(
  tx: Tx,
  actor: Actor,
  input: { allocation_id: string; row_version: number; cancel_reason: string },
) {
  allow(actor.role, 'COMMERCIAL', 'DAF')
  await requireFlag(tx, actor, 'agency_allocations', 'Allocations agences')
  const [updated] = await tx
    .update(agencyAllocations)
    .set({
      status: 'CANCELLED',
      cancelled_at: sql`now()`,
      cancel_reason: text(input.cancel_reason, 'Motif d’annulation', 2, 500),
      updated_at: sql`now()`,
    })
    .where(
      and(
        eq(agencyAllocations.tenant_id, actor.tenant_id),
        eq(agencyAllocations.id, input.allocation_id),
        eq(agencyAllocations.status, 'ACTIVE'),
        eq(agencyAllocations.row_version, input.row_version),
      ),
    )
    .returning()
  check(updated, 'Allocation introuvable, déjà annulée ou conflit de version', 409)
  return updated
}

// Attribution unique par dossier : taux saisi une fois, base = prix convenu
// du dossier au moment de l'attribution, figés ensuite (garde base).
export async function createAttribution(
  tx: Tx,
  actor: Actor,
  input: { deal_id: string; agency_id: string; allocation_id?: string | null; commission_rate_pct: string },
) {
  allow(actor.role, 'DAF')
  await requireFlag(tx, actor, 'agency_allocations', 'Allocations agences')
  const [deal] = await tx
    .select({ id: deals.id, unit_id: deals.unit_id, agreed_price: deals.agreed_price, status: deals.status })
    .from(deals)
    .where(and(eq(deals.tenant_id, actor.tenant_id), eq(deals.id, input.deal_id)))
  check(deal && deal.status !== 'CANCELLED', 'Dossier introuvable ou résilié', 404)
  const [agency] = await tx
    .select({ id: agencies.id, status: agencies.status })
    .from(agencies)
    .where(and(eq(agencies.tenant_id, actor.tenant_id), eq(agencies.id, input.agency_id)))
  check(agency && agency.status === 'ACTIVE', 'Agence introuvable ou archivée', 404)
  if (input.allocation_id) {
    const [allocation] = await tx
      .select()
      .from(agencyAllocations)
      .where(
        and(
          eq(agencyAllocations.tenant_id, actor.tenant_id),
          eq(agencyAllocations.id, input.allocation_id),
        ),
      )
    check(
      allocation &&
        allocation.agency_id === input.agency_id &&
        allocation.unit_id === deal!.unit_id &&
        allocationDerivedStatus(allocation, today()).live,
      'Allocation hors de cette agence, de ce lot, expirée ou annulée',
      422,
    )
  }
  const [existing] = await tx
    .select({ id: dealAgencyAttributions.id })
    .from(dealAgencyAttributions)
    .where(
      and(
        eq(dealAgencyAttributions.tenant_id, actor.tenant_id),
        eq(dealAgencyAttributions.deal_id, input.deal_id),
      ),
    )
  check(!existing, 'Dossier déjà attribué : attribution unique, taux et base figés', 409)
  const [attribution] = await tx
    .insert(dealAgencyAttributions)
    .values({
      tenant_id: actor.tenant_id,
      deal_id: input.deal_id,
      agency_id: input.agency_id,
      allocation_id: input.allocation_id || null,
      commission_rate_pct: input.commission_rate_pct,
      commission_base_kind: 'RELEASED_RECEIPTS',
      commission_base_amount: deal!.agreed_price,
      created_by: actor.id,
    })
    .returning()
  return attribution
}

// Règlement append-only plafonné à l'acquis sur encaissé débloqué. La clé
// d'idempotence (en-tête client) rend la relance sans doublon ; le plafond
// est revérifié en base dans la même transaction.
export async function createSettlement(
  tx: Tx,
  actor: Actor,
  input: { attribution_id: string; amount: string; paid_at: string; reference: string; body?: string | null },
) {
  allow(actor.role, 'DAF', 'COMPTABLE')
  await requireFlag(tx, actor, 'agency_allocations', 'Allocations agences')
  return withIdempotency(tx, actor, 'agency.commission_settlement', undefined, { ...input }, async () => {
    const [attribution] = await tx
      .select()
      .from(dealAgencyAttributions)
      .where(
        and(
          eq(dealAgencyAttributions.tenant_id, actor.tenant_id),
          eq(dealAgencyAttributions.id, input.attribution_id),
        ),
      )
      .for('update')
    check(attribution, 'Attribution introuvable', 404)
    const [releasedRow] = await tx
      .select({
        released: sql<string>`coalesce(sum(${payments.amount}) filter (where ${payments.is_released}),0)::text`,
      })
      .from(payments)
      .where(and(eq(payments.tenant_id, actor.tenant_id), eq(payments.deal_id, attribution!.deal_id)))
    const [settledRow] = await tx
      .select({
        settled: sql<string>`coalesce(sum(${agencyCommissionSettlements.amount}),0)::text`,
      })
      .from(agencyCommissionSettlements)
      .where(
        and(
          eq(agencyCommissionSettlements.tenant_id, actor.tenant_id),
          eq(agencyCommissionSettlements.attribution_id, attribution!.id),
        ),
      )
    const summary = commissionSummary({
      ratePct: attribution!.commission_rate_pct,
      baseAmount: attribution!.commission_base_amount,
      releasedAmount: releasedRow?.released || '0',
      settledAmount: settledRow?.settled || '0',
    })
    check(
      settlementAllowed(input.amount, summary),
      `Règlement refusé : reste acquis sur encaissé débloqué ${summary.remaining} DH (acquis ${summary.earned} DH, déjà réglé ${summary.settled} DH)`,
      409,
    )
    const paid_at = day(input.paid_at, 'Date de règlement')
    check(paid_at && paid_at <= today(), 'Date de règlement future interdite', 422)
    const [settlement] = await tx
      .insert(agencyCommissionSettlements)
      .values({
        tenant_id: actor.tenant_id,
        attribution_id: attribution!.id,
        agency_id: attribution!.agency_id,
        amount: input.amount,
        paid_at,
        reference: text(input.reference, 'Référence du règlement', 1, 120),
        body: optionalText(input.body, 'Note de règlement', 2000),
        created_by: actor.id,
      })
      .returning()
    return { id: settlement.id, remaining: summary.remaining }
  })
}

// --- File EOI -----------------------------------------------------------------
export async function createCampaign(
  tx: Tx,
  actor: Actor,
  input: { name: string; project_id?: string | null; opens_at?: string | null; closes_at?: string | null; body?: string | null },
) {
  allow(actor.role, 'COMMERCIAL', 'DAF')
  await requireFlag(tx, actor, 'launch_eoi', 'File EOI')
  if (input.project_id) {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.tenant_id, actor.tenant_id), eq(projects.id, input.project_id)))
    check(project, 'Programme introuvable', 404)
  }
  const opens_at = input.opens_at || null
  const closes_at = input.closes_at || null
  check(
    (!opens_at || !Number.isNaN(Date.parse(opens_at))) &&
      (!closes_at || !Number.isNaN(Date.parse(closes_at))) &&
      (!opens_at || !closes_at || closes_at > opens_at),
    'Fenêtre de campagne invalide',
    422,
  )
  const [campaign] = await tx
    .insert(launchCampaigns)
    .values({
      tenant_id: actor.tenant_id,
      project_id: input.project_id || null,
      name: text(input.name, 'Nom de campagne', 2, 160),
      opens_at,
      closes_at,
      body: optionalText(input.body, 'Note de campagne', 2000),
      created_by: actor.id,
    })
    .returning()
  return campaign
}
export async function transitionCampaign(
  tx: Tx,
  actor: Actor,
  input: { campaign_id: string; row_version: number; status: CampaignStatus },
) {
  allow(actor.role, 'COMMERCIAL', 'DAF')
  await requireFlag(tx, actor, 'launch_eoi', 'File EOI')
  const [campaign] = await tx
    .select()
    .from(launchCampaigns)
    .where(and(eq(launchCampaigns.tenant_id, actor.tenant_id), eq(launchCampaigns.id, input.campaign_id)))
  check(campaign, 'Campagne introuvable', 404)
  check(
    canTransitionCampaign(campaign!.status as CampaignStatus, input.status),
    `Transition campagne interdite : ${campaign!.status} -> ${input.status}`,
    409,
  )
  const [updated] = await tx
    .update(launchCampaigns)
    .set({ status: input.status, updated_at: sql`now()` })
    .where(
      and(
        eq(launchCampaigns.tenant_id, actor.tenant_id),
        eq(launchCampaigns.id, campaign!.id),
        eq(launchCampaigns.row_version, input.row_version),
      ),
    )
    .returning()
  check(updated, 'Conflit de version : recharger la campagne', 409)
  return updated
}
// Inscription en file : horodatage serveur, anti-doublon par empreinte de
// contact, aucun acompte/droit/réservation — ni option ni dossier créés.
export async function createEoiEntry(
  tx: Tx,
  actor: Actor,
  input: {
    campaign_id: string
    full_name: string
    phone?: string | null
    email?: string | null
    client_id?: string | null
    unit_id?: string | null
    body?: string | null
  },
) {
  allow(actor.role, 'COMMERCIAL', 'DAF')
  await requireFlag(tx, actor, 'launch_eoi', 'File EOI')
  return withIdempotency(tx, actor, 'eoi.entry', undefined, { ...input }, async () => {
    const [campaign] = await tx
      .select()
      .from(launchCampaigns)
      .where(and(eq(launchCampaigns.tenant_id, actor.tenant_id), eq(launchCampaigns.id, input.campaign_id)))
      .for('share')
    check(campaign, 'Campagne introuvable', 404)
    const now = Date.now()
    check(
      campaign!.status === 'OPEN' &&
        (!campaign!.opens_at || Date.parse(campaign!.opens_at) <= now) &&
        (!campaign!.closes_at || Date.parse(campaign!.closes_at) > now),
      'Campagne non ouverte aux inscriptions EOI',
      409,
    )
    if (input.client_id) {
      const [client] = await tx
        .select({ id: clients.id, anonymized_at: clients.anonymized_at })
        .from(clients)
        .where(and(eq(clients.tenant_id, actor.tenant_id), eq(clients.id, input.client_id)))
      check(client && !client.anonymized_at, 'Acquéreur introuvable ou anonymisé', 404)
    }
    if (input.unit_id) {
      const [unit] = await tx
        .select({ id: units.id, project_id: units.project_id })
        .from(units)
        .where(and(eq(units.tenant_id, actor.tenant_id), eq(units.id, input.unit_id)))
      check(
        unit && (!campaign!.project_id || unit.project_id === campaign!.project_id),
        'Lot introuvable ou hors du programme de la campagne',
        422,
      )
    }
    const phone = normalizePhone(input.phone)
    const email = normalizeEmail(input.email)
    const key = eoiContactKey({ phone: input.phone, email: input.email })
    check(key, 'Téléphone ou e-mail valide requis pour la file EOI', 422)
    const contact_hash = createHash('sha256').update(key).digest('hex')
    const [duplicate] = await tx
      .select({ id: eoiEntries.id, queued_at: eoiEntries.queued_at })
      .from(eoiEntries)
      .where(
        and(
          eq(eoiEntries.tenant_id, actor.tenant_id),
          eq(eoiEntries.campaign_id, input.campaign_id),
          eq(eoiEntries.contact_hash, contact_hash),
          sql`${eoiEntries.status} IN ('QUEUED','CONTACTED')`,
        ),
      )
    check(!duplicate, 'Contact déjà en file sur cette campagne (anti-doublon EOI)', 409)
    const [entry] = await tx
      .insert(eoiEntries)
      .values({
        tenant_id: actor.tenant_id,
        campaign_id: input.campaign_id,
        client_id: input.client_id || null,
        unit_id: input.unit_id || null,
        full_name: text(input.full_name, 'Nom du prospect', 2, 160),
        phone: phone || null,
        email: email || null,
        contact_hash,
        body: optionalText(input.body, 'Note EOI', 2000),
        created_by: actor.id,
      })
      .returning()
    return { id: entry.id, queued_at: entry.queued_at }
  })
}
export async function transitionEoiEntry(
  tx: Tx,
  actor: Actor,
  input: { eoi_id: string; row_version: number; status: EoiStatus },
) {
  allow(actor.role, 'COMMERCIAL', 'DAF')
  await requireFlag(tx, actor, 'launch_eoi', 'File EOI')
  const [entry] = await tx
    .select()
    .from(eoiEntries)
    .where(and(eq(eoiEntries.tenant_id, actor.tenant_id), eq(eoiEntries.id, input.eoi_id)))
  check(entry, 'Inscription EOI introuvable', 404)
  check(
    canTransitionEoi(entry!.status as EoiStatus, input.status),
    `Transition EOI interdite : ${entry!.status} -> ${input.status}`,
    409,
  )
  const decided = input.status === 'WITHDRAWN' || input.status === 'CLOSED'
  const [updated] = await tx
    .update(eoiEntries)
    .set({
      status: input.status,
      decided_at: decided ? sql`now()` : null,
      updated_at: sql`now()`,
    })
    .where(
      and(
        eq(eoiEntries.tenant_id, actor.tenant_id),
        eq(eoiEntries.id, entry!.id),
        eq(eoiEntries.row_version, input.row_version),
      ),
    )
    .returning()
  check(updated, 'Conflit de version : recharger l’inscription EOI', 409)
  return updated
}

// --- Vitrine publique ----------------------------------------------------------
// Opt-in par lot (en plus du drapeau société) ; prix seulement si opt-in prix.
export async function setShowcaseUnit(
  tx: Tx,
  actor: Actor,
  input: { unit_id: string; is_published: boolean; publish_price: boolean; public_label?: string | null },
) {
  allow(actor.role, 'COMMERCIAL', 'DAF')
  await requireFlag(tx, actor, 'public_showcase', 'Vitrine publique')
  check(!input.publish_price || input.is_published, 'Prix publiable seulement si le lot est publié', 422)
  const [unit] = await tx
    .select({ id: units.id })
    .from(units)
    .where(and(eq(units.tenant_id, actor.tenant_id), eq(units.id, input.unit_id)))
  check(unit, 'Lot introuvable', 404)
  const [row] = await tx
    .insert(showcaseUnits)
    .values({
      tenant_id: actor.tenant_id,
      unit_id: input.unit_id,
      is_published: input.is_published,
      publish_price: input.publish_price,
      public_label: optionalText(input.public_label, 'Libellé public', 160),
      published_at: input.is_published ? new Date().toISOString() : null,
      created_by: actor.id,
    })
    .onConflictDoUpdate({
      target: [showcaseUnits.tenant_id, showcaseUnits.unit_id],
      set: {
        is_published: input.is_published,
        publish_price: input.publish_price,
        public_label: optionalText(input.public_label, 'Libellé public', 160),
        published_at: input.is_published ? sql`coalesce(${showcaseUnits.published_at}, now())` : null,
        updated_at: sql`now()`,
      },
    })
    .returning()
  return row
}

// Lecture publique par slug : slug inconnu, vitrine fermée ou slug invalide
// donnent exactement la même réponse 404, sans révéler l'existence d'une
// société. Projection liste blanche : aucun TF, client ou UUID ne sort.
export async function publicShowcase(slug: string) {
  check(validShowcaseSlug(slug), 'Vitrine introuvable', 404)
  return db().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.showcase_slug',${slug},true)`)
    const [settings] = await tx
      .select({ tenant_id: businessSettings.tenant_id })
      .from(businessSettings)
      .where(
        and(
          eq(businessSettings.public_showcase, true),
          eq(businessSettings.public_showcase_slug, slug),
        ),
      )
    check(settings, 'Vitrine introuvable', 404)
    await context(tx, settings!.tenant_id)
    const [company] = await tx
      .select({ name: tenants.name })
      .from(tenants)
      .where(eq(tenants.id, settings!.tenant_id))
    const rows = await tx
      .select({
        lot_code: units.lot_code,
        kind: units.kind,
        area: units.area,
        status: units.status,
        base_price: units.base_price,
        project_name: projects.name,
        project_city: projects.city,
        is_published: showcaseUnits.is_published,
        publish_price: showcaseUnits.publish_price,
        public_label: showcaseUnits.public_label,
      })
      .from(showcaseUnits)
      .innerJoin(
        units,
        and(eq(units.tenant_id, showcaseUnits.tenant_id), eq(units.id, showcaseUnits.unit_id)),
      )
      .innerJoin(
        projects,
        and(eq(projects.tenant_id, units.tenant_id), eq(projects.id, units.project_id)),
      )
      .where(
        and(
          eq(showcaseUnits.tenant_id, settings!.tenant_id),
          eq(showcaseUnits.is_published, true),
          sql`${projects.archived_at} IS NULL`,
        ),
      )
      .orderBy(asc(projects.name), asc(units.lot_code))
      .limit(COMMERCIAL_LIMITS.showcaseUnits)
    return {
      company: company?.name || '',
      slug,
      notice:
        'Informations non contractuelles, publiées par la société sous sa responsabilité. Elles ne remplacent pas un notaire, un expert-comptable ni un conseil juridique.',
      units: rows
        .map((row) => publicShowcaseUnit(row))
        .filter((unit): unit is NonNullable<typeof unit> => !!unit),
    }
  })
}

// --- Brouillons WhatsApp consentis ---------------------------------------------
// Dernier consentement WHATSAPP du client : accordé requis, retrait = refus.
export async function latestWhatsappConsent(tx: Tx, tenant_id: string, client_id: string) {
  const [consent] = await tx
    .select()
    .from(privacyConsents)
    .where(
      and(
        eq(privacyConsents.tenant_id, tenant_id),
        eq(privacyConsents.client_id, client_id),
        eq(privacyConsents.purpose, 'WHATSAPP'),
      ),
    )
    .orderBy(desc(privacyConsents.created_at), desc(privacyConsents.id))
    .limit(1)
  return consent
}
export async function createWhatsappDraft(
  tx: Tx,
  actor: Actor,
  input: { client_id: string; deal_id?: string | null; body: string },
) {
  allow(actor.role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  await requireFlag(tx, actor, 'whatsapp_drafts', 'Brouillons WhatsApp')
  const error = whatsappDraftError(input.body)
  check(!error, error || 'Brouillon invalide', 422)
  const [client] = await tx
    .select({ id: clients.id, phone: clients.phone, anonymized_at: clients.anonymized_at })
    .from(clients)
    .where(and(eq(clients.tenant_id, actor.tenant_id), eq(clients.id, input.client_id)))
  check(client && !client.anonymized_at, 'Acquéreur introuvable ou anonymisé', 404)
  check(client!.phone && normalizePhone(client!.phone), 'Téléphone acquéreur manquant ou invalide', 422)
  if (input.deal_id) {
    const [deal] = await tx
      .select({ id: deals.id, client_id: deals.client_id })
      .from(deals)
      .where(and(eq(deals.tenant_id, actor.tenant_id), eq(deals.id, input.deal_id)))
    check(deal && deal.client_id === input.client_id, 'Dossier hors de cet acquéreur', 422)
  }
  const consent = await latestWhatsappConsent(tx, actor.tenant_id, input.client_id)
  check(
    consent && consent.status === 'GRANTED',
    'Consentement WHATSAPP absent ou retiré : brouillon refusé',
    409,
  )
  const [draft] = await tx
    .insert(whatsappDrafts)
    .values({
      tenant_id: actor.tenant_id,
      client_id: input.client_id,
      deal_id: input.deal_id || null,
      recipient_phone: client!.phone!,
      body: input.body.trim(),
      consent_purpose: 'WHATSAPP',
      consent_recorded_at: consent!.created_at,
      provider: null,
      sent_at: null,
      created_by: actor.id,
    })
    .returning()
  return draft
}
export async function discardWhatsappDraft(
  tx: Tx,
  actor: Actor,
  input: { draft_id: string; row_version: number; discard_reason: string },
) {
  allow(actor.role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  await requireFlag(tx, actor, 'whatsapp_drafts', 'Brouillons WhatsApp')
  const [updated] = await tx
    .update(whatsappDrafts)
    .set({
      status: 'DISCARDED',
      discarded_at: sql`now()`,
      discard_reason: text(input.discard_reason, 'Motif d’abandon', 2, 500),
      updated_at: sql`now()`,
    })
    .where(
      and(
        eq(whatsappDrafts.tenant_id, actor.tenant_id),
        eq(whatsappDrafts.id, input.draft_id),
        eq(whatsappDrafts.status, 'DRAFT'),
        eq(whatsappDrafts.row_version, input.row_version),
      ),
    )
    .returning()
  check(updated, 'Brouillon introuvable, déjà abandonné ou conflit de version', 409)
  return updated
}
