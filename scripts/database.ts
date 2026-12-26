import 'dotenv/config'
import pg from 'pg'
import { readFile, readdir } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { drizzle } from 'drizzle-orm/node-postgres'
import { context } from '../lib/server/db'
import { tenants, users } from '../db/schema'
import type { Tx } from '../lib/server/db'
export async function withOwner<T>(run: (c: pg.Client) => Promise<T>) {
  if (!process.env.DIRECT_URL) throw Error('DIRECT_URL manquante')
  const c = new pg.Client({ connectionString: process.env.DIRECT_URL })
  await c.connect()
  try {
    return await run(c)
  } finally {
    await c.end()
  }
}
export async function migrate() {
  const direct = new URL(process.env.DIRECT_URL || '')
  const runtime = new URL(process.env.DATABASE_URL || '')
  if (direct.pathname !== runtime.pathname || !direct.pathname.slice(1)) {
    throw Error('DIRECT_URL et DATABASE_URL doivent cibler la même base explicite')
  }
  if (direct.hostname.endsWith('.neon.tech') || runtime.hostname.endsWith('.neon.tech')) {
    if (
      direct.hostname.includes('-pooler.') ||
      direct.hostname !== runtime.hostname.replace('-pooler.', '.')
    ) {
      throw Error('Vérifier la correspondance des points de connexion Neon direct et pooled')
    }
  }
  await withOwner(async (c) => {
    await c.query('begin')
    await c.query("select pg_advisory_xact_lock(hashtext('oro_stocks/schema'))")
    await c.query(
      'create table if not exists ps_migrations(name text primary key, hash text not null, applied_at timestamptz default now())',
    )
    for (const name of (await readdir('db/migrations')).filter((f) => f.endsWith('.sql')).sort()) {
      const source = await readFile('db/migrations/' + name, 'utf8')
      const hash = createHash('sha256').update(source).digest('hex')
      const prior = (await c.query('select hash from ps_migrations where name=$1', [name])).rows[0]
      if (prior && prior.hash !== hash) throw Error('Migration modifiée après application ' + name)
      if (!prior) {
        await c.query(source)
        await c.query('insert into ps_migrations(name,hash) values ($1,$2)', [name, hash])
        console.log('Migration appliquée', name)
      }
    }
    const role = decodeURIComponent(runtime.username)
    if (!/^[a-zA-Z0-9_]+$/.test(role)) throw Error('Nom de rôle invalide')
    const info = (
      await c.query(
        `select rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,
        pg_has_role(oid,current_user,'MEMBER') as owner,
        pg_has_role(oid,(select datdba from pg_database where datname=current_database()),'MEMBER') as dbowner
        from pg_roles where rolname=$1`,
        [role],
      )
    ).rows[0]
    if (
      !info ||
      info.rolsuper ||
      info.rolbypassrls ||
      info.owner ||
      info.dbowner ||
      info.rolcreatedb ||
      info.rolcreaterole ||
      info.rolreplication
    )
      throw Error('Utiliser un rôle applicatif distinct, sans privilèges administratifs ni BYPASSRLS')
    const app = pg.escapeIdentifier(role)
    await c.query(`grant usage on schema public to ${app};
 grant select on tenants to ${app};
 grant select,insert,update on access_devices,users,projects,units,clients,notaries,deals,notary_acts,payments,encumbrances,custom_field_definitions,saved_views,business_settings,reservation_options,waitlist_entries,prepared_notifications,vefa_profiles,vefa_profile_lines,project_compliance,construction_milestones,deal_installments,fund_calls,prenotations,bank_remittances,cheques,unit_titles,title_events,document_templates,generated_documents,portal_access,portal_requests,privacy_consents to ${app};
 grant select,insert on audit_logs to ${app};
 grant select,insert,update on idempotency_keys to ${app};
 grant select on stock_anomalies to ${app};
 grant select,insert,update on delivery_checklists,delivery_checklist_items,sav_cases to ${app};
 grant select,insert,update on fiscal_years,passkey_credentials,passkey_challenges to ${app};
 grant select,insert,update on agencies,agency_allocations,deal_agency_attributions,launch_campaigns,eoi_entries,showcase_units,whatsapp_drafts to ${app};
 grant select,insert on agency_commission_settlements to ${app};
 grant usage,select on sequence eoi_entries_queue_seq_seq to ${app};`)
    await c.query('commit')
  })
}
export async function initCompany(tx: Tx, name: string, email: string, adminName = 'Administration') {
  const tenant_id = randomUUID(),
    id = randomUUID()
  await context(tx, tenant_id)
  await tx.insert(tenants).values({ id: tenant_id, name })
  await tx.insert(users).values({ id, tenant_id, name: adminName, email, role: 'ADMIN' })
  await context(tx, tenant_id, id)
  return { id, tenant_id, name: adminName, email, role: 'ADMIN' }
}
export async function ownerTx<T>(fn: (tx: Tx) => Promise<T>) {
  return withOwner((c) => drizzle(c).transaction(fn))
}
