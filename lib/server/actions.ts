import { mode } from './mode'
import { approve, revoke } from './devices'
import { address } from './pairing'
import { z } from 'zod'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import {
  units,
  projects,
  users,
  acts,
  clients,
  notaries,
  fields,
  deals,
  views,
  encumbrances,
  payments,
} from '../../db/schema'
import { allow, check, today, kinds, roles, scopes, types, stages, norm } from '../shared'
import type { Tx, Actor } from './db'
const id = z.uuid(),
  txt = z.string().trim().min(1).max(140),
  opt = z
    .string()
    .trim()
    .max(180)
    .nullish()
    .transform((x) => x || null)
const date = z.iso.date().refine((d) => d <= today(), 'Date future interdite')
const optionalDate = z
  .union([date, z.literal('')])
  .nullish()
  .transform((s) => s || null)
const amount = z
  .union([
    z.number(),
    z
      .string()
      .trim()
      .regex(/^\d{1,12}([.,]\d{1,2})?$/),
  ])
  .transform((x) => Number(String(x).replace(',', '.')))
  .pipe(z.number().nonnegative().max(999999999999.99).multipleOf(0.01))
  .transform((n) => n.toFixed(2))
const positive = amount.refine((x) => Number(x) > 0, 'Montant positif requis')
export const unitInput = z.object({
  project_id: id,
  lot_code: txt.toUpperCase(),
  tf_individuel: opt.transform((v) => v?.replace(/\s*\/\s*/g, '/').toUpperCase() || null),
  kind: z.enum(kinds),
  area: positive.refine((n) => Number(n) < 1e8),
  base_price: amount,
})
const entity = z.enum(scopes)
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('project'), id: id.optional(), name: txt, city: txt, tf_mere: txt }),
  z.object({
    action: z.literal('notary'),
    id: id.optional(),
    name: txt,
    city: txt,
    email: opt.refine((v) => !v || z.email().safeParse(v).success),
    phone: opt,
  }),
  z.object({
    action: z.literal('approveDevice'),
    id,
    code: z.string().min(1).max(64),
    label: z.string().trim().min(1).max(80),
  }),
  z.object({ action: z.literal('revokeDevice'), id }),
  z.object({
    action: z.literal('user'),
    email: address,
    name: txt,
    role: z.enum(roles),
    is_active: z.boolean(),
  }),
  unitInput.extend({ action: z.literal('unit'), availableConfirmed: z.boolean().optional() }),
  z.object({
    action: z.literal('deal'),
    unit_id: id,
    notary_id: id,
    client: txt,
    phone: opt,
    agreed_price: positive,
    compromis_deadline: z
      .union([z.iso.date(), z.literal('')])
      .nullish()
      .transform((v) => v || null),
    sent_at: date.optional(),
  }),
  z.object({
    action: z.literal('act'),
    deal_id: id,
    act_type: z.enum(stages),
    sent_at: date,
    cancellation_reason: opt,
    penalty_retained: amount.default('0.00'),
  }),
  z.object({
    action: z.literal('tracking'),
    id,
    ref_number: opt,
    signed_at: optionalDate,
    received_at: optionalDate,
    registered_at: optionalDate,
    dgi_receipt_number: opt,
    ancfcc_requisition_no: opt,
  }),
  z.object({ action: z.literal('remind'), id, reminded_at: date }),
  z.object({ action: z.literal('validate'), id }),
  z.object({
    action: z.literal('payment'),
    deal_id: id,
    paid_at: date,
    amount: positive,
    method: z.enum(['Virement', 'Chèque', 'Espèces', 'Crédit', 'Autre']),
    reference: txt,
    is_escrow: z.boolean(),
    vat_rate: amount.refine((v) => Number(v) <= 100),
  }),
  z.object({ action: z.literal('release'), id, released_at: date }),
  z.object({
    action: z.literal('mortgage'),
    unit_id: id,
    bank: txt,
    reference: txt,
    requested_at: optionalDate,
    released_at: optionalDate,
  }),
  z.object({
    action: z.literal('field'),
    entity_type: entity,
    field_type: z.enum(types),
    label: txt,
    options: z.array(txt).max(100).default([]),
    sort_order: z.int().min(0).max(100000).default(0),
  }),
  z.object({
    action: z.literal('editField'),
    id,
    label: txt,
    sort_order: z.int().min(0).max(100000),
    is_archived: z.boolean(),
  }),
  z.object({
    action: z.literal('custom'),
    entity_type: entity,
    id,
    values: z.record(
      z.string().regex(/^cf_[a-z0-9_]+$/),
      z.union([z.string().max(500), z.number(), z.boolean(), z.null()]),
    ),
  }),
  z.object({
    action: z.literal('view'),
    entity_type: z.enum(['units', 'deals', 'finance', 'vault']),
    name: txt,
    hidden: z.array(z.string().max(100)).max(500),
  }),
])
function changed<T>(arr: T[]) {
  check(arr.length, 'Élément introuvable ou déjà traité', 409)
  return arr[0]
}
const coreNames = [
  'lot',
  'référence',
  'titre foncier',
  'titre',
  'projet',
  'surface',
  'type',
  'statut',
  'hypothèque',
  'prix',
  'prix de base',
  'statut notaire',
  'acte',
  'tva',
  'pdf',
  'acquéreur',
  'notaire',
  'dossier',
  'envoi',
  'relance',
  'délai',
  'étape',
  'prix convenu',
  'banque',
  'n° de lot',
]
function labelCheck(value: string) {
  check(!coreNames.map(norm).includes(norm(value)), 'Ce libellé est réservé au socle métier')
}
export async function execute(tx: Tx, actor: Actor, input: unknown) {
  const x = command.parse(input)
  const { tenant_id, role } = actor
  const legal = () => allow(role, 'JURIDIQUE')
  switch (x.action) {
    case 'project': {
      allow(role)
      const { id, action, ...data } = x
      const entry = changed(
        await (
          id
            ? tx
                .update(projects)
                .set(data)
                .where(and(eq(projects.id, id), eq(projects.tenant_id, tenant_id)))
            : tx.insert(projects).values({ tenant_id, ...data })
        ).returning(),
      )
      return { id: entry.id }
    }
    case 'notary': {
      allow(role)
      const { id, action, ...data } = x
      const entry = changed(
        await (
          id
            ? tx
                .update(notaries)
                .set(data)
                .where(and(eq(notaries.id, id), eq(notaries.tenant_id, tenant_id)))
            : tx.insert(notaries).values({ tenant_id, ...data })
        ).returning(),
      )
      return { id: entry.id }
    }
    case 'approveDevice':
      return approve(tx, actor, x.id, x.code, x.label)
    case 'revokeDevice':
      return revoke(tx, actor, x.id)
    case 'user': {
      allow(role)
      const { action, email, ...data } = x
      check(
        email !== actor.email || (data.role === 'ADMIN' && data.is_active),
        'Vous ne pouvez pas retirer votre accès administrateur',
      )
      return changed(
        await tx
          .insert(users)
          .values({ tenant_id, email, ...data })
          .onConflictDoUpdate({ target: [users.tenant_id, users.email], set: data })
          .returning({ id: users.id }),
      )
    }
    case 'unit': {
      legal()
      const { action, availableConfirmed, ...values } = x
      if (mode() === 'device') {
        check(
          values.tf_individuel && Number(values.base_price) > 0,
          'Titre individuel et prix positif obligatoires.',
          422,
        )
        check(availableConfirmed, 'Vérifiez la disponibilité du lot avant sa création.', 422)
      }
      return changed(
        await tx
          .insert(units)
          .values({ tenant_id, ...values })
          .returning({ id: units.id }),
      )
    }
    case 'deal': {
      allow(role, 'JURIDIQUE', 'COMMERCIAL')
      const [client] = await tx
        .insert(clients)
        .values({ tenant_id, name: x.client, phone: x.phone })
        .returning()
      const [d] = await tx
        .insert(deals)
        .values({
          tenant_id,
          client_id: client.id,
          unit_id: x.unit_id,
          notary_id: x.notary_id,
          agreed_price: x.agreed_price,
          compromis_deadline: x.compromis_deadline,
        })
        .returning()
      if (x.sent_at) {
        legal()
        await tx
          .insert(acts)
          .values({ tenant_id, deal_id: d.id, act_type: 'COMPROMIS', sent_at: x.sent_at })
      }
      return { id: d.id }
    }
    case 'act': {
      legal()
      const cond = and(eq(deals.tenant_id, tenant_id), eq(deals.id, x.deal_id))
      const [d] = await tx.select().from(deals).where(cond).for('update')
      check(d && !['CLOSED', 'CANCELLED'].includes(d.status), 'Dossier indisponible', 409)
      if (x.act_type === 'RESILIATION') {
        check(x.cancellation_reason, 'Motif requis')
        await tx
          .update(deals)
          .set({ cancellation_reason: x.cancellation_reason, penalty_retained: x.penalty_retained })
          .where(cond)
        await tx
          .update(acts)
          .set({ superseded_at: sql`now()` })
          .where(
            and(
              eq(acts.tenant_id, tenant_id),
              eq(acts.deal_id, d.id),
              isNull(acts.validated_at),
              isNull(acts.superseded_at),
              sql`act_type <> 'RESILIATION'`,
            ),
          )
      }
      return changed(
        await tx
          .insert(acts)
          .values({ tenant_id, deal_id: d.id, act_type: x.act_type, sent_at: x.sent_at })
          .returning({ id: acts.id }),
      )
    }
    case 'tracking':
    case 'remind':
    case 'validate': {
      const cond = and(
        eq(acts.id, x.id),
        eq(acts.tenant_id, tenant_id),
        isNull(acts.validated_at),
        isNull(acts.superseded_at),
      )
      const [a] = await tx.select().from(acts).where(cond).for('update')
      check(a, 'Acte introuvable ou déjà traité', 409)
      if (x.action === 'validate') {
        allow(role, a.act_type === 'RESILIATION' ? 'DAF' : 'JURIDIQUE')
        check(
          a.sha256_hash && a.ref_number && a.received_at && a.signed_at,
          'Référence, signature, réception et PDF vérifié obligatoires',
        )
        return changed(
          await tx
            .update(acts)
            .set({ validated_at: sql`now()`, validated_by: actor.id })
            .where(cond)
            .returning({ id: acts.id }),
        )
      }
      legal()
      if (x.action === 'remind')
        check(!a.received_at && x.reminded_at >= (a.reminded_at || a.sent_at), 'Relance incohérente')
      const { action, id, ...values } = x
      return changed(await tx.update(acts).set(values).where(cond).returning({ id: acts.id }))
    }
    case 'payment': {
      allow(role, 'COMPTABLE')
      const { action, ...data } = x
      return changed(
        await tx
          .insert(payments)
          .values({
            ...data,
            tenant_id,
            is_released: !x.is_escrow,
            released_at: x.is_escrow ? null : x.paid_at,
          })
          .returning({ id: payments.id }),
      )
    }
    case 'release': {
      allow(role, 'COMPTABLE')
      return changed(
        await tx
          .update(payments)
          .set({ is_released: true, released_at: x.released_at })
          .where(
            and(
              eq(payments.id, x.id),
              eq(payments.tenant_id, tenant_id),
              eq(payments.is_released, false),
            ),
          )
          .returning({ id: payments.id }),
      )
    }
    case 'mortgage': {
      legal()
      const { action, ...data } = x
      const cond = and(
        eq(encumbrances.tenant_id, tenant_id),
        eq(encumbrances.unit_id, x.unit_id),
        isNull(encumbrances.released_at),
      )
      const [prior] = await tx.select().from(encumbrances).where(cond).for('update')
      const entry = changed(
        await (
          prior
            ? tx.update(encumbrances).set(data).where(cond)
            : tx.insert(encumbrances).values({ tenant_id, ...data })
        ).returning(),
      )
      return { id: entry.id }
    }
    case 'field': {
      allow(role)
      labelCheck(x.label)
      const { action, ...data } = x
      if (x.field_type === 'SELECT')
        check(
          x.options.length && new Set(x.options).size === x.options.length,
          'Options uniques requises',
        )
      return changed(
        await tx
          .insert(fields)
          .values({ tenant_id, ...data, field_key: 'cf_' + randomUUID().replaceAll('-', '') })
          .returning({ id: fields.id, field_key: fields.field_key }),
      )
    }
    case 'editField': {
      allow(role)
      labelCheck(x.label)
      const { id, action, ...data } = x
      return changed(
        await tx
          .update(fields)
          .set(data)
          .where(and(eq(fields.id, id), eq(fields.tenant_id, tenant_id)))
          .returning({ id: fields.id }),
      )
    }
    case 'custom': {
      legal()
      const defs = await tx
        .select()
        .from(fields)
        .where(
          and(
            eq(fields.tenant_id, tenant_id),
            eq(fields.entity_type, x.entity_type),
            eq(fields.is_archived, false),
          ),
        )
        .for('share')
      const patch: Record<string, string | number | boolean | null> = {}
      for (const [key, val] of Object.entries(x.values)) {
        const f = defs.find((d) => d.field_key === key)
        check(f, 'Colonne inconnue ou archivée')
        if (val === null || val === '') {
          patch[key] = null
          continue
        }
        if (f.field_type === 'DATE') z.iso.date().parse(val)
        if (f.field_type === 'NUMBER') z.number().parse(val)
        if (f.field_type === 'TEXT') z.string().parse(val)
        if (f.field_type === 'BOOLEAN') z.boolean().parse(val)
        if (f.field_type === 'SELECT')
          check(f.options.includes(String(val)) && typeof val === 'string', 'Option inconnue')
        patch[key] = val
      }
      const table = { units, deals, notary_acts: acts }[x.entity_type]
      return changed(
        await tx
          .update(table)
          .set({
            custom_data: sql`jsonb_strip_nulls(${table.custom_data} || ${JSON.stringify(patch)}::jsonb)`,
          })
          .where(and(eq(table.id, x.id), eq(table.tenant_id, tenant_id)))
          .returning({ id: table.id }),
      )
    }
    case 'view': {
      const { action, ...data } = x
      return changed(
        await tx
          .insert(views)
          .values({ tenant_id, user_id: actor.id, ...data })
          .onConflictDoUpdate({
            target: [views.tenant_id, views.user_id, views.entity_type, views.name],
            set: { hidden: x.hidden },
          })
          .returning({ id: views.id }),
      )
    }
  }
}
