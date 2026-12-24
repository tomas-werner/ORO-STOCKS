import pg from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql, eq, and, isNull, gt } from 'drizzle-orm'
import { devices, users, tenants } from '../../db/schema'
import { Fault, check } from '../shared'
import { verifyUserTotp } from './totp'
const globalPg = globalThis as typeof globalThis & { promoPool?: pg.Pool }
export function db() {
  if (!process.env.DATABASE_URL) throw new Fault('Connexion PostgreSQL à configurer', 503)
  if (!globalPg.promoPool) {
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.PG_POOL_SIZE || 5),
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 15000,
    })
    // pg retire les connexions inactives interrompues. Ne jamais journaliser le client ni son URL.
    pool.on('error', (err) => {
      const code = (err as { code?: string }).code
      if (code === '57P01' && process.env.PS_DEMO === '1') return
      console.warn(
        'Connexion PostgreSQL inactive interrompue',
        code && /^[A-Z0-9_]{2,24}$/.test(code) ? code : 'inconnu',
      )
    })
    globalPg.promoPool = pool
  }
  return drizzle(globalPg.promoPool)
}
export async function closePool() {
  await globalPg.promoPool?.end()
  delete globalPg.promoPool
}
export type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0]
export type Access = { mode: 'local' | 'device'; grants: string[]; fingerprint?: string }
export type Principal = { email: string; tenant?: string; access: Access }
export type Actor = { id: string; tenant_id: string; name: string; role: string; email: string }
export async function context(tx: Tx, tenant: string, actor = '') {
  await tx.execute(
    sql`select set_config('app.tenant',${tenant},true),set_config('app.actor',${actor},true),set_config('app.email','',true)`,
  )
}
async function active(tx: Tx, email: string) {
  await tx.execute(sql`select set_config('app.email',${email},true)`)
  return await tx
    .select()
    .from(users)
    .where(and(eq(users.email, email), eq(users.is_active, true)))
    .orderBy(users.tenant_id)
}
async function authorized(tx: Tx, email: string, access: Access, signingIn = false, totpCode?: string) {
  const list = []
  for (const u of await active(tx, email)) {
    await context(tx, u.tenant_id, u.id)
    const [current] = await tx
      .select()
      .from(users)
      .where(
        and(
          eq(users.id, u.id),
          eq(users.tenant_id, u.tenant_id),
          eq(users.email, email),
          eq(users.is_active, true),
        ),
      )
      .for(signingIn ? 'update' : 'share')
    if (!current) continue
    let grant = current.access_id
    if (access.mode === 'device') {
      if (!access.fingerprint) continue
      const [device] = await tx
        .select({ id: devices.id })
        .from(devices)
        .where(
          and(
            eq(devices.tenant_id, u.tenant_id),
            eq(devices.user_id, u.id),
            eq(devices.fingerprint, access.fingerprint),
            isNull(devices.revoked_at),
            gt(devices.expires_at, sql`now()`),
          ),
        )
        .for('share')
      if (!device) continue
      grant = device.id
    }
    if (!signingIn && !access.grants.includes(grant)) continue
    if (signingIn) {
      // Second facteur : si activé pour cette société, un code TOTP valide
      // et non rejoué est exigé ; sinon cette société n'est pas accordée
      // (les sociétés sans TOTP de la même adresse restent accessibles).
      let counter: number | null = null
      if (current.totp_enabled_at) {
        counter = verifyUserTotp(u.tenant_id, current, totpCode)
        if (counter === null) continue
      }
      await tx
        .update(users)
        .set({
          auth_provider: access.mode === 'local' ? 'LOCAL' : 'DEVICE',
          last_login_at: sql`now()`,
          ...(counter !== null ? { totp_last_counter: counter } : {}),
        })
        .where(and(eq(users.tenant_id, u.tenant_id), eq(users.id, u.id)))
    }
    list.push({ ...current, grant })
  }
  return list
}
export async function demoAccount(email: string): Promise<Principal> {
  const url = new URL(process.env.DATABASE_URL || '')
  check(
    url.hostname === '127.0.0.1' &&
      url.pathname === '/oro_stocks_demo' &&
      process.env.NODE_ENV !== 'production',
    'Base de recette locale uniquement',
    403,
  )
  const grants = await db().transaction(async (tx) => (await active(tx, email)).map((u) => u.access_id))
  return { email, access: { mode: 'local', grants } }
}
export async function startAccess(email: string, access: Access, totpCode?: string) {
  return db().transaction(async (tx) =>
    (await authorized(tx, email, access, true, totpCode)).map((u) => u.grant),
  )
}
export async function scoped<T>(
  who: Principal,
  fn: (tx: Tx, user: Actor, orgs: { name: string; id: string }[]) => Promise<T>,
) {
  return db().transaction(async (tx) => {
    const list = await authorized(tx, who.email, who.access)
    const selected = who.tenant ? list.find((x) => x.tenant_id === who.tenant) : list[0]
    check(selected, 'Compte inactif ou société non autorisée', 403)
    const orgs = []
    for (const m of list) {
      await context(tx, m.tenant_id, m.id)
      const [row] = await tx.select().from(tenants).where(eq(tenants.id, m.tenant_id))
      if (row) orgs.push(row)
    }
    await context(tx, selected.tenant_id, selected.id)
    const [user] = await tx
      .select({
        id: users.id,
        tenant_id: users.tenant_id,
        name: users.name,
        email: users.email,
        role: users.role,
      })
      .from(users)
      .where(
        and(
          eq(users.id, selected.id),
          eq(users.tenant_id, selected.tenant_id),
          eq(users.email, who.email),
          eq(users.is_active, true),
        ),
      )
      .for('share')
    check(user, 'Accès retiré', 403)
    return fn(tx, user, orgs)
  })
}
