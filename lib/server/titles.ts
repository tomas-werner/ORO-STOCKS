import { and, eq, sql } from 'drizzle-orm'
import { titleEvents, units, unitTitles } from '../../db/schema'
import { check, today } from '../shared'
import { quotePartSum, titleEventLabel } from '../titles'
import type { Tx } from './db'

type Actor = { id: string; tenant_id: string }

export type TitleInput = {
  unit_id: string
  status: string
  tf_individuel: string | null
  quote_part_numerator: number | null
  quote_part_denominator: number | null
  split_requested_at: string | null
  split_registered_at: string | null
  requisition_no: string | null
  conservation: string | null
  note: string | null
  reason: string | null
}

// Suivi TF d'un lot : éclatement, TF individuel synchronisé sur le lot,
// quote-part exacte. La somme des quote-parts du programme ne dépasse
// jamais 100 % (comparaison rationnelle exacte, sans flottant). Chaque
// changement d'étape écrit un événement foncier daté.
export async function saveTitle(tx: Tx, actor: Actor, input: TitleInput) {
  const [unit] = await tx
    .select()
    .from(units)
    .where(and(eq(units.tenant_id, actor.tenant_id), eq(units.id, input.unit_id)))
    .for('update')
  check(unit, 'Lot introuvable', 404)
  check(
    (input.quote_part_numerator === null) === (input.quote_part_denominator === null),
    'Quote-part : numérateur et dénominateur ensemble (ex. 125/10000)',
    422,
  )
  if (input.quote_part_numerator && input.quote_part_denominator) {
    check(
      input.quote_part_numerator <= input.quote_part_denominator,
      'Quote-part supérieure à 100 % pour ce lot',
      422,
    )
    const siblings = await tx
      .select({
        unit_id: unitTitles.unit_id,
        numerator: unitTitles.quote_part_numerator,
        denominator: unitTitles.quote_part_denominator,
      })
      .from(unitTitles)
      .innerJoin(
        units,
        and(eq(units.tenant_id, actor.tenant_id), eq(units.id, unitTitles.unit_id)),
      )
      .where(
        and(
          eq(unitTitles.tenant_id, actor.tenant_id),
          eq(units.project_id, unit!.project_id),
        ),
      )
    const parts = siblings
      .filter((s) => s.unit_id !== input.unit_id)
      .map((s) =>
        s.numerator && s.denominator
          ? { numerator: s.numerator, denominator: s.denominator }
          : null,
      )
    parts.push({
      numerator: input.quote_part_numerator,
      denominator: input.quote_part_denominator,
    })
    const sum = quotePartSum(parts)
    check(
      !sum.over,
      'Quote-parts du programme au-delà de 100 % (total ' +
        sum.percent.toLocaleString('fr-FR') +
        ' %) : corriger la fraction saisie',
      422,
    )
  }
  const tf = input.tf_individuel?.replace(/\s*\/\s*/g, '/').toUpperCase() || null
  if (['SPLIT_REGISTERED', 'TRANSFERRED'].includes(input.status))
    check(tf, 'TF individuel obligatoire à cette étape', 422)
  if (['MOTHER_ONLY', 'SPLIT_REQUESTED'].includes(input.status))
    check(!tf, 'TF individuel incompatible avec cette étape : passer en « TF individuel créé »', 422)
  const [before] = await tx
    .select()
    .from(unitTitles)
    .where(
      and(eq(unitTitles.tenant_id, actor.tenant_id), eq(unitTitles.unit_id, input.unit_id)),
    )
    .for('update')
  const values = {
    status: input.status,
    tf_individuel: tf,
    quote_part_numerator: input.quote_part_numerator,
    quote_part_denominator: input.quote_part_denominator,
    split_requested_at: input.split_requested_at,
    split_registered_at: input.split_registered_at,
    requisition_no: input.requisition_no,
    conservation: input.conservation,
    note: input.note,
    updated_by: actor.id,
    updated_at: sql`now()`,
  }
  const [entry] = before
    ? await tx
        .update(unitTitles)
        .set(values)
        .where(eq(unitTitles.id, before.id))
        .returning()
    : await tx
        .insert(unitTitles)
        .values({ tenant_id: actor.tenant_id, unit_id: input.unit_id, ...values })
        .returning()
  // Événement foncier quand l'étape change (ou première saisie documentée).
  const kindByStatus: Record<string, string> = {
    SPLIT_REQUESTED: 'SPLIT_REQUESTED',
    SPLIT_REGISTERED: 'SPLIT_REGISTERED',
    TRANSFERRED: 'TRANSFER_REGISTERED',
    MOTHER_ONLY: 'CORRECTION',
  }
  if (!before || before.status !== input.status || input.reason) {
    await tx.insert(titleEvents).values({
      tenant_id: actor.tenant_id,
      unit_id: input.unit_id,
      kind: before && before.status === input.status ? 'CORRECTION' : kindByStatus[input.status],
      event_at:
        input.status === 'SPLIT_REGISTERED' && input.split_registered_at
          ? input.split_registered_at
          : input.status === 'SPLIT_REQUESTED' && input.split_requested_at
            ? input.split_requested_at
            : today(),
      reference: input.requisition_no || tf,
      note:
        input.reason ||
        titleEventLabel(kindByStatus[input.status]) +
          (tf ? ' · TF ' + tf : '') +
          (input.conservation ? ' · ' + input.conservation : ''),
      created_by: actor.id,
    })
  }
  return { id: entry.id, title_status: entry.status }
}

export async function addTitleEvent(
  tx: Tx,
  actor: Actor,
  input: {
    unit_id: string
    kind: string
    event_at: string
    reference: string | null
    note: string | null
  },
) {
  const [unit] = await tx
    .select({ id: units.id })
    .from(units)
    .where(and(eq(units.tenant_id, actor.tenant_id), eq(units.id, input.unit_id)))
  check(unit, 'Lot introuvable', 404)
  const [entry] = await tx
    .insert(titleEvents)
    .values({ tenant_id: actor.tenant_id, created_by: actor.id, ...input })
    .returning()
  return { id: entry.id }
}
