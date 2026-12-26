import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import {
  businessSettings,
  clients,
  dealInstallments,
  deals,
  fundCalls,
  idempotencyKeys,
  payments,
  prenotations,
  projects,
  units,
  vefaProfileLines,
  vefaProfiles,
} from '../../db/schema'
import { asCents, check, today } from '../shared'
import {
  fundCallDerivedStatus,
  installmentDerivedStatus,
  paidPercent,
  parseReminderCadence,
  reminderState,
  scheduleAmounts,
  stableStringify,
} from '../vefa'
import { allocateCover } from '../cheques'
import { liveCheques } from './collections'
import type { Tx } from './db'

// Sérialise génération d'échéanciers et émission d'appels d'une même société
// (références d'appels uniques, pas de double émission concurrente).
export async function lockVefa(tx: Tx, tenant_id: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'oro-vefa:' + tenant_id}))`)
}

// ---------------------------------------------------------------------------
// Lot A P1 (1.10.0) — idempotence. Clé optionnelle transmise par l'en-tête
// HTTP Idempotency-Key (voir app/api/actions/route.ts) ou en paramètre direct
// par les appelants serveur/tests. Même clé + même contenu = résultat rejoué,
// 0 doublon ; même clé + contenu différent = 409. La clé, l'effet et le
// résultat vivent dans la même transaction : un échec annule tout, la relance
// repart proprement. Sans clé, comportement historique inchangé.
// ---------------------------------------------------------------------------
const idempotencyKeyContext = new AsyncLocalStorage<string | undefined>()

export function withIdempotencyKeyContext<T>(key: string | undefined, run: () => T): T {
  return idempotencyKeyContext.run(key, run)
}

export type Idempotent<T> = T & { idempotent_replay?: boolean }

export async function withIdempotency<T extends Record<string, unknown>>(
  tx: Tx,
  actor: { id: string; tenant_id: string },
  operation: string,
  key: string | undefined,
  payload: Record<string, unknown>,
  run: () => Promise<T>,
): Promise<Idempotent<T>> {
  const effective = key ?? idempotencyKeyContext.getStore()
  if (!effective) return run()
  check(
    effective.length >= 8 && effective.length <= 200,
    "Clé d'idempotence invalide : 8 à 200 caractères",
    422,
  )
  const payload_hash = createHash('sha256').update(stableStringify(payload)).digest('hex')
  // Sérialise les relances concurrentes de la même clé dans la société ;
  // l'unicité (tenant, opération, clé) reste le garde-fou final.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${'oro-idempotency:' + actor.tenant_id + ':' + operation + ':' + effective}))`,
  )
  const [existing] = await tx
    .select()
    .from(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.tenant_id, actor.tenant_id),
        eq(idempotencyKeys.operation, operation),
        eq(idempotencyKeys.idempotency_key, effective),
      ),
    )
  if (existing) {
    check(
      existing.payload_hash === payload_hash,
      "Clé d'idempotence déjà utilisée avec un contenu différent",
      409,
    )
    check(
      existing.status === 'COMPLETED' && existing.result,
      "Opération déjà en cours pour cette clé d'idempotence",
      409,
    )
    return { ...(existing.result as T), idempotent_replay: true }
  }
  const [row] = await tx
    .insert(idempotencyKeys)
    .values({
      tenant_id: actor.tenant_id,
      operation,
      idempotency_key: effective,
      payload_hash,
      actor_id: actor.id,
    })
    .returning({ id: idempotencyKeys.id })
  const result = await run()
  await tx
    .update(idempotencyKeys)
    .set({ status: 'COMPLETED', result, updated_at: sql`now()` })
    .where(eq(idempotencyKeys.id, row.id))
  return result
}

export type ResolvedProfile = {
  profile: typeof vefaProfiles.$inferSelect
  lines: (typeof vefaProfileLines.$inferSelect)[]
}

// Profil applicable : celui du programme s'il est actif, sinon celui de la
// société. Aucun pourcentage de repli en dur : sans profil actif, pas
// d'échéancier générable, seulement une alerte.
export async function resolveProfile(
  tx: Tx,
  tenant_id: string,
  project_id: string,
): Promise<ResolvedProfile | null> {
  const [own] = await tx
    .select()
    .from(vefaProfiles)
    .where(
      and(
        eq(vefaProfiles.tenant_id, tenant_id),
        eq(vefaProfiles.project_id, project_id),
        eq(vefaProfiles.status, 'ACTIVE'),
      ),
    )
  const [fallback] = own
    ? [undefined]
    : await tx
        .select()
        .from(vefaProfiles)
        .where(
          and(
            eq(vefaProfiles.tenant_id, tenant_id),
            isNull(vefaProfiles.project_id),
            eq(vefaProfiles.status, 'ACTIVE'),
          ),
        )
  const profile = own || fallback
  if (!profile) return null
  const lines = await tx
    .select()
    .from(vefaProfileLines)
    .where(
      and(
        eq(vefaProfileLines.tenant_id, tenant_id),
        eq(vefaProfileLines.profile_id, profile.id),
        eq(vefaProfileLines.is_active, true),
      ),
    )
    .orderBy(asc(vefaProfileLines.sort_order))
  return { profile, lines }
}

export async function dealContext(tx: Tx, tenant_id: string, deal_id: string) {
  const [row] = await tx
    .select({ deal: deals, unit: units, project: projects, client: clients })
    .from(deals)
    .innerJoin(units, and(eq(units.tenant_id, tenant_id), eq(units.id, deals.unit_id)))
    .innerJoin(projects, and(eq(projects.tenant_id, tenant_id), eq(projects.id, units.project_id)))
    .innerJoin(clients, and(eq(clients.tenant_id, tenant_id), eq(clients.id, deals.client_id)))
    .where(and(eq(deals.tenant_id, tenant_id), eq(deals.id, deal_id)))
  return row
}

export async function paidCents(tx: Tx, tenant_id: string, deal_id: string) {
  const rows = await tx
    .select({ amount: payments.amount })
    .from(payments)
    .where(and(eq(payments.tenant_id, tenant_id), eq(payments.deal_id, deal_id)))
  return rows.reduce((s, p) => s + asCents(p.amount), 0)
}

// Échéances courantes d'un dossier (dernière génération non annulée),
// enrichies de l'imputation FIFO des paiements puis des chèques/effets
// vivants (lot 4) : le reste net évite tout double appel.
export async function currentInstallments(tx: Tx, tenant_id: string, deal_id: string) {
  const rows = await tx
    .select()
    .from(dealInstallments)
    .where(and(eq(dealInstallments.tenant_id, tenant_id), eq(dealInstallments.deal_id, deal_id)))
    .orderBy(desc(dealInstallments.generation), asc(dealInstallments.sort_order))
  const live = rows.filter((r) => r.status !== 'CANCELLED')
  const generation = live[0]?.generation
  const current = live.filter((r) => r.generation === generation)
  const paid = await paidCents(tx, tenant_id, deal_id)
  const instruments = await liveCheques(tx, tenant_id, deal_id)
  const day = today()
  return {
    generation: generation ?? 0,
    installments: allocateCover(current, paid, instruments).map((inst) => ({
      ...inst,
      derived: installmentDerivedStatus(
        {
          status: inst.status,
          due_at: inst.due_at,
          amount_cents: asCents(inst.amount),
          remaining_cents: inst.remaining_cents,
        },
        day,
      ),
    })),
    paid_cents: paid,
  }
}

// Génère (ou régénère) l'échéancier d'un dossier depuis le profil résolu.
// Régénération refusée dès qu'un appel est émis : l'historique des appels
// ne se réécrit pas, on annule l'appel d'abord si c'est l'intention.
export async function generateSchedule(
  tx: Tx,
  actor: { id: string; tenant_id: string },
  deal_id: string,
  idempotency_key?: string,
) {
  return withIdempotency(tx, actor, 'vefa.generate_schedule', idempotency_key, { deal_id }, () =>
    generateScheduleOnce(tx, actor, deal_id),
  )
}

async function generateScheduleOnce(tx: Tx, actor: { id: string; tenant_id: string }, deal_id: string) {
  await lockVefa(tx, actor.tenant_id)
  const ctx = await dealContext(tx, actor.tenant_id, deal_id)
  check(ctx, 'Dossier introuvable', 409)
  check(['DRAFT', 'ACTIVE'].includes(ctx.deal.status), 'Dossier terminé : échéancier non générable', 409)
  const resolved = await resolveProfile(tx, actor.tenant_id, ctx.project.id)
  check(
    resolved,
    'Aucun profil VEFA actif pour ce programme ni pour la société : créez-en un dans Paramètres → VEFA',
    422,
  )
  const { generation, installments } = await currentInstallments(tx, actor.tenant_id, deal_id)
  check(
    !installments.some((i) => i.status === 'CALLED'),
    'Un appel de fonds est déjà émis sur cet échéancier : annulez-le avant de régénérer',
    409,
  )
  const amounts = scheduleAmounts(asCents(ctx.deal.agreed_price), resolved!.lines)
  for (const inst of installments)
    await tx
      .update(dealInstallments)
      .set({ status: 'CANCELLED', updated_at: sql`now()` })
      .where(eq(dealInstallments.id, inst.id))
  const next = generation + 1
  for (const [i, line] of resolved!.lines.entries())
    await tx.insert(dealInstallments).values({
      tenant_id: actor.tenant_id,
      deal_id,
      profile_id: resolved!.profile.id,
      generation: next,
      sort_order: line.sort_order,
      milestone_key: line.milestone_key,
      label: line.label,
      trigger_type: line.trigger_type,
      percent: line.percent,
      amount: (amounts[i] / 100).toFixed(2),
      created_by: actor.id,
    })
  return {
    id: deal_id,
    generation: next,
    count: resolved!.lines.length,
    profile: resolved!.profile.name,
  }
}

async function nextCallReference(tx: Tx, tenant_id: string, issued_at: string) {
  const year = issued_at.slice(0, 4)
  const rows = await tx
    .select({ reference: fundCalls.reference })
    .from(fundCalls)
    .where(
      and(eq(fundCalls.tenant_id, tenant_id), sql`${fundCalls.reference} LIKE ${'AF-' + year + '-%'}`),
    )
  const max = rows.reduce((m, r) => Math.max(m, Number(r.reference.split('-').pop()) || 0), 0)
  return `AF-${year}-${String(max + 1).padStart(4, '0')}`
}

const plusDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10)

// Émet l'appel de fonds d'une échéance : montant = reste non couvert par les
// paiements et chèques vivants imputés, échéance = émission + délai paramétré.
// Journal interne uniquement, aucun envoi externe.
export async function issueFundCall(
  tx: Tx,
  actor: { id: string; tenant_id: string },
  installment_id: string,
  issued_at = today(),
  idempotency_key?: string,
) {
  // L'empreinte ne porte que l'échéance : une relance le lendemain avec la
  // même clé rejoue l'appel émis au lieu de buter sur la date d'émission.
  return withIdempotency(tx, actor, 'vefa.issue_fund_call', idempotency_key, { installment_id }, () =>
    issueFundCallOnce(tx, actor, installment_id, issued_at),
  )
}

async function issueFundCallOnce(
  tx: Tx,
  actor: { id: string; tenant_id: string },
  installment_id: string,
  issued_at: string,
) {
  await lockVefa(tx, actor.tenant_id)
  const [inst] = await tx
    .select()
    .from(dealInstallments)
    .where(and(eq(dealInstallments.tenant_id, actor.tenant_id), eq(dealInstallments.id, installment_id)))
    .for('update')
  check(inst, 'Échéance introuvable', 409)
  check(inst!.status === 'PLANNED', 'Échéance déjà appelée ou annulée', 409)
  const ctx = await dealContext(tx, actor.tenant_id, inst!.deal_id)
  check(ctx && ['DRAFT', 'ACTIVE'].includes(ctx.deal.status), 'Dossier terminé', 409)
  const { installments } = await currentInstallments(tx, actor.tenant_id, inst!.deal_id)
  const current = installments.find((i) => i.id === installment_id)
  check(current, 'Échéance remplacée par une régénération', 409)
  check(
    current!.remaining_cents > 0,
    'Échéance déjà couverte par les paiements et chèques en portefeuille',
    409,
  )
  const [profile] = await tx
    .select()
    .from(vefaProfiles)
    .where(and(eq(vefaProfiles.tenant_id, actor.tenant_id), eq(vefaProfiles.id, inst!.profile_id)))
  const due_at = plusDays(issued_at, profile?.fund_call_due_days ?? 15)
  const reference = await nextCallReference(tx, actor.tenant_id, issued_at)
  const [call] = await tx
    .insert(fundCalls)
    .values({
      tenant_id: actor.tenant_id,
      installment_id,
      deal_id: inst!.deal_id,
      reference,
      amount: (current!.remaining_cents / 100).toFixed(2),
      issued_at,
      due_at,
      issued_by: actor.id,
    })
    .returning()
  await tx
    .update(dealInstallments)
    .set({ status: 'CALLED', called_at: issued_at, due_at, updated_at: sql`now()` })
    .where(eq(dealInstallments.id, installment_id))
  return { id: call.id, reference, due_at, amount: call.amount }
}

// Jalon chantier atteint : émet les appels des échéances prévues de ce jalon
// pour tous les dossiers en cours du programme. Les échéances déjà couvertes
// par les paiements sont sautées, pas appelées à zéro.
export async function issueCallsForMilestone(
  tx: Tx,
  actor: { id: string; tenant_id: string },
  project_id: string,
  milestone_key: string,
) {
  const rows = await tx
    .select({ id: dealInstallments.id })
    .from(dealInstallments)
    .innerJoin(deals, and(eq(deals.tenant_id, actor.tenant_id), eq(deals.id, dealInstallments.deal_id)))
    .innerJoin(units, and(eq(units.tenant_id, actor.tenant_id), eq(units.id, deals.unit_id)))
    .where(
      and(
        eq(dealInstallments.tenant_id, actor.tenant_id),
        eq(dealInstallments.milestone_key, milestone_key),
        eq(dealInstallments.status, 'PLANNED'),
        eq(units.project_id, project_id),
        inArray(deals.status, ['DRAFT', 'ACTIVE']),
      ),
    )
  let issued = 0,
    skipped = 0
  for (const row of rows) {
    try {
      await issueFundCall(tx, actor, row.id)
      issued++
    } catch (err) {
      if ((err as { status?: number }).status === 409) skipped++
      else throw err
    }
  }
  return { issued, skipped }
}

export async function cancelFundCall(
  tx: Tx,
  actor: { id: string; tenant_id: string },
  call_id: string,
  reason: string,
) {
  await lockVefa(tx, actor.tenant_id)
  const [call] = await tx
    .select()
    .from(fundCalls)
    .where(and(eq(fundCalls.tenant_id, actor.tenant_id), eq(fundCalls.id, call_id)))
    .for('update')
  check(call && call.status === 'ISSUED', 'Appel introuvable ou déjà annulé', 409)
  await tx
    .update(fundCalls)
    .set({
      status: 'CANCELLED',
      cancel_reason: reason,
      cancelled_at: sql`now()`,
      cancelled_by: actor.id,
    })
    .where(eq(fundCalls.id, call_id))
  await tx
    .update(dealInstallments)
    .set({ status: 'PLANNED', called_at: null, due_at: null, updated_at: sql`now()` })
    .where(
      and(
        eq(dealInstallments.tenant_id, actor.tenant_id),
        eq(dealInstallments.id, call!.installment_id),
        eq(dealInstallments.status, 'CALLED'),
      ),
    )
  return { id: call_id, reference: call!.reference }
}

// Seuil de prénotation applicable à un dossier : celui figé sur la fiche de
// prénotation si elle existe, sinon celui du profil résolu (défaut 50 %
// paramétrable, jamais imposé).
export async function prenotationState(tx: Tx, tenant_id: string, deal_id: string) {
  const ctx = await dealContext(tx, tenant_id, deal_id)
  check(ctx, 'Dossier introuvable', 409)
  const [pre] = await tx
    .select()
    .from(prenotations)
    .where(and(eq(prenotations.tenant_id, tenant_id), eq(prenotations.deal_id, deal_id)))
  const resolved = pre ? null : await resolveProfile(tx, tenant_id, ctx!.project.id)
  const threshold = pre
    ? Number(pre.threshold_pct)
    : Number(resolved?.profile.prenotation_threshold_pct ?? 50)
  const paid = await paidCents(tx, tenant_id, deal_id)
  const pct = paidPercent(paid, asCents(ctx!.deal.agreed_price))
  return {
    threshold_pct: threshold,
    paid_pct: pct,
    due: pct >= threshold && !['REGISTERED', 'NOT_APPLICABLE'].includes(pre?.status || ''),
    prenotation: pre ?? null,
  }
}

// Relances dues selon la cadence société (business_settings) : appels émis
// avec reste non couvert dont un niveau de cadence est atteint. Lecture
// seule, aucun envoi externe : l'écran/journal de relances consommera ceci.
// Sans ligne business_settings, cadence de départ '0,7,15,30' (même défaut
// que la migration 013), relances activées.
export async function fundCallReminders(tx: Tx, tenant_id: string, day = today()) {
  const [settings] = await tx
    .select({
      reminder_enabled: businessSettings.reminder_enabled,
      reminder_cadence_days: businessSettings.reminder_cadence_days,
    })
    .from(businessSettings)
    .where(eq(businessSettings.tenant_id, tenant_id))
  if (settings && !settings.reminder_enabled) return []
  const cadence = parseReminderCadence(settings?.reminder_cadence_days ?? '0,7,15,30')
  const calls = await tx
    .select()
    .from(fundCalls)
    .where(and(eq(fundCalls.tenant_id, tenant_id), eq(fundCalls.status, 'ISSUED')))
    .orderBy(asc(fundCalls.due_at))
  const byDeal = new Map<string, Awaited<ReturnType<typeof currentInstallments>>>()
  const due = []
  for (const call of calls) {
    if (!byDeal.has(call.deal_id))
      byDeal.set(call.deal_id, await currentInstallments(tx, tenant_id, call.deal_id))
    const inst = byDeal.get(call.deal_id)!.installments.find((i) => i.id === call.installment_id)
    const remaining_cents = inst?.remaining_cents ?? asCents(call.amount)
    const derived = fundCallDerivedStatus(
      {
        status: call.status,
        due_at: call.due_at,
        amount_cents: asCents(call.amount),
        remaining_cents,
      },
      day,
    )
    const reminder = reminderState(call.due_at, cadence, day)
    if (remaining_cents > 0 && reminder.due)
      due.push({
        fund_call_id: call.id,
        reference: call.reference,
        deal_id: call.deal_id,
        installment_id: call.installment_id,
        due_at: call.due_at,
        amount: call.amount,
        remaining_cents,
        derived,
        reminder,
      })
  }
  return due
}

export type StockAnomaly = {
  kind: string
  severity: string
  unit_id: string | null
  deal_id: string | null
  installment_id: string | null
  fund_call_id: string | null
  lot_code: string | null
  details: Record<string, unknown>
}

// Anomalies stock de la société du contexte (vue stock_anomalies, migration
// 013 : double engagement, échéancier incohérent, appels sans couverture…).
// La vue filtre sur ps_tenant() : à appeler dans une transaction scopée.
export async function stockAnomalies(tx: Tx): Promise<StockAnomaly[]> {
  const rows = await tx.execute(sql`
    select kind, severity, unit_id, deal_id, installment_id, fund_call_id,
           lot_code, details
    from stock_anomalies
    order by severity, kind, lot_code`)
  return rows.rows as StockAnomaly[]
}
