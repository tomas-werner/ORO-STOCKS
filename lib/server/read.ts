import { mode } from './mode'
import { gt, isNull, sql, and, desc, eq, asc, inArray } from 'drizzle-orm'
import {
  projects,
  units,
  notaries,
  clients,
  deals,
  acts,
  payments,
  logs,
  fields,
  views,
  encumbrances,
  devices,
  users,
} from '../../db/schema'
import type { Tx, Actor } from './db'
import { can, today } from '../shared'
export async function snapshot(tx: Tx, user: Actor, orgs: { name: string; id: string }[]) {
  const { role, tenant_id: t, id } = user,
    finance = can(role, 'DAF', 'COMPTABLE'),
    commercial = role === 'COMMERCIAL',
    admin = role === 'ADMIN',
    vault = can(role, 'DAF', 'JURIDIQUE')
  const projectList = await tx
    .select()
    .from(projects)
    .where(eq(projects.tenant_id, t))
    .orderBy(projects.name)
  const source = await tx.select().from(units).where(eq(units.tenant_id, t)).orderBy(units.lot_code)
  const holders = await tx
    .select({ id: deals.unit_id })
    .from(deals)
    .where(and(eq(deals.tenant_id, t), inArray(deals.status, ['DRAFT', 'ACTIVE'])))
  const busy = new Set(holders.map((h) => h.id))
  const unitList = source
    .filter((u) => !commercial || (u.status === 'AVAILABLE' && !busy.has(u.id)))
    .map((u) => ({
      ...u,
      reserved: u.status === 'AVAILABLE' && busy.has(u.id),
      custom_data: commercial ? {} : u.custom_data,
    }))
  const notaryList = await tx
    .select()
    .from(notaries)
    .where(eq(notaries.tenant_id, t))
    .orderBy(notaries.name)
  const dealList = commercial
    ? []
    : await tx.select().from(deals).where(eq(deals.tenant_id, t)).orderBy(desc(deals.created_at))
  const actList = !vault
    ? []
    : await tx.select().from(acts).where(eq(acts.tenant_id, t)).orderBy(desc(acts.created_at))
  const definitions = commercial
    ? []
    : await tx
        .select()
        .from(fields)
        .where(eq(fields.tenant_id, t))
        .orderBy(asc(fields.sort_order), fields.label)
  const team = admin
    ? await tx
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          is_active: users.is_active,
          last_login_at: users.last_login_at,
        })
        .from(users)
        .where(eq(users.tenant_id, t))
        .orderBy(users.name)
    : []
  const audit = can(role, 'DAF')
    ? await tx
        .select({
          id: logs.id,
          entity: logs.entity,
          record_id: logs.record_id,
          actor: users.name,
          action: logs.action,
          created_at: logs.created_at,
          details: logs.details,
        })
        .from(logs)
        .leftJoin(users, and(eq(users.id, logs.actor_id), eq(users.tenant_id, t)))
        .where(eq(logs.tenant_id, t))
        .orderBy(desc(logs.created_at))
        .limit(admin ? 500 : 8)
    : []
  return {
    user,
    orgs,
    day: today(),
    projects: projectList,
    units: unitList,
    notaries: notaryList.map((n) => (commercial ? { ...n, phone: null, email: null } : n)),
    clients: commercial ? [] : await tx.select().from(clients).where(eq(clients.tenant_id, t)),
    deals: dealList,
    acts: actList,
    payments: finance
      ? await tx.select().from(payments).where(eq(payments.tenant_id, t)).orderBy(desc(payments.paid_at))
      : [],
    mortgages: vault
      ? await tx
          .select()
          .from(encumbrances)
          .where(eq(encumbrances.tenant_id, t))
          .orderBy(desc(encumbrances.released_at))
      : [],
    fields: definitions.filter((f) => admin || !f.is_archived),
    views: await tx
      .select()
      .from(views)
      .where(and(eq(views.tenant_id, t), eq(views.user_id, id)))
      .orderBy(views.name),
    team,
    devices: admin
      ? await tx
          .select({
            id: devices.id,
            user_id: devices.user_id,
            label: devices.label,
            approved_at: devices.approved_at,
            expires_at: devices.expires_at,
          })
          .from(devices)
          .where(
            and(
              eq(devices.tenant_id, t),
              isNull(devices.revoked_at),
              gt(devices.expires_at, sql`now()`),
            ),
          )
          .orderBy(desc(devices.approved_at))
      : [],
    accessMode: mode(),
    audit,
    integrations: admin
      ? {
          postgres: true,
          google: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
          cloudinary: !!(
            process.env.CLOUDINARY_CLOUD_NAME &&
            process.env.CLOUDINARY_API_KEY &&
            process.env.CLOUDINARY_API_SECRET
          ),
        }
      : null,
  }
}
export type Data = Awaited<ReturnType<typeof snapshot>>
