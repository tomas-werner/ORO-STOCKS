import { createHash } from 'node:crypto'
import { and, desc, eq, sql } from 'drizzle-orm'
import { deals, fiscalYears, payments } from '../../db/schema'
import { allow, check } from '../shared'
import { canonicalFiscalClose, overlapsFiscal, validateFiscalYear } from '../fiscal'
import type { Actor, Tx } from './db'

export async function listFiscalYears(tx: Tx, tenant_id: string) {
  return tx.select().from(fiscalYears).where(eq(fiscalYears.tenant_id, tenant_id))
    .orderBy(desc(fiscalYears.starts_at)).limit(100)
}
export async function createFiscalYear(tx: Tx, actor: Actor, input: { label: string; starts_at: string; ends_at: string }) {
  allow(actor.role, 'DAF', 'COMPTABLE')
  const error = validateFiscalYear(input)
  check(!error, error || 'Exercice invalide')
  const existing = await listFiscalYears(tx, actor.tenant_id)
  check(!existing.some((y) => overlapsFiscal(y, input)), 'Exercice en chevauchement avec un exercice existant', 409)
  const [row] = await tx.insert(fiscalYears).values({
    tenant_id: actor.tenant_id, label: input.label.trim(), starts_at: input.starts_at,
    ends_at: input.ends_at, created_by: actor.id,
  }).returning()
  return row
}
export async function closeFiscalYear(tx: Tx, actor: Actor, input: { id: string; row_version: number }) {
  allow(actor.role, 'DAF', 'COMPTABLE')
  const [year] = await tx.select().from(fiscalYears)
    .where(and(eq(fiscalYears.tenant_id, actor.tenant_id), eq(fiscalYears.id, input.id)))
  check(year, 'Exercice introuvable', 404)
  check(year.status === 'OPEN', 'Exercice déjà clôturé', 409)
  const [dealTotals] = await tx.select({
    count: sql<number>`count(*)::int`,
    agreed: sql<string>`coalesce(sum(${deals.agreed_price}),0)::text`,
  }).from(deals).where(and(eq(deals.tenant_id, actor.tenant_id),
    sql`${deals.created_at}::date BETWEEN ${year.starts_at} AND ${year.ends_at}`))
  const [payTotals] = await tx.select({
    count: sql<number>`count(*)::int`,
    paid: sql<string>`coalesce(sum(${payments.amount}),0)::text`,
    vat: sql<string>`coalesce(sum(${payments.vat_amount}),0)::text`,
  }).from(payments).where(and(eq(payments.tenant_id, actor.tenant_id),
    sql`${payments.paid_at}::date BETWEEN ${year.starts_at} AND ${year.ends_at}`))
  const totals = {
    deals_count: dealTotals.count, payments_count: payTotals.count,
    agreed_cents: Math.round(Number(dealTotals.agreed) * 100),
    paid_cents: Math.round(Number(payTotals.paid) * 100),
    vat_cents: Math.round(Number(payTotals.vat) * 100),
  }
  const hash = createHash('sha256').update(canonicalFiscalClose({
    tenant_id: actor.tenant_id, label: year.label, starts_at: year.starts_at, ends_at: year.ends_at, ...totals,
  })).digest('hex')
  const [row] = await tx.update(fiscalYears).set({
    status: 'CLOSED', totals, close_sha256_hash: hash,
    close_reference: 'FY-' + year.label + '-' + hash.slice(0, 12),
    closed_at: new Date().toISOString(), closed_by: actor.id, updated_at: new Date().toISOString(),
  }).where(and(eq(fiscalYears.tenant_id, actor.tenant_id), eq(fiscalYears.id, year.id),
    eq(fiscalYears.row_version, input.row_version))).returning()
  check(row, 'Conflit de version : rechargez avant de clôturer', 409)
  return row
}
export async function reopenFiscalYear(tx: Tx, actor: Actor, input: { id: string; row_version: number; reason: string }) {
  allow(actor.role, 'DAF')
  const [row] = await tx.update(fiscalYears).set({
    status: 'OPEN', closed_at: null, closed_by: null,
    reopened_at: new Date().toISOString(), reopen_reason: input.reason,
    updated_at: new Date().toISOString(),
  }).where(and(eq(fiscalYears.tenant_id, actor.tenant_id), eq(fiscalYears.id, input.id),
    eq(fiscalYears.status, 'CLOSED'), eq(fiscalYears.row_version, input.row_version))).returning()
  check(row, 'Exercice introuvable, non clôturé ou conflit de version', 409)
  return row
}
