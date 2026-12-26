import type pg from 'pg'

// Ordre des dépendances de restauration. Le schéma de préparation reste hors application.
export const tables = [
  'tenants',
  'users',
  'access_devices',
  'projects',
  'units',
  'clients',
  'notaries',
  'deals',
  'notary_acts',
  'payments',
  'encumbrances',
  'custom_field_definitions',
  'saved_views',
  'business_settings',
  'reservation_options',
  'waitlist_entries',
  'prepared_notifications',
  'vefa_profiles',
  'vefa_profile_lines',
  'project_compliance',
  'construction_milestones',
  'deal_installments',
  'fund_calls',
  'prenotations',
  'bank_remittances',
  'cheques',
  'unit_titles',
  'title_events',
  'document_templates',
  'generated_documents',
  'portal_access',
  'portal_requests',
  'privacy_consents',
  // P1 1.10.0, P2 1.11/1.12.0, 1.13.0, P3 1.14.0 : tables ajoutées après
  // le lot 5, dans l'ordre des dépendances de restauration. Elles étaient
  // absentes de la sauvegarde et du contrôle des politiques (correctif
  // 1.14.0, cause probable d'échec CI 1.13.0 via les contrôles de schéma).
  'idempotency_keys',
  'delivery_checklists',
  'delivery_checklist_items',
  'sav_cases',
  'fiscal_years',
  'passkey_credentials',
  'passkey_challenges',
  'agencies',
  'agency_allocations',
  'deal_agency_attributions',
  'agency_commission_settlements',
  'launch_campaigns',
  'eoi_entries',
  'showcase_units',
  'whatsapp_drafts',
  'audit_logs',
] as const
// Tables ajoutées au lot 2 : absentes des sauvegardes antérieures, qui restent
// restaurables (compteur à zéro, aucun fichier attendu).
export const lot2Tables = [
  'business_settings',
  'reservation_options',
  'waitlist_entries',
  'prepared_notifications',
] as const
// Tables ajoutées au lot 3 : absentes des sauvegardes antérieures, qui restent
// restaurables (compteur à zéro, aucun fichier attendu).
export const lot3Tables = [
  'vefa_profiles',
  'vefa_profile_lines',
  'project_compliance',
  'construction_milestones',
  'deal_installments',
  'fund_calls',
  'prenotations',
] as const
// Tables ajoutées au lot 4 : absentes des sauvegardes antérieures, qui restent
// restaurables (compteur à zéro, aucun fichier attendu).
export const lot4Tables = ['bank_remittances', 'cheques'] as const
// Tables ajoutées au lot 5 : absentes des sauvegardes antérieures, qui restent
// restaurables (compteur à zéro, aucun fichier attendu).
export const lot5Tables = [
  'unit_titles',
  'title_events',
  'document_templates',
  'generated_documents',
  'portal_access',
  'portal_requests',
  'privacy_consents',
] as const
// Tables postérieures au lot 5 : absentes des sauvegardes antérieures, qui
// restent restaurables (compteur à zéro, aucun fichier attendu).
export const laterTables = [
  'idempotency_keys',
  'delivery_checklists',
  'delivery_checklist_items',
  'sav_cases',
  'fiscal_years',
  'passkey_credentials',
  'passkey_challenges',
  'agencies',
  'agency_allocations',
  'deal_agency_attributions',
  'agency_commission_settlements',
  'launch_campaigns',
  'eoi_entries',
  'showcase_units',
  'whatsapp_drafts',
] as const
export type Table = (typeof tables)[number]
export async function checkGuards(c: pg.Client) {
  const policies = await c.query(
    `select tablename,policyname,qual,with_check,permissive,cmd from pg_policies
where schemaname='public' and tablename=any($1) and roles='{public}'`,
    [tables],
  )
  const total = await c.query(
    `select count(*)::int as n from pg_policies where schemaname='public' and tablename=any($1)`,
    [tables],
  )
  if (total.rows[0].n !== tables.length + 4 || policies.rowCount !== total.rows[0].n)
    throw Error('Politiques inattendues')
  function policy(table: Table, name: string, expression: string, mode = 'PERMISSIVE', command = 'ALL') {
    if (
      !policies.rows.some(
        (p) =>
          p.tablename === table &&
          p.policyname === name &&
          p.qual === expression &&
          p.with_check === (command === 'SELECT' ? null : expression) &&
          p.permissive === mode &&
          p.cmd === command,
      )
    )
      throw Error('Cloisonnement incorrect')
  }
  for (const t of tables)
    if (t === 'tenants') policy(t, 'tenant_context', '(id = ps_tenant())')
    else policy(t, 'isolation', '(tenant_id = ps_tenant())')
  policy(
    'users',
    'login_lookup',
    "((email = current_setting('app.email'::text, true)) AND is_active)",
    'PERMISSIVE',
    'SELECT',
  )
  policy('saved_views', 'my_views', '(user_id = ps_actor())', 'RESTRICTIVE')
  policy(
    'business_settings',
    'showcase_lookup',
    '(public_showcase AND (public_showcase_slug = ps_showcase_slug()))',
    'PERMISSIVE',
    'SELECT',
  )
  policy(
    'portal_access',
    'portal_lookup',
    "((token_hash = ps_portal_hash()) AND (status = 'ACTIVE'::text))",
    'PERMISSIVE',
    'SELECT',
  )

  const active =
    await c.query(`select c.relname,t.tgname,p.proname from pg_trigger t join pg_class c on c.oid=t.tgrelid
 join pg_proc p on p.oid=t.tgfoid where c.relnamespace='public'::regnamespace and p.pronamespace=c.relnamespace
 and not t.tgisinternal and t.tgenabled in ('O','A')`)
  const needed = [
    ['audit_logs', 'no_rewrite', 'ps_block'],
    ['audit_logs', 'notify_after_change', 'ps_after_change'],
    ['deals', 'deal_guard', 'ps_deal_guard'],
    ['units', 'unit_guard', 'ps_unit_guard'],
    ['notary_acts', 'check_stage', 'ps_check_act'],
    ['notary_acts', 'trg_notary_act_validated', 'ps_apply_act'],
    ['encumbrances', 'mortgage_sync', 'ps_mortgage'],
    ['payments', 'check_payment', 'ps_cash'],
    ['users', 'disable_access', 'ps_remove_devices'],
    ['reservation_options', 'option_guard', 'ps_option_guard'],
    ['waitlist_entries', 'waitlist_guard', 'ps_waitlist_guard'],
    ['prepared_notifications', 'notification_guard', 'ps_notification_guard'],
    ['vefa_profiles', 'vefa_profile_guard', 'ps_vefa_profile_guard'],
    ['vefa_profile_lines', 'vefa_line_guard', 'ps_vefa_line_guard'],
    ['construction_milestones', 'milestone_guard', 'ps_milestone_guard'],
    ['deal_installments', 'installment_guard', 'ps_installment_guard'],
    ['fund_calls', 'fund_call_guard', 'ps_fund_call_guard'],
    ['cheques', 'cheque_guard', 'ps_cheque_guard'],
    ['bank_remittances', 'remittance_guard', 'ps_remittance_guard'],
    ['units', 'unit_title_seed', 'ps_unit_title_seed'],
    ['unit_titles', 'unit_title_guard', 'ps_unit_title_guard'],
    ['unit_titles', 'unit_title_sync', 'ps_unit_title_sync'],
    ['title_events', 'title_events_append_only', 'ps_append_only'],
    ['privacy_consents', 'privacy_consents_append_only', 'ps_append_only'],
    ['generated_documents', 'generated_document_guard', 'ps_generated_document_guard'],
    ['portal_access', 'portal_access_guard', 'ps_portal_access_guard'],
    ['portal_requests', 'portal_request_guard', 'ps_portal_request_guard'],
    ['delivery_checklists', 'delivery_guard', 'ps_delivery_guard'],
    ['delivery_checklist_items', 'delivery_guard', 'ps_delivery_guard'],
    ['sav_cases', 'delivery_guard', 'ps_delivery_guard'],
    ...[
      'agencies',
      'agency_allocations',
      'deal_agency_attributions',
      'agency_commission_settlements',
      'launch_campaigns',
      'eoi_entries',
      'showcase_units',
      'whatsapp_drafts',
    ].map((t) => [t, 'commercial_guard', 'ps_commercial_guard']),
    ['agency_commission_settlements', 'settlements_no_delete', 'ps_block'],
    // audit_change partout sauf tenants/audit_logs et les tables passkeys
    // (identifiants/défis sensibles, volontairement hors journal valeurs).
    ...tables
      .filter(
        (t) =>
          t !== 'tenants' &&
          t !== 'audit_logs' &&
          t !== 'passkey_credentials' &&
          t !== 'passkey_challenges',
      )
      .map((t) => [t, 'audit_change', 'ps_log']),
  ]
  for (const [table, name, fn] of needed)
    if (!active.rows.some((r) => r.relname === table && r.tgname === name && r.proname === fn))
      throw Error('Déclencheur absent ou inactif')
  const indexes =
    await c.query(`select indexrelid::regclass::text as name,pg_get_indexdef(indexrelid) as def
from pg_index where indisvalid and indisunique and indisready and indpred is not null`)
  for (const [name, def] of [
    [
      'uq_one_active_deal_per_unit',
      "deals USING btree (tenant_id, unit_id) WHERE (status = ANY (ARRAY['DRAFT'::text, 'ACTIVE'::text]))",
    ],
    [
      'uq_pending_act',
      'notary_acts USING btree (tenant_id, deal_id) WHERE ((validated_at IS NULL) AND (superseded_at IS NULL))',
    ],
    [
      'uq_validated_stage',
      'notary_acts USING btree (tenant_id, deal_id, act_type) WHERE ((validated_at IS NOT NULL) AND (undone_at IS NULL))',
    ],
    ['one_unreleased', 'encumbrances USING btree (tenant_id, unit_id) WHERE (released_at IS NULL)'],
    [
      'uq_one_active_option_per_unit',
      "reservation_options USING btree (tenant_id, unit_id) WHERE (status = 'ACTIVE'::text)",
    ],
    [
      'uq_one_offered_waitlist_per_unit',
      "waitlist_entries USING btree (tenant_id, unit_id) WHERE (status = 'OFFERED'::text)",
    ],
    [
      'uq_live_waitlist_client_per_unit',
      "waitlist_entries USING btree (tenant_id, unit_id, client_id) WHERE (status = ANY (ARRAY['WAITING'::text, 'OFFERED'::text]))",
    ],
    [
      'uq_prepared_notification_dedupe',
      "prepared_notifications USING btree (tenant_id, dedupe_key) WHERE (status = 'PREPARED'::text)",
    ],
    [
      'uq_one_active_vefa_profile_per_project',
      "vefa_profiles USING btree (tenant_id, project_id) WHERE ((status = 'ACTIVE'::text) AND (project_id IS NOT NULL))",
    ],
    [
      'uq_one_active_vefa_profile_per_tenant',
      "vefa_profiles USING btree (tenant_id) WHERE ((status = 'ACTIVE'::text) AND (project_id IS NULL))",
    ],
    [
      'uq_active_vefa_line_key',
      'vefa_profile_lines USING btree (tenant_id, profile_id, milestone_key) WHERE is_active',
    ],
    [
      'uq_live_milestone_key',
      "construction_milestones USING btree (tenant_id, project_id, milestone_key) WHERE (status <> 'CANCELLED'::text)",
    ],
    [
      'uq_one_issued_call_per_installment',
      "fund_calls USING btree (tenant_id, installment_id) WHERE (status = 'ISSUED'::text)",
    ],
    [
      'uq_live_cheque_number',
      "cheques USING btree (tenant_id, lower(TRIM(BOTH FROM bank)), upper(TRIM(BOTH FROM cheque_number))) WHERE (status <> 'CANCELLED'::text)",
    ],
    [
      'uq_one_active_portal_per_deal',
      "portal_access USING btree (tenant_id, deal_id) WHERE (status = 'ACTIVE'::text)",
    ],
    [
      'uq_active_document_template_name',
      'document_templates USING btree (tenant_id, lower(TRIM(BOTH FROM name))) WHERE is_active',
    ],
    [
      'uq_unit_title_tf',
      'unit_titles USING btree (tenant_id, tf_individuel) WHERE (tf_individuel IS NOT NULL)',
    ],
    [
      'uq_live_device',
      'access_devices USING btree (tenant_id, user_id, fingerprint) WHERE (revoked_at IS NULL)',
    ],
  ])
    if (
      !indexes.rows.some(
        (r) => r.name === name && r.def === 'CREATE UNIQUE INDEX ' + name + ' ON public.' + def,
      )
    )
      throw Error('Index métier non conforme')
}
