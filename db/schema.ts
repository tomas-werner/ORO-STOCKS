// Les contraintes inter-sociétés, index partiels et triggers sont dans db/migrations.
import {
  pgTable,
  uuid,
  text,
  boolean,
  date,
  timestamp,
  bigint,
  numeric,
  integer,
  jsonb,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
const id = () => uuid().primaryKey().defaultRandom(),
  u = () => uuid().notNull(),
  t = () => text().notNull(),
  money = () => numeric({ precision: 15, scale: 2 }).notNull(),
  time = () => timestamp({ withTimezone: true, mode: 'string' }),
  creation = () => time().notNull().defaultNow()
const base = () => ({ id: id(), tenant_id: u() }),
  custom = () => jsonb().$type<Record<string, string | boolean | number>>().notNull().default({})
export const tenants = pgTable('tenants', { id: id(), name: t() })
export const users = pgTable('users', {
  ...base(),
  email: t(),
  name: t(),
  role: t(),
  auth_provider: t().default('DEVICE'),
  access_id: u().defaultRandom(),
  avatar_url: text(),
  is_active: boolean().notNull().default(true),
  last_login_at: time(),
})
export const devices = pgTable('access_devices', {
  ...base(),
  user_id: u(),
  fingerprint: t(),
  label: t(),
  approved_at: creation(),
  expires_at: time()
    .notNull()
    .default(sql`now() + interval '90 days'`),
  revoked_at: time(),
})
export const projects = pgTable('projects', {
  ...base(),
  name: t(),
  city: t(),
  tf_mere: t(),
  archived_at: time(),
})
export const units = pgTable('units', {
  ...base(),
  project_id: u(),
  lot_code: t(),
  tf_individuel: text(),
  kind: t(),
  area: numeric({ precision: 10, scale: 2 }).notNull(),
  base_price: money(),
  status: t().default('AVAILABLE'),
  mortgage_status: t().default('FREE'),
  custom_data: custom(),
})
export const clients = pgTable('clients', { ...base(), name: t(), phone: text() })
export const notaries = pgTable('notaries', {
  ...base(),
  name: t(),
  city: t(),
  email: text(),
  phone: text(),
  archived_at: time(),
})
export const deals = pgTable('deals', {
  ...base(),
  unit_id: u(),
  client_id: u(),
  notary_id: u(),
  agreed_price: money(),
  status: t().default('DRAFT'),
  compromis_deadline: date(),
  cancellation_reason: text(),
  penalty_retained: money().default('0'),
  created_at: creation(),
  custom_data: custom(),
})
export const acts = pgTable('notary_acts', {
  ...base(),
  deal_id: u(),
  act_type: t(),
  ref_number: text(),
  dgi_receipt_number: text(),
  ancfcc_requisition_no: text(),
  sent_at: date().notNull(),
  reminded_at: date(),
  signed_at: date(),
  registered_at: date(),
  received_at: date(),
  cloudinary_public_id: text(),
  cloudinary_asset_id: text(),
  cloudinary_version: bigint({ mode: 'number' }),
  sha256_hash: text(),
  validated_at: time(),
  validated_by: uuid(),
  created_at: creation(),
  superseded_at: time(),
  custom_data: custom(),
})
export const payments = pgTable('payments', {
  ...base(),
  deal_id: u(),
  paid_at: date().notNull(),
  amount: money(),
  method: t(),
  reference: t(),
  is_escrow: boolean().notNull(),
  is_released: boolean().notNull(),
  released_at: date(),
  vat_rate: numeric({ precision: 5, scale: 2 }).notNull(),
  vat_amount: money().generatedAlwaysAs(sql`round(amount*vat_rate/(100+vat_rate),2)`),
})
export const encumbrances = pgTable('encumbrances', {
  ...base(),
  unit_id: u(),
  bank: t(),
  reference: t(),
  requested_at: date(),
  released_at: date(),
})
export const fields = pgTable('custom_field_definitions', {
  ...base(),
  entity_type: t(),
  field_key: t(),
  label: t(),
  field_type: t(),
  options: jsonb().$type<string[]>().notNull().default([]),
  is_archived: boolean().notNull().default(false),
  sort_order: integer().notNull().default(0),
})
export const views = pgTable('saved_views', {
  ...base(),
  user_id: u(),
  name: t(),
  entity_type: t(),
  hidden: jsonb().$type<string[]>().notNull(),
  archived_at: time(),
})
export const logs = pgTable('audit_logs', {
  ...base(),
  actor_id: uuid(),
  action: t(),
  entity: t(),
  record_id: uuid(),
  details: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  created_at: creation(),
})
