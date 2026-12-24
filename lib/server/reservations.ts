import { and, asc, eq, inArray, isNull, lte, sql } from 'drizzle-orm'
import {
  acts,
  businessSettings,
  clients,
  deals,
  notaries,
  preparedNotifications,
  projects,
  reservationOptions,
  units,
  waitlistEntries,
} from '../../db/schema'
import { check, dateFR, defaultSettings, label, receipt, renderTemplate, today } from '../shared'
import type { Tx } from './db'

export type Settings = typeof defaultSettings & { id?: string }

// Sérialise expiration/proposition et les actions d'option d'une même société :
// deux requêtes concurrentes ne peuvent ni expirer deux fois ni proposer le
// même lot à deux candidats (les index partiels restent le garde-fou final).
export async function lockReservations(tx: Tx, tenant_id: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'oro-reservations:' + tenant_id}))`)
}

export async function getSettings(tx: Tx, tenant_id: string): Promise<Settings> {
  const [row] = await tx.select().from(businessSettings).where(eq(businessSettings.tenant_id, tenant_id))
  if (!row) return { ...defaultSettings }
  const { id, tenant_id: _t, updated_at: _u, updated_by: _b, ...values } = row
  return { id, ...values }
}

const iso = (d: Date) => d.toISOString()
const plusDays = (d: Date, days: number) => new Date(d.getTime() + days * 86400000)

// Un lot est librement réservable s'il est disponible, sans dossier en cours
// et sans option active. La liste d'attente, elle, rend le lot non libre
// pour un nouvel arrivant même quand il vient de se libérer.
export async function unitFree(tx: Tx, tenant_id: string, unit_id: string) {
  const [unit] = await tx
    .select()
    .from(units)
    .where(and(eq(units.tenant_id, tenant_id), eq(units.id, unit_id)))
    .for('update')
  if (!unit || unit.status !== 'AVAILABLE') return { unit, free: false }
  const [deal] = await tx
    .select({ id: deals.id })
    .from(deals)
    .where(
      and(
        eq(deals.tenant_id, tenant_id),
        eq(deals.unit_id, unit_id),
        inArray(deals.status, ['DRAFT', 'ACTIVE']),
      ),
    )
  const [option] = await tx
    .select({ id: reservationOptions.id })
    .from(reservationOptions)
    .where(
      and(
        eq(reservationOptions.tenant_id, tenant_id),
        eq(reservationOptions.unit_id, unit_id),
        eq(reservationOptions.status, 'ACTIVE'),
      ),
    )
  return { unit, free: !deal && !option }
}

// Propose le lot au premier candidat en attente si le lot est libre et
// qu'aucune proposition n'est déjà en cours. Retourne l'inscription proposée.
export async function promoteWaitlist(
  tx: Tx,
  tenant_id: string,
  unit_id: string,
  settings: Settings,
  now = new Date(),
) {
  const [offered] = await tx
    .select({ id: waitlistEntries.id })
    .from(waitlistEntries)
    .where(
      and(
        eq(waitlistEntries.tenant_id, tenant_id),
        eq(waitlistEntries.unit_id, unit_id),
        eq(waitlistEntries.status, 'OFFERED'),
      ),
    )
  if (offered) return null
  const { free } = await unitFree(tx, tenant_id, unit_id)
  if (!free) return null
  const [next] = await tx
    .select()
    .from(waitlistEntries)
    .where(
      and(
        eq(waitlistEntries.tenant_id, tenant_id),
        eq(waitlistEntries.unit_id, unit_id),
        eq(waitlistEntries.status, 'WAITING'),
      ),
    )
    .orderBy(asc(waitlistEntries.created_at), asc(waitlistEntries.id))
    .for('update')
  if (!next) return null
  const [entry] = await tx
    .update(waitlistEntries)
    .set({
      status: 'OFFERED',
      offered_at: iso(now),
      offer_expires_at: iso(plusDays(now, settings.waitlist_offer_days)),
      updated_at: iso(now),
    })
    .where(and(eq(waitlistEntries.id, next.id), eq(waitlistEntries.status, 'WAITING')))
    .returning()
  return entry ?? null
}

// Expiration automatique : appelée à chaque lecture du snapshot et avant
// chaque action d'option/dossier, dans la transaction de l'appelant. Aucune
// tâche externe n'est requise ; un lot libéré est proposé au candidat suivant
// dans la même transaction. `now` est injectable pour les tests.
export async function sweepReservations(tx: Tx, tenant_id: string, now = new Date()) {
  await lockReservations(tx, tenant_id)
  const settings = await getSettings(tx, tenant_id)
  const stamp = iso(now)
  const expiredOffers = await tx
    .update(waitlistEntries)
    .set({ status: 'EXPIRED', decided_at: stamp, updated_at: stamp })
    .where(
      and(
        eq(waitlistEntries.tenant_id, tenant_id),
        eq(waitlistEntries.status, 'OFFERED'),
        lte(waitlistEntries.offer_expires_at, stamp),
      ),
    )
    .returning({ unit_id: waitlistEntries.unit_id })
  const expiredOptions = await tx
    .update(reservationOptions)
    .set({ status: 'EXPIRED', decided_at: stamp, updated_at: stamp })
    .where(
      and(
        eq(reservationOptions.tenant_id, tenant_id),
        eq(reservationOptions.status, 'ACTIVE'),
        lte(reservationOptions.expires_at, stamp),
      ),
    )
    .returning({ unit_id: reservationOptions.unit_id })
  // Lots à (re)proposer : ceux libérés ci-dessus, plus tout lot libre ayant
  // une file en attente (ex. dossier résilié validé depuis la dernière lecture).
  const waiting = await tx
    .selectDistinct({ unit_id: waitlistEntries.unit_id })
    .from(waitlistEntries)
    .where(and(eq(waitlistEntries.tenant_id, tenant_id), eq(waitlistEntries.status, 'WAITING')))
  const offered = []
  for (const { unit_id } of waiting) {
    const entry = await promoteWaitlist(tx, tenant_id, unit_id, settings, now)
    if (entry) offered.push(entry)
  }
  return {
    settings,
    expiredOptions: expiredOptions.length,
    expiredOffers: expiredOffers.length,
    offered: offered.length,
  }
}

// --- Relances notaire préparées -------------------------------------------
// Préparation et journal uniquement : aucun envoi externe, même si un
// fournisseur est un jour configuré dans l'environnement. L'intégration
// d'envoi fera l'objet d'un lot séparé avec ses propres garde-fous.

async function reminderContext(tx: Tx, tenant_id: string, act_id: string) {
  const [row] = await tx
    .select({
      act: acts,
      deal: deals,
      unit: units,
      project: projects,
      notary: notaries,
      client: clients,
    })
    .from(acts)
    .innerJoin(deals, and(eq(deals.tenant_id, tenant_id), eq(deals.id, acts.deal_id)))
    .innerJoin(units, and(eq(units.tenant_id, tenant_id), eq(units.id, deals.unit_id)))
    .innerJoin(projects, and(eq(projects.tenant_id, tenant_id), eq(projects.id, units.project_id)))
    .innerJoin(notaries, and(eq(notaries.tenant_id, tenant_id), eq(notaries.id, deals.notary_id)))
    .innerJoin(clients, and(eq(clients.tenant_id, tenant_id), eq(clients.id, deals.client_id)))
    .where(and(eq(acts.tenant_id, tenant_id), eq(acts.id, act_id)))
  return row
}

export async function prepareNotaryReminder(
  tx: Tx,
  actor: { id: string; tenant_id: string },
  act_id: string,
  settings?: Settings,
) {
  const rules = settings ?? (await getSettings(tx, actor.tenant_id))
  const ctx = await reminderContext(tx, actor.tenant_id, act_id)
  check(ctx, 'Acte introuvable', 409)
  check(
    !ctx.act.received_at && !ctx.act.validated_at && !ctx.act.superseded_at,
    'Acte déjà reçu ou traité : relance sans objet',
    409,
  )
  check(!['CLOSED', 'CANCELLED'].includes(ctx.deal.status), 'Dossier terminé', 409)
  const { age } = receipt(ctx.act, today(), rules.notary_reminder_days)
  const cycle = ctx.act.reminded_at || ctx.act.sent_at
  const dedupe_key = `notary:${ctx.act.id}:${cycle}:${rules.notary_reminder_days}`
  const values = {
    notaire: ctx.notary.name,
    lot: ctx.unit.lot_code,
    projet: ctx.project.name,
    acte: label(ctx.act.act_type),
    acquereur: ctx.client.name,
    envoi: dateFR(cycle),
    jours: age,
  }
  const [created] = await tx
    .insert(preparedNotifications)
    .values({
      tenant_id: actor.tenant_id,
      kind: 'NOTARY_REMINDER',
      channel: 'EMAIL',
      recipient_name: ctx.notary.name,
      recipient_email: ctx.notary.email,
      recipient_phone: ctx.notary.phone,
      subject: renderTemplate(rules.notary_reminder_subject, values),
      body: renderTemplate(rules.notary_reminder_template, values),
      notary_id: ctx.notary.id,
      deal_id: ctx.deal.id,
      act_id: ctx.act.id,
      dedupe_key,
      due_at: today(),
      prepared_by: actor.id,
    })
    .onConflictDoNothing({
      target: [preparedNotifications.tenant_id, preparedNotifications.dedupe_key],
      where: sql`status='PREPARED'`,
    })
    .returning()
  if (created) return { id: created.id, created: true }
  const [existing] = await tx
    .select({ id: preparedNotifications.id })
    .from(preparedNotifications)
    .where(
      and(
        eq(preparedNotifications.tenant_id, actor.tenant_id),
        eq(preparedNotifications.dedupe_key, dedupe_key),
        eq(preparedNotifications.status, 'PREPARED'),
      ),
    )
  return { id: existing?.id, created: false }
}

// Prépare en lot les relances dues : actes en cours non reçus dont l'attente
// dépasse le seuil paramétré, sans relance déjà préparée pour ce cycle.
export async function prepareDueNotaryReminders(tx: Tx, actor: { id: string; tenant_id: string }) {
  const settings = await getSettings(tx, actor.tenant_id)
  const pending = await tx
    .select()
    .from(acts)
    .where(
      and(
        eq(acts.tenant_id, actor.tenant_id),
        isNull(acts.received_at),
        isNull(acts.validated_at),
        isNull(acts.superseded_at),
      ),
    )
  let prepared = 0,
    already = 0,
    due = 0
  for (const act of pending) {
    if (!receipt(act, today(), settings.notary_reminder_days).late) continue
    due++
    const result = await prepareNotaryReminder(tx, actor, act.id, settings)
    if (result.created) prepared++
    else already++
  }
  return { due, prepared, already, threshold: settings.notary_reminder_days }
}
