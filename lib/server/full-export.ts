import JSZip from 'jszip'
import { eq } from 'drizzle-orm'
import * as schema from '../../db/schema'
import { buildFullExport } from '../import-export'
import { allow } from '../shared'
import { noStore } from './http'
import type { Actor, Tx } from './db'

// Export complet anti-lock-in branché : lecture strictement limitée à la
// société de l'acteur, rôle DAF/ADMIN, secrets retirés par buildFullExport,
// manifeste honnête si une entité dépasse la borne de lecture.
const TABLES = [
  ['projects', schema.projects],
  ['units', schema.units],
  ['clients', schema.clients],
  ['notaries', schema.notaries],
  ['deals', schema.deals],
  ['notary_acts', schema.acts],
  ['payments', schema.payments],
  ['encumbrances', schema.encumbrances],
  ['custom_field_definitions', schema.fields],
  ['saved_views', schema.views],
  ['audit_logs', schema.logs],
  ['business_settings', schema.businessSettings],
  ['reservation_options', schema.reservationOptions],
  ['waitlist_entries', schema.waitlistEntries],
  ['prepared_notifications', schema.preparedNotifications],
  ['vefa_profiles', schema.vefaProfiles],
  ['vefa_profile_lines', schema.vefaProfileLines],
  ['project_compliance', schema.projectCompliance],
  ['construction_milestones', schema.constructionMilestones],
  ['deal_installments', schema.dealInstallments],
  ['fund_calls', schema.fundCalls],
  ['prenotations', schema.prenotations],
  ['bank_remittances', schema.bankRemittances],
  ['cheques', schema.cheques],
  ['unit_titles', schema.unitTitles],
  ['title_events', schema.titleEvents],
  ['document_templates', schema.documentTemplates],
  ['generated_documents', schema.generatedDocuments],
  ['portal_access', schema.portalAccess],
  ['portal_requests', schema.portalRequests],
  ['privacy_consents', schema.privacyConsents],
  ['delivery_checklists', schema.deliveryChecklists],
  ['delivery_checklist_items', schema.deliveryChecklistItems],
  ['sav_cases', schema.savCases],
  ['fiscal_years', schema.fiscalYears],
  ['users', schema.users],
  ['agencies', schema.agencies],
  ['agency_allocations', schema.agencyAllocations],
  ['deal_agency_attributions', schema.dealAgencyAttributions],
  ['agency_commission_settlements', schema.agencyCommissionSettlements],
  ['launch_campaigns', schema.launchCampaigns],
  ['eoi_entries', schema.eoiEntries],
  ['showcase_units', schema.showcaseUnits],
  ['whatsapp_drafts', schema.whatsappDrafts],
] as const

const LIMIT = 100_000

export async function exportFull(tx: Tx, user: Actor) {
  allow(user.role, 'DAF')
  const [company] = await tx
    .select({ name: schema.tenants.name })
    .from(schema.tenants)
    .where(eq(schema.tenants.id, user.tenant_id))
  const entities: Record<string, Record<string, unknown>[]> = {}
  const truncated: string[] = []
  for (const [name, table] of TABLES) {
    const rows = await tx
      .select()
      .from(table as never)
      .where(eq((table as unknown as { tenant_id: typeof schema.projects.tenant_id }).tenant_id, user.tenant_id))
      .limit(LIMIT + 1)
    if (rows.length > LIMIT) truncated.push(name)
    entities[name] = rows.slice(0, LIMIT) as Record<string, unknown>[]
  }
  const full = buildFullExport(entities, {
    company: company?.name,
    sourceVersion: process.env.npm_package_version,
    truncatedEntities: truncated,
  })
  const zip = new JSZip()
  for (const file of full.files) zip.file(file.name, file.content)
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  await tx.insert(schema.logs).values({
    tenant_id: user.tenant_id,
    actor_id: user.id,
    entity: 'full_export',
    action: 'EXPORT_FULL',
    details: {
      rows: full.manifest.totalRows,
      complete: full.manifest.complete,
      truncated: full.manifest.truncatedEntities,
      excludedSensitiveKeys: full.manifest.excludedSensitiveKeys,
    },
  })
  return new Response(bytes as BodyInit, {
    headers: {
      ...noStore,
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="ORO-STOCKS-export-complet.zip"',
    },
  })
}
