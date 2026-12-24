import { and, eq, inArray, sql } from 'drizzle-orm'
import { bankRemittances, cheques, dealInstallments, deals, payments } from '../../db/schema'
import { asCents, check, today } from '../shared'
import { isLiveCheque } from '../cheques'
import type { Tx } from './db'

// Sérialise portefeuille et remises d'une même société (références de
// bordereau uniques, pas de double remise concurrente du même chèque).
export async function lockCollections(tx: Tx, tenant_id: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'oro-collections:' + tenant_id}))`)
}

type Actor = { id: string; tenant_id: string }

export async function liveCheques(tx: Tx, tenant_id: string, deal_id?: string) {
  const rows = await tx
    .select()
    .from(cheques)
    .where(
      deal_id
        ? and(eq(cheques.tenant_id, tenant_id), eq(cheques.deal_id, deal_id))
        : eq(cheques.tenant_id, tenant_id),
    )
  return rows.filter((c) => isLiveCheque(c.status))
}

export async function createCheque(
  tx: Tx,
  actor: Actor,
  input: {
    deal_id: string
    installment_id: string | null
    instrument_kind: string
    cheque_number: string
    bank: string
    drawer_name: string | null
    amount: string
    vat_rate: string
    received_at: string
    due_at: string
    note: string | null
  },
) {
  await lockCollections(tx, actor.tenant_id)
  const [deal] = await tx
    .select()
    .from(deals)
    .where(and(eq(deals.tenant_id, actor.tenant_id), eq(deals.id, input.deal_id)))
    .for('update')
  check(deal && deal.status !== 'CANCELLED', 'Dossier introuvable ou résilié', 409)
  if (input.installment_id) {
    const [inst] = await tx
      .select({ deal_id: dealInstallments.deal_id })
      .from(dealInstallments)
      .where(
        and(
          eq(dealInstallments.tenant_id, actor.tenant_id),
          eq(dealInstallments.id, input.installment_id),
        ),
      )
    check(inst && inst.deal_id === input.deal_id, 'Échéance VEFA d’un autre dossier', 422)
  }
  const duplicate = await tx
    .select({ id: cheques.id })
    .from(cheques)
    .where(
      and(
        eq(cheques.tenant_id, actor.tenant_id),
        sql`lower(trim(${cheques.bank})) = lower(trim(${input.bank}))`,
        sql`upper(trim(${cheques.cheque_number})) = upper(trim(${input.cheque_number}))`,
        sql`${cheques.status} <> 'CANCELLED'`,
      ),
    )
  check(!duplicate.length, 'Numéro déjà enregistré pour cette banque : doublon de chèque/effet', 409)
  const paid = (
    await tx
      .select({ amount: payments.amount })
      .from(payments)
      .where(and(eq(payments.tenant_id, actor.tenant_id), eq(payments.deal_id, input.deal_id)))
  ).reduce((s, p) => s + asCents(p.amount), 0)
  const covered = (await liveCheques(tx, actor.tenant_id, input.deal_id)).reduce(
    (s, c) => s + asCents(c.amount),
    0,
  )
  check(
    paid + covered + asCents(input.amount) <= asCents(deal!.agreed_price),
    'Paiements et chèques en portefeuille dépassent le prix convenu (reste non couvert : ' +
      ((asCents(deal!.agreed_price) - paid - covered) / 100).toFixed(2) +
      ' DH)',
    422,
  )
  const [entry] = await tx
    .insert(cheques)
    .values({ tenant_id: actor.tenant_id, created_by: actor.id, ...input })
    .returning()
  return { id: entry.id, amount: entry.amount, due_at: entry.due_at }
}

export async function cancelCheque(tx: Tx, actor: Actor, id: string, reason: string) {
  await lockCollections(tx, actor.tenant_id)
  const [before] = await tx
    .select()
    .from(cheques)
    .where(and(eq(cheques.tenant_id, actor.tenant_id), eq(cheques.id, id)))
    .for('update')
  check(
    before && ['IN_PORTFOLIO', 'UNPAID'].includes(before.status),
    'Chèque introuvable ou déjà remis/encaissé : annulation impossible',
    409,
  )
  const [entry] = await tx
    .update(cheques)
    .set({
      status: 'CANCELLED',
      cancel_reason: reason,
      cancelled_at: sql`now()`,
      cancelled_by: actor.id,
      updated_at: sql`now()`,
    })
    .where(eq(cheques.id, id))
    .returning()
  return { id: entry.id, amount: entry.amount }
}

async function nextRemittanceReference(tx: Tx, tenant_id: string, deposited_at: string) {
  const year = deposited_at.slice(0, 4)
  const rows = await tx
    .select({ reference: bankRemittances.reference })
    .from(bankRemittances)
    .where(
      and(
        eq(bankRemittances.tenant_id, tenant_id),
        sql`${bankRemittances.reference} LIKE ${'RB-' + year + '-%'}`,
      ),
    )
  const max = rows.reduce((m, r) => Math.max(m, Number(r.reference.split('-').pop()) || 0), 0)
  return `RB-${year}-${String(max + 1).padStart(4, '0')}`
}

// Bordereau de remise : seuls les chèques en portefeuille ou impayés
// (re-remise) peuvent partir en banque, tous dans la même transaction.
export async function createRemittance(
  tx: Tx,
  actor: Actor,
  input: { bank: string; deposited_at: string; cheque_ids: string[]; note: string | null },
) {
  await lockCollections(tx, actor.tenant_id)
  const ids = [...new Set(input.cheque_ids)]
  check(ids.length, 'Sélectionnez au moins un chèque à remettre', 422)
  const selected = await tx
    .select()
    .from(cheques)
    .where(and(eq(cheques.tenant_id, actor.tenant_id), inArray(cheques.id, ids)))
    .for('update')
  check(selected.length === ids.length, 'Chèque introuvable dans la sélection', 409)
  const blocked = selected.filter((c) => !['IN_PORTFOLIO', 'UNPAID'].includes(c.status))
  check(
    !blocked.length,
    'Chèque déjà remis, encaissé ou annulé : ' + blocked.map((c) => c.cheque_number).join(', '),
    409,
  )
  check(
    selected.every((c) => c.received_at <= input.deposited_at),
    'Remise antérieure à la réception d’un chèque sélectionné',
    422,
  )
  const total = selected.reduce((s, c) => s + asCents(c.amount), 0)
  const reference = await nextRemittanceReference(tx, actor.tenant_id, input.deposited_at)
  const [remittance] = await tx
    .insert(bankRemittances)
    .values({
      tenant_id: actor.tenant_id,
      reference,
      bank: input.bank,
      deposited_at: input.deposited_at,
      total_amount: (total / 100).toFixed(2),
      cheque_count: selected.length,
      note: input.note,
      created_by: actor.id,
    })
    .returning()
  for (const cheque of selected)
    await tx
      .update(cheques)
      .set({
        status: 'REMITTED',
        remittance_id: remittance.id,
        remitted_at: input.deposited_at,
        unpaid_at: cheque.status === 'UNPAID' ? cheque.unpaid_at : null,
        unpaid_reason: cheque.status === 'UNPAID' ? cheque.unpaid_reason : null,
        updated_at: sql`now()`,
      })
      .where(eq(cheques.id, cheque.id))
  return {
    id: remittance.id,
    reference,
    count: selected.length,
    amount: (total / 100).toFixed(2),
  }
}

export async function cancelRemittance(tx: Tx, actor: Actor, id: string, reason: string) {
  await lockCollections(tx, actor.tenant_id)
  const [remittance] = await tx
    .select()
    .from(bankRemittances)
    .where(and(eq(bankRemittances.tenant_id, actor.tenant_id), eq(bankRemittances.id, id)))
    .for('update')
  check(
    remittance && remittance.status === 'DEPOSITED',
    'Remise introuvable ou déjà réglée/annulée',
    409,
  )
  const inside = await tx
    .select()
    .from(cheques)
    .where(and(eq(cheques.tenant_id, actor.tenant_id), eq(cheques.remittance_id, id)))
    .for('update')
  check(
    !inside.some((c) => ['CLEARED', 'UNPAID'].includes(c.status)),
    'Remise déjà partiellement réglée : annulation interdite',
    409,
  )
  for (const cheque of inside.filter((c) => c.status === 'REMITTED'))
    await tx
      .update(cheques)
      .set({
        status: cheque.unpaid_at ? 'UNPAID' : 'IN_PORTFOLIO',
        remittance_id: null,
        remitted_at: null,
        updated_at: sql`now()`,
      })
      .where(eq(cheques.id, cheque.id))
  await tx
    .update(bankRemittances)
    .set({
      status: 'CANCELLED',
      cancel_reason: reason,
      cancelled_at: sql`now()`,
      cancelled_by: actor.id,
      updated_at: sql`now()`,
    })
    .where(eq(bankRemittances.id, id))
  return { id, reference: remittance!.reference, count: inside.length }
}

// Sort bancaire d'un chèque remis. Encaissé : le chèque sort du plafond
// portefeuille puis le paiement est créé (encaissé société, TVA au taux
// saisi à la réception) dans la même transaction. Impayé : créance rouverte.
export async function chequeOutcome(
  tx: Tx,
  actor: Actor,
  id: string,
  outcome: 'CLEARED' | 'UNPAID',
  date: string,
  reason: string | null,
) {
  await lockCollections(tx, actor.tenant_id)
  const [cheque] = await tx
    .select()
    .from(cheques)
    .where(and(eq(cheques.tenant_id, actor.tenant_id), eq(cheques.id, id)))
    .for('update')
  check(cheque && cheque.status === 'REMITTED', 'Chèque introuvable ou non remis en banque', 409)
  check(date >= (cheque!.remitted_at || cheque!.received_at), 'Sort bancaire antérieur à la remise', 422)
  check(date <= today(), 'Date future interdite', 422)
  let paymentId: string | null = null
  if (outcome === 'CLEARED') {
    await tx
      .update(cheques)
      .set({ status: 'CLEARED', cleared_at: date, updated_at: sql`now()` })
      .where(eq(cheques.id, id))
    const base =
      (cheque!.instrument_kind === 'EFFET' ? 'Effet ' : 'Chèque ') +
      cheque!.cheque_number +
      ' · ' +
      cheque!.bank
    const existing = await tx
      .select({ reference: payments.reference })
      .from(payments)
      .where(and(eq(payments.tenant_id, actor.tenant_id), eq(payments.deal_id, cheque!.deal_id)))
    const taken = new Set(existing.map((p) => p.reference))
    let reference = base
    for (let i = 2; taken.has(reference); i++) reference = base + ' (' + i + ')'
    const [payment] = await tx
      .insert(payments)
      .values({
        tenant_id: actor.tenant_id,
        deal_id: cheque!.deal_id,
        paid_at: date,
        amount: cheque!.amount,
        method: cheque!.instrument_kind === 'EFFET' ? 'Effet' : 'Chèque',
        reference,
        is_escrow: false,
        is_released: true,
        released_at: date,
        vat_rate: cheque!.vat_rate,
      })
      .returning()
    paymentId = payment.id
    await tx
      .update(cheques)
      .set({ payment_id: paymentId, updated_at: sql`now()` })
      .where(eq(cheques.id, id))
  } else {
    check(reason && reason.trim().length >= 3, 'Motif d’impayé requis', 422)
    await tx
      .update(cheques)
      .set({
        status: 'UNPAID',
        unpaid_at: date,
        unpaid_reason: reason,
        remittance_id: cheque!.remittance_id,
        updated_at: sql`now()`,
      })
      .where(eq(cheques.id, id))
  }
  // Remise réglée quand plus aucun chèque n'attend son sort bancaire.
  if (cheque!.remittance_id) {
    const inside = await tx
      .select({ status: cheques.status })
      .from(cheques)
      .where(
        and(eq(cheques.tenant_id, actor.tenant_id), eq(cheques.remittance_id, cheque!.remittance_id)),
      )
    if (inside.length && inside.every((c) => ['CLEARED', 'UNPAID'].includes(c.status)))
      await tx
        .update(bankRemittances)
        .set({ status: 'SETTLED', updated_at: sql`now()` })
        .where(
          and(eq(bankRemittances.id, cheque!.remittance_id), eq(bankRemittances.status, 'DEPOSITED')),
        )
  }
  return { id, amount: cheque!.amount, payment_id: paymentId ?? undefined }
}
