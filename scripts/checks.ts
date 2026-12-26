import { checkGuards } from './guards'
import pg from 'pg'
import { v2 as cloud } from 'cloudinary'
import { readAuthenticated, pdfHash } from '../lib/server/documents'

export async function checkDatabase(connectionString: string) {
  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 10000,
    query_timeout: 15000,
  })
  await client.connect()
  try {
    await client.query('BEGIN READ ONLY')
    const result = await client.query(`
      SELECT
        (SELECT NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
          FROM pg_roles WHERE rolname=current_user)
        AND NOT pg_has_role((SELECT datdba FROM pg_database WHERE datname=current_database()),'MEMBER')
        AND NOT has_table_privilege('public.audit_logs','UPDATE,DELETE,TRUNCATE')
        AND NOT EXISTS (SELECT FROM pg_namespace WHERE nspname='oro_preparation' AND has_schema_privilege(oid,'USAGE'))
        AND NOT bool_or(has_table_privilege(oid,'DELETE,TRUNCATE'))
        AND EXISTS(SELECT FROM pg_index WHERE indexrelid='public.uq_one_active_deal_per_unit'::regclass
          AND indrelid='public.deals'::regclass AND indisvalid AND indisunique AND indpred IS NOT NULL)
        AND count(*)=49
        AND bool_and(relrowsecurity AND relforcerowsecurity AND NOT pg_has_role(relowner,'MEMBER')
          AND has_table_privilege(oid,'SELECT')
          AND (relname='tenants' OR has_table_privilege(oid,'INSERT'))
          AND (relname IN ('audit_logs','tenants','agency_commission_settlements')
            OR has_table_privilege(oid,'UPDATE'))
          AND (relname<>'agency_commission_settlements'
            OR NOT has_table_privilege(oid,'UPDATE')))
        AS ok
      FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r'
        AND relname IN ('tenants','users','projects','units','clients','notaries','deals',
        'access_devices','notary_acts','payments','encumbrances','custom_field_definitions','saved_views','business_settings','reservation_options','waitlist_entries','prepared_notifications','vefa_profiles','vefa_profile_lines','project_compliance','construction_milestones','deal_installments','fund_calls','prenotations','bank_remittances','cheques','unit_titles','title_events','document_templates','generated_documents','portal_access','portal_requests','privacy_consents','idempotency_keys','delivery_checklists','delivery_checklist_items','sav_cases','fiscal_years','passkey_credentials','passkey_challenges','agencies','agency_allocations','deal_agency_attributions','agency_commission_settlements','launch_campaigns','eoi_entries','showcase_units','whatsapp_drafts','audit_logs')`)
    if (result.rows[0]?.ok !== true) throw Error('Rôle ou schéma incorrect')
    await checkGuards(client)
    await client.query('ROLLBACK')
  } finally {
    await client.end()
  }
}

export async function checkDocument(id: string, version: number, expected: string) {
  if (
    !/^immo\/(?:[A-Za-z0-9_-]+\/)+[A-Za-z0-9_-]+\.pdf$/.test(id) ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !/^[a-f0-9]{64}$/.test(expected)
  )
    throw Error('Paramètres de recette incorrects')
  if (pdfHash((await readAuthenticated(id, version)).bytes) !== expected)
    throw Error('Empreinte différente')
  for (const type of ['authenticated', 'upload']) {
    const url = cloud.url(id, { version, type, resource_type: 'raw', sign_url: false, secure: true })
    const response = await fetch(url, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    })
    await response.body?.cancel()
    if (![401, 403, 404].includes(response.status)) throw Error('Refus de lecture publique non établi')
  }
}
