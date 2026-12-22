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
  reservationOptions,
  waitlistEntries,
  preparedNotifications,
} from '../../db/schema'
import { sweepReservations } from './reservations'
import type { Tx, Actor } from './db'
import { can, today } from '../shared'
export async function snapshot(tx: Tx, user: Actor, orgs: { name: string; id: string }[]) {
  const { role, tenant_id: t, id } = user,
    finance = can(role, 'DAF', 'COMPTABLE'),
    commercial = role === 'COMMERCIAL',
    admin = role === 'ADMIN',
    vault = can(role, 'DAF', 'JURIDIQUE')
  // Expiration automatique des options/propositions et promotion de la
  // liste d'attente, dans la même transaction que la lecture.
  const { settings } = await sweepReservations(tx, t)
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
  const optionHolders = await tx
    .select({ id: reservationOptions.unit_id })
    .from(reservationOptions)
    .where(and(eq(reservationOptions.tenant_id, t), eq(reservationOptions.status, 'ACTIVE')))
  const waitlistHolders = await tx
    .select({ id: waitlistEntries.unit_id })
    .from(waitlistEntries)
    .where(
      and(eq(waitlistEntries.tenant_id, t), sql`${waitlistEntries.status} IN ('WAITING','OFFERED')`),
    )
  const busy = new Set([...holders, ...optionHolders].map((h) => h.id))
  const salesPipeline = new Set([...optionHolders, ...waitlistHolders].map((h) => h.id))
  const dealBusy = new Set(holders.map((h) => h.id))
  // Le commercial voit les lots disponibles et ceux de son pipeline de vente
  // (option ou liste d'attente en cours), mais pas les lots engagés dans un
  // dossier ; prix et statut seuls, sans colonnes personnalisées.
  const unitList = source
    .filter(
      (u) =>
        !commercial || (u.status === 'AVAILABLE' && (!dealBusy.has(u.id) || salesPipeline.has(u.id))),
    )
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
      .where(and(eq(views.tenant_id, t), eq(views.user_id, id), isNull(views.archived_at)))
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
    settings,
    options: can(role, 'DAF', 'JURIDIQUE', 'COMMERCIAL')
      ? await tx
          .select({
            id: reservationOptions.id,
            unit_id: reservationOptions.unit_id,
            client_id: reservationOptions.client_id,
            client_name: clients.name,
            client_phone: clients.phone,
            status: reservationOptions.status,
            agreed_price: reservationOptions.agreed_price,
            deposit_amount: reservationOptions.deposit_amount,
            starts_at: reservationOptions.starts_at,
            expires_at: reservationOptions.expires_at,
            decided_at: reservationOptions.decided_at,
            cancel_reason: reservationOptions.cancel_reason,
            deal_id: reservationOptions.deal_id,
            created_at: reservationOptions.created_at,
          })
          .from(reservationOptions)
          .innerJoin(
            clients,
            and(eq(clients.tenant_id, t), eq(clients.id, reservationOptions.client_id)),
          )
          .where(eq(reservationOptions.tenant_id, t))
          .orderBy(desc(reservationOptions.created_at))
          .limit(500)
      : [],
    waitlist: can(role, 'DAF', 'JURIDIQUE', 'COMMERCIAL')
      ? await tx
          .select({
            id: waitlistEntries.id,
            unit_id: waitlistEntries.unit_id,
            client_id: waitlistEntries.client_id,
            client_name: clients.name,
            client_phone: clients.phone,
            status: waitlistEntries.status,
            agreed_price: waitlistEntries.agreed_price,
            note: waitlistEntries.note,
            offered_at: waitlistEntries.offered_at,
            offer_expires_at: waitlistEntries.offer_expires_at,
            decided_at: waitlistEntries.decided_at,
            cancel_reason: waitlistEntries.cancel_reason,
            option_id: waitlistEntries.option_id,
            created_at: waitlistEntries.created_at,
          })
          .from(waitlistEntries)
          .innerJoin(clients, and(eq(clients.tenant_id, t), eq(clients.id, waitlistEntries.client_id)))
          .where(eq(waitlistEntries.tenant_id, t))
          .orderBy(asc(waitlistEntries.created_at), asc(waitlistEntries.id))
          .limit(500)
      : [],
    notifications: can(role, 'DAF', 'JURIDIQUE')
      ? await tx
          .select()
          .from(preparedNotifications)
          .where(eq(preparedNotifications.tenant_id, t))
          .orderBy(desc(preparedNotifications.prepared_at))
          .limit(200)
      : [],
    accessMode: mode(),
    audit,
    integrations: admin
      ? {
          postgres: true,
          cloudinary: !!(
            process.env.CLOUDINARY_CLOUD_NAME &&
            process.env.CLOUDINARY_API_KEY &&
            process.env.CLOUDINARY_API_SECRET
          ),
          // Présence d'un fournisseur déclaré, sans secret. Lot 2 : les
          // relances restent préparées et journalisées, jamais envoyées.
          notifications: !!process.env.NOTIFICATION_PROVIDER,
        }
      : null,
  }
}
export type Data = Awaited<ReturnType<typeof snapshot>>
