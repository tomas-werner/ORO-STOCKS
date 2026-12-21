import pg from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql, eq, and } from 'drizzle-orm'
import { users, tenants } from '../../db/schema'
import { Fault, check } from '../shared'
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
export type Principal = { email: string; sub: string; tenant?: string }
export type Actor = { id: string; tenant_id: string; name: string; role: string; email: string }
export async function context(tx: Tx, tenant: string, actor = '') {
  await tx.execute(
    sql`select set_config('app.tenant',${tenant},true),set_config('app.actor',${actor},true),set_config('app.email','',true)`,
  )
}
export async function memberships(tx: Tx, email: string, sub: string, login = false) {
  await tx.execute(sql`select set_config('app.email',${email},true)`)
  return (
    await tx
      .select()
      .from(users)
      .where(and(eq(users.email, email), eq(users.is_active, true)))
      .orderBy(users.tenant_id)
  ).filter((u) => u.google_sub === sub || (login && !u.google_sub))
}
export async function login(email: string, sub: string, picture: string | null, verified: boolean) {
  email = email.trim().toLowerCase()
  if (!verified || !sub || !/^[^@ ]+@gmail\.com$/.test(email)) return false
  return db().transaction(async (tx) => {
    const list = await memberships(tx, email, sub, true)
    let found = false
    for (const u of list) {
      await context(tx, u.tenant_id, u.id)
      const rows = await tx
        .update(users)
        .set({ google_sub: sub, avatar_url: picture, last_login_at: sql`now()` })
        .where(
          and(
            eq(users.id, u.id),
            eq(users.tenant_id, u.tenant_id),
            eq(users.is_active, true),
            sql`(google_sub is null or google_sub=${sub})`,
          ),
        )
        .returning({ id: users.id })
      if (rows.length) found = true
    }
    return found
  })
}
export async function scoped<T>(
  who: Principal,
  fn: (tx: Tx, user: Actor, orgs: { name: string; id: string }[]) => Promise<T>,
) {
  return db().transaction(async (tx) => {
    const list = await memberships(tx, who.email, who.sub)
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
          eq(users.google_sub, who.sub),
          eq(users.is_active, true),
        ),
      )
      .for('share')
    check(user, 'Accès retiré', 403)
    return fn(tx, user, orgs)
  })
}
