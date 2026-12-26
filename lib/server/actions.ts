import { mode } from './mode'
import { approve, revoke } from './devices'
import { address } from './pairing'
import { z } from 'zod'
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm'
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
  logs,
  businessSettings,
  reservationOptions,
  waitlistEntries,
  preparedNotifications,
  vefaProfiles,
  vefaProfileLines,
  projectCompliance,
  constructionMilestones,
  prenotations,
  documentTemplates,
  generatedDocuments,
  portalAccess,
  portalRequests,
  privacyConsents,
} from '../../db/schema'
import {
  allow,
  check,
  today,
  kinds,
  roles,
  scopes,
  types,
  stages,
  norm,
  unknownTemplateKeys,
} from '../shared'
import {
  getSettings,
  lockReservations,
  prepareDueNotaryReminders,
  prepareNotaryReminder,
  promoteWaitlist,
  sweepReservations,
  unitFree,
} from './reservations'
import {
  cancelFundCall,
  generateSchedule,
  issueCallsForMilestone,
  issueFundCall,
  lockVefa,
  prenotationState,
} from './vefa'
import { slugKey } from '../vefa'
import {
  cancelCheque,
  cancelRemittance,
  chequeOutcome,
  createCheque,
  createRemittance,
  liveCheques,
} from './collections'
import { asCents } from '../shared'
import { saveTitle, addTitleEvent } from './titles'
import { generateDocument, validateTemplateText } from './generated'
import { createPortalAccess } from './portal'
import { decryptCin, encryptCin } from './privacy'
import { getSettings as settingsOf } from './reservations'
import { maskCin } from '../privacy'
import { orphanCleanupDecision } from '../orphans'
import { cleanupOrphans } from './orphans'
import {
  addChecklistItem,
  createChecklist,
  createSavCase,
  recordPv,
  transitionChecklist,
  transitionSavCase,
  updateChecklistItem,
  updateDeliverySettings,
} from './delivery'
import { closeFiscalYear, createFiscalYear, reopenFiscalYear } from './fiscal'
import {
  archiveAgency,
  cancelAllocation,
  createAgency,
  createAllocation,
  createAttribution,
  createCampaign,
  createEoiEntry,
  createSettlement,
  createWhatsappDraft,
  discardWhatsappDraft,
  setShowcaseUnit,
  transitionCampaign,
  transitionEoiEntry,
  updateCommercialFlags,
} from './commercial'
import {
  escrowReleaseDecision,
  restoredState,
  undoResiliationDecision,
} from '../cancellation'
import {
  encryptTotpSecret,
  generateTotpSecret,
  totpUri,
  verifyUserTotp,
} from './totp'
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
// Dates d'expiration (permis, garantie) : le futur est la norme.
const futureOptionalDate = z
  .union([z.iso.date(), z.literal('')])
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
const percent = amount.refine(
  (x) => Number(x) > 0 && Number(x) <= 100,
  'Pourcentage entre 0 et 100 requis',
)
export const unitInput = z.object({
  project_id: id,
  lot_code: txt.toUpperCase(),
  tf_individuel: opt.transform((v) => v?.replace(/\s*\/\s*/g, '/').toUpperCase() || null),
  kind: z.enum(kinds),
  area: positive.refine((n) => Number(n) < 1e8),
  base_price: amount,
})
const reason = z.string().trim().min(3).max(300)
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
    email: opt.refine((v) => !v || z.email().safeParse(v).success),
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
  z.object({
    action: z.literal('release'),
    id,
    released_at: date,
    reason: z.string().trim().max(300).nullish().transform((v) => v || null),
  }),
  z.object({ action: z.literal('cancelResiliation'), id, reason }),
  z.object({ action: z.literal('totpEnroll') }),
  z.object({ action: z.literal('totpConfirm'), code: z.string().trim().regex(/^\d{6}$/) }),
  z.object({
    action: z.literal('totpDisable'),
    code: z.string().trim().regex(/^\d{6}$/),
    reason,
  }),
  z.object({ action: z.literal('totpReset'), id, reason }),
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
    action: z.literal('correctUnit'),
    id,
    area: positive.refine((n) => Number(n) < 1e8),
    base_price: amount,
    reason,
  }),
  z.object({
    action: z.literal('correctDeal'),
    id,
    agreed_price: positive,
    client: txt,
    phone: opt,
    email: opt.refine((v) => !v || z.email().safeParse(v).success),
    reason,
  }),
  z.object({ action: z.literal('correctPayment'), id, amount: positive, reason }),
  z.object({
    action: z.literal('archive'),
    entity: z.enum(['project', 'notary', 'view']),
    id,
    archived: z.boolean(),
    reason,
  }),
  z.object({
    action: z.literal('businessSettings'),
    option_days: z.int().min(1).max(90),
    option_max_days: z.int().min(1).max(180),
    waitlist_offer_days: z.int().min(1).max(30),
    notary_reminder_days: z.int().min(1).max(180),
    notary_reminder_subject: z.string().trim().min(3).max(200),
    notary_reminder_template: z.string().trim().min(10).max(4000),
    cheque_due_alert_days: z.int().min(0).max(90).default(7),
    remittance_settlement_days: z.int().min(1).max(90).default(10),
    recovery_alert_days: z.int().min(1).max(365).default(30),
    portal_access_days: z.int().min(1).max(365).default(90),
    title_alert_days: z.int().min(1).max(365).default(30),
    privacy_notice_version: z.string().trim().min(1).max(40).default('1.0'),
    resiliation_undo_days: z.int().min(0).max(365).default(30),
    escrow_release_after_cancel: z.boolean().default(true),
    escrow_release_reason_required: z.boolean().default(true),
    alert_horizon_days: z.int().min(0).max(90).default(14),
    option_alert_days: z.int().min(0).max(30).default(3),
    accounting_export_label: z.string().trim().min(3).max(160).default('Journal comptable ORO-STOCKS'),
    orphan_cleanup_enabled: z.boolean().default(true),
  }),
  z.object({
    action: z.literal('option'),
    unit_id: id,
    client: txt,
    phone: opt,
    email: opt.refine((v) => !v || z.email().safeParse(v).success),
    agreed_price: positive,
    deposit_amount: amount.default('0.00'),
    duration_days: z.int().min(1).max(180).optional(),
  }),
  z.object({ action: z.literal('cancelOption'), id, reason }),
  z.object({
    action: z.literal('extendOption'),
    id,
    duration_days: z.int().min(1).max(180),
    reason,
  }),
  z.object({
    action: z.literal('convertOption'),
    id,
    notary_id: id,
    agreed_price: positive.optional(),
    compromis_deadline: z
      .union([z.iso.date(), z.literal('')])
      .nullish()
      .transform((v) => v || null),
    sent_at: date.optional(),
  }),
  z.object({
    action: z.literal('waitlist'),
    unit_id: id,
    client: txt,
    phone: opt,
    email: opt.refine((v) => !v || z.email().safeParse(v).success),
    agreed_price: positive.optional(),
    note: opt,
  }),
  z.object({
    action: z.literal('waitlistDecision'),
    id,
    decision: z.enum(['ACCEPT', 'DECLINE', 'CANCEL']),
    duration_days: z.int().min(1).max(180).optional(),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({ action: z.literal('prepareNotaryReminders') }),
  z.object({ action: z.literal('prepareNotaryReminder'), id }),
  z.object({ action: z.literal('discardNotification'), id, reason }),
  z.object({
    action: z.literal('vefaProfile'),
    id: id.optional(),
    project_id: id.nullish().transform((v) => v || null),
    name: txt,
    prenotation_threshold_pct: percent,
    guarantee_alert_days: z.int().min(1).max(365),
    permit_alert_days: z.int().min(1).max(365),
    fund_call_due_days: z.int().min(0).max(180),
    notes: opt,
    activate: z.boolean().default(true),
    lines: z
      .array(
        z.object({
          label: txt,
          milestone_key: z
            .string()
            .trim()
            .max(60)
            .nullish()
            .transform((v) => v || null),
          percent,
          trigger_type: z.enum(['SIGNING', 'MILESTONE', 'DELIVERY', 'MANUAL']).default('MILESTONE'),
        }),
      )
      .min(1)
      .max(30),
  }),
  z.object({ action: z.literal('archiveVefaProfile'), id, reason }),
  z.object({
    action: z.literal('projectCompliance'),
    project_id: id,
    permit_number: opt,
    permit_issued_at: optionalDate,
    permit_expires_at: futureOptionalDate,
    guarantee_kind: opt,
    guarantee_issuer: opt,
    guarantee_reference: opt,
    guarantee_amount: amount.nullish().transform((v) => v ?? null),
    guarantee_issued_at: optionalDate,
    guarantee_expires_at: futureOptionalDate,
    notes: opt,
  }),
  z.object({
    action: z.literal('constructionMilestone'),
    id: id.optional(),
    project_id: id,
    label: txt,
    milestone_key: z
      .string()
      .trim()
      .max(60)
      .nullish()
      .transform((v) => v || null),
    sort_order: z.int().min(1).max(100).default(1),
    planned_at: z
      .union([z.iso.date(), z.literal('')])
      .nullish()
      .transform((v) => v || null),
  }),
  z.object({
    action: z.literal('reachMilestone'),
    id,
    reached_at: date,
    evidence_note: opt,
    photo_url: opt.refine((v) => !v || /^https:\/\/[^ ]+$/.test(v), 'URL photo HTTPS requise'),
  }),
  z.object({ action: z.literal('cancelMilestone'), id, reason }),
  z.object({ action: z.literal('generateSchedule'), deal_id: id }),
  z.object({ action: z.literal('issueFundCall'), id }),
  z.object({ action: z.literal('cancelFundCall'), id, reason }),
  z.object({
    action: z.literal('prenotation'),
    deal_id: id,
    status: z.enum(['TO_REQUEST', 'REQUESTED', 'REGISTERED', 'NOT_APPLICABLE']),
    threshold_pct: percent.optional(),
    requested_at: optionalDate,
    registered_at: optionalDate,
    reference: opt,
    note: opt,
  }),
  z.object({
    action: z.literal('cheque'),
    deal_id: id,
    installment_id: id.nullish().transform((v) => v || null),
    instrument_kind: z.enum(['CHEQUE', 'EFFET']).default('CHEQUE'),
    cheque_number: txt,
    bank: txt,
    drawer_name: opt,
    amount: positive,
    vat_rate: amount.refine((v) => Number(v) <= 100).default('0.00'),
    received_at: date,
    // Échéance de l'instrument : le futur est la norme (chèque à échéance).
    due_at: z.iso.date(),
    note: opt,
  }),
  z.object({ action: z.literal('cancelCheque'), id, reason }),
  z.object({
    action: z.literal('bankRemittance'),
    bank: txt,
    deposited_at: date,
    cheque_ids: z.array(id).min(1).max(500),
    note: opt,
  }),
  z.object({ action: z.literal('cancelRemittance'), id, reason }),
  z.object({
    action: z.literal('chequeOutcome'),
    id,
    outcome: z.enum(['CLEARED', 'UNPAID']),
    date,
    reason: z
      .string()
      .trim()
      .max(300)
      .nullish()
      .transform((v) => v || null),
  }),
  z.object({
    action: z.literal('titleTracking'),
    unit_id: id,
    status: z.enum(['MOTHER_ONLY', 'SPLIT_REQUESTED', 'SPLIT_REGISTERED', 'TRANSFERRED']),
    tf_individuel: opt,
    quote_part_numerator: z.int().min(1).max(1000000000).nullish().transform((v) => v ?? null),
    quote_part_denominator: z.int().min(1).max(1000000000).nullish().transform((v) => v ?? null),
    split_requested_at: optionalDate,
    split_registered_at: optionalDate,
    requisition_no: opt,
    conservation: opt,
    note: opt,
    reason: z.string().trim().max(300).nullish().transform((v) => v || null),
  }),
  z.object({
    action: z.literal('titleEvent'),
    unit_id: id,
    kind: z.enum([
      'SPLIT_REQUESTED',
      'SPLIT_REGISTERED',
      'TF_ISSUED',
      'TRANSFER_REGISTERED',
      'MORTGAGE_REGISTERED',
      'RELEASE_REQUESTED',
      'RELEASE_RECEIVED',
      'PRENOTATION_REGISTERED',
      'CORRECTION',
      'NOTE',
    ]),
    event_at: date,
    reference: opt,
    note: opt,
  }),
  z.object({
    action: z.literal('documentTemplate'),
    id: id.optional(),
    name: txt,
    kind: z.enum(['FUND_CALL', 'PAYMENT_RECEIPT', 'BALANCE_STATEMENT', 'RESERVATION_CONFIRMATION', 'CUSTOM']),
    language: z.enum(['FR', 'AR', 'BILINGUAL']),
    title: z.string().trim().min(2).max(200),
    body: z.string().trim().min(10).max(8000),
    is_active: z.boolean().default(true),
  }),
  z.object({
    action: z.literal('generateDocument'),
    deal_id: id,
    kind: z.enum(['FUND_CALL', 'PAYMENT_RECEIPT', 'BALANCE_STATEMENT', 'RESERVATION_CONFIRMATION', 'CUSTOM']),
    language: z.enum(['FR', 'AR', 'BILINGUAL']),
    template_id: id.nullish().transform((v) => v || null),
    shared_with_buyer: z.boolean().default(false),
  }),
  z.object({ action: z.literal('cancelGeneratedDocument'), id, reason }),
  z.object({ action: z.literal('shareGeneratedDocument'), id, shared: z.boolean() }),
  z.object({
    action: z.literal('portalAccess'),
    deal_id: id,
    duration_days: z.int().min(1).max(365).nullish().transform((v) => v ?? null),
  }),
  z.object({ action: z.literal('revokePortalAccess'), id, reason }),
  z.object({
    action: z.literal('portalRequestReply'),
    id,
    status: z.enum(['IN_PROGRESS', 'RESOLVED', 'CLOSED']),
    response: z.string().trim().min(2).max(4000),
  }),
  z.object({
    action: z.literal('clientContact'),
    id,
    phone: opt,
    email: opt.refine((v) => !v || z.email().safeParse(v).success),
  }),
  z.object({ action: z.literal('setClientCin'), id, cin: z.string().trim().min(4).max(30) }),
  z.object({ action: z.literal('clearClientCin'), id, reason }),
  z.object({ action: z.literal('revealClientCin'), id, reason }),
  z.object({
    action: z.literal('recordConsent'),
    client_id: id,
    purpose: z.enum(['SALE_MANAGEMENT', 'PORTAL', 'DOCUMENT_SHARING', 'MARKETING', 'WHATSAPP']),
    status: z.enum(['GRANTED', 'WITHDRAWN']),
    note: opt,
  }),
  z.object({ action: z.literal('exportClientData'), id }),
  z.object({
    action: z.literal('anonymizeClient'),
    id,
    reason,
    confirm: z.boolean(),
  }),
  z.object({
    action: z.literal('alertAck'),
    alert_id: z.string().trim().min(3).max(300),
    note: opt,
  }),
  z.object({
    action: z.literal('orphanCleanup'),
    public_ids: z.array(z.string().trim().min(1).max(500)).min(1).max(100),
    reason,
    confirmation: z.string().trim().max(40),
  }),
  z.object({
    action: z.literal('deliverySettings'),
    delivery_enabled: z.boolean(),
    delivery_pv_required: z.boolean(),
    sav_default_due_days: z.int().min(1).max(365),
  }),
  z.object({
    action: z.literal('checklistCreate'),
    deal_id: id,
    kind: z.enum(['DOSSIER', 'LIVRAISON']),
    title: z.string().trim().min(2).max(160).optional(),
    due_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().transform((v) => v || null),
  }),
  z.object({
    action: z.literal('checklistItemAdd'),
    checklist_id: id,
    label: z.string().trim().min(2).max(160),
    required: z.boolean().default(true),
    due_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().transform((v) => v || null),
  }),
  z.object({
    action: z.literal('checklistItemUpdate'),
    item_id: id,
    row_version: z.int().min(1),
    status: z.enum(['PENDING', 'DONE', 'NOT_APPLICABLE', 'BLOCKED']),
    body: z.string().trim().max(4000).nullish().transform((v) => v || null),
  }),
  z.object({
    action: z.literal('checklistTransition'),
    checklist_id: id,
    row_version: z.int().min(1),
    status: z.enum(['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
    cancel_reason: z.string().trim().min(2).max(500).optional(),
  }),
  z.object({
    action: z.literal('checklistPv'),
    checklist_id: id,
    row_version: z.int().min(1),
    pv_reference: z.string().trim().min(1).max(120),
    pv_signed_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    action: z.literal('savCreate'),
    deal_id: id,
    title: z.string().trim().min(2).max(160),
    body: z.string().trim().min(2).max(4000),
    priority: z.enum(['LOW', 'NORMAL', 'HIGH']).default('NORMAL'),
    due_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().transform((v) => v || null),
    checklist_item_id: id.nullish().transform((v) => v || null),
    portal_request_id: id.nullish().transform((v) => v || null),
  }),
  z.object({
    action: z.literal('savTransition'),
    sav_id: id,
    row_version: z.int().min(1),
    status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'CANCELLED']),
    cancel_reason: z.string().trim().min(2).max(500).optional(),
  }),
  z.object({ action: z.literal('fiscalYearCreate'), label: z.string().trim().min(2).max(80),
    starts_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ends_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({ action: z.literal('fiscalYearClose'), id, row_version: z.int().min(1) }),
  z.object({ action: z.literal('fiscalYearReopen'), id, row_version: z.int().min(1), reason }),
  // Lot C P3 1.14.0 — extension commerciale (drapeaux fermés par défaut).
  z.object({
    action: z.literal('commercialFlags'),
    agency_allocations: z.boolean(),
    launch_eoi: z.boolean(),
    public_showcase: z.boolean(),
    whatsapp_drafts: z.boolean(),
    public_showcase_slug: z.string().trim().max(64).nullish().transform((v) => v || null),
  }),
  z.object({ action: z.literal('agencyCreate'), name: txt, contact_name: opt, email: opt, phone: opt }),
  z.object({ action: z.literal('agencyArchive'), agency_id: id, row_version: z.int().min(1) }),
  z.object({
    action: z.literal('allocationCreate'), agency_id: id, unit_id: id,
    starts_at: z.iso.date().nullish().transform((v) => v || null), expires_at: z.iso.date(), body: opt,
  }),
  z.object({
    action: z.literal('allocationCancel'), allocation_id: id,
    row_version: z.int().min(1), cancel_reason: reason,
  }),
  z.object({
    action: z.literal('attributionCreate'), deal_id: id, agency_id: id,
    allocation_id: id.nullish().transform((v) => v || null),
    commission_rate_pct: percent,
  }),
  z.object({
    action: z.literal('settlementCreate'), attribution_id: id, amount: positive,
    paid_at: date, reference: txt, body: opt,
  }),
  z.object({
    action: z.literal('campaignCreate'), name: txt,
    project_id: id.nullish().transform((v) => v || null),
    opens_at: z.iso.datetime().nullish().transform((v) => v || null),
    closes_at: z.iso.datetime().nullish().transform((v) => v || null),
    body: opt,
  }),
  z.object({
    action: z.literal('campaignTransition'), campaign_id: id,
    row_version: z.int().min(1), status: z.enum(['DRAFT', 'OPEN', 'CLOSED', 'CANCELLED']),
  }),
  z.object({
    action: z.literal('eoiCreate'), campaign_id: id, full_name: txt,
    phone: opt, email: opt,
    client_id: id.nullish().transform((v) => v || null),
    unit_id: id.nullish().transform((v) => v || null),
    body: opt,
  }),
  z.object({
    action: z.literal('eoiTransition'), eoi_id: id,
    row_version: z.int().min(1), status: z.enum(['QUEUED', 'CONTACTED', 'WITHDRAWN', 'CLOSED']),
  }),
  z.object({
    action: z.literal('showcaseUnit'), unit_id: id,
    is_published: z.boolean(), publish_price: z.boolean(), public_label: opt,
  }),
  z.object({
    action: z.literal('whatsappDraftCreate'), client_id: id,
    deal_id: id.nullish().transform((v) => v || null),
    body: z.string().trim().min(2).max(4000),
  }),
  z.object({
    action: z.literal('whatsappDraftDiscard'), draft_id: id,
    row_version: z.int().min(1), discard_reason: reason,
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
async function trace(
  tx: Tx,
  actor: Actor,
  entity: string,
  record_id: string,
  reason: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  action = 'CORRECTION',
) {
  await tx.insert(logs).values({
    tenant_id: actor.tenant_id,
    actor_id: actor.id,
    action,
    entity,
    record_id,
    details: { reason, before, after },
  })
}
export type CommandResult = {
  id: string
  field_key?: string
  offered?: string | null
  option_id?: string
  expires_at?: string
  created?: boolean
  due?: number
  prepared?: number
  already?: number
  threshold?: number
  generation?: number
  count?: number
  issued?: number
  skipped?: number
  reference?: string
  due_at?: string
  amount?: string
  paid_pct?: number
  threshold_pct?: number
  due_prenotation?: boolean
  payment_id?: string
  token?: string
  path?: string
  cin?: string
  cin_masked?: string | null
  sha256?: string
  document_title?: string
  document_body?: string
  title_status?: string
  export_data?: unknown
  totp_secret?: string
  totp_uri?: string
  totp_enabled?: boolean
  deal_status?: string
  unit_status?: string
}
export async function execute(tx: Tx, actor: Actor, input: unknown): Promise<CommandResult> {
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
      await sweepReservations(tx, tenant_id)
      const [liveOption] = await tx
        .select({ id: reservationOptions.id, expires_at: reservationOptions.expires_at })
        .from(reservationOptions)
        .where(
          and(
            eq(reservationOptions.tenant_id, tenant_id),
            eq(reservationOptions.unit_id, x.unit_id),
            eq(reservationOptions.status, 'ACTIVE'),
          ),
        )
      check(
        !liveOption,
        'Lot sous option jusqu’au ' +
          String(liveOption?.expires_at).slice(0, 10) +
          ' : convertir l’option ou attendre son expiration',
        409,
      )
      const [queued] = await tx
        .select({ id: waitlistEntries.id })
        .from(waitlistEntries)
        .where(
          and(
            eq(waitlistEntries.tenant_id, tenant_id),
            eq(waitlistEntries.unit_id, x.unit_id),
            sql`${waitlistEntries.status} IN ('WAITING','OFFERED')`,
          ),
        )
      check(!queued, 'Liste d’attente prioritaire sur ce lot', 409)
      const [client] = await tx
        .insert(clients)
        .values({ tenant_id, name: x.client, phone: x.phone, email: x.email })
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
      const [dealRow] = await tx
        .select()
        .from(deals)
        .where(and(eq(deals.tenant_id, tenant_id), eq(deals.id, x.deal_id)))
        .for('update')
      check(dealRow && dealRow.status !== 'CANCELLED', 'Dossier introuvable ou résilié', 409)
      const already =
        (
          await tx
            .select({ amount: payments.amount })
            .from(payments)
            .where(and(eq(payments.tenant_id, tenant_id), eq(payments.deal_id, x.deal_id)))
        ).reduce((sum, m) => sum + asCents(m.amount), 0) +
        (await liveCheques(tx, tenant_id, x.deal_id)).reduce((sum, c) => sum + asCents(c.amount), 0)
      check(
        already + asCents(x.amount) <= asCents(dealRow!.agreed_price),
        'Le total dépasse le prix convenu (chèques en portefeuille inclus)',
        422,
      )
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
      const [payment] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, x.id), eq(payments.tenant_id, tenant_id)))
        .for('update')
      check(payment && !payment.is_released, 'Paiement introuvable ou déjà débloqué', 409)
      const [dealRow] = await tx
        .select()
        .from(deals)
        .where(and(eq(deals.tenant_id, tenant_id), eq(deals.id, payment.deal_id)))
        .for('update')
      check(dealRow, 'Dossier introuvable', 409)
      const settings = await getSettings(tx, tenant_id)
      const decision = escrowReleaseDecision({
        dealStatus: dealRow.status,
        allowedAfterCancel: settings.escrow_release_after_cancel,
        reasonRequiredAfterCancel: settings.escrow_release_reason_required,
        reason: x.reason,
      })
      // Après résiliation, la DAF peut aussi débloquer ; sinon comptable.
      if (decision.afterCancel) allow(role, 'DAF', 'COMPTABLE')
      else allow(role, 'COMPTABLE')
      check(decision.allowed, decision.reason, 409)
      const entry = changed(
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
      await trace(
        tx,
        actor,
        'payments',
        entry.id,
        x.reason || 'Déblocage du séquestre',
        { is_released: false, deal_status: dealRow.status, amount: payment.amount },
        { is_released: true, released_at: x.released_at, deal_id: payment.deal_id },
        decision.afterCancel ? 'ESCROW_RELEASED_AFTER_CANCEL' : 'ESCROW_RELEASED',
      )
      return entry
    }
    case 'cancelResiliation': {
      const [act] = await tx
        .select()
        .from(acts)
        .where(and(eq(acts.id, x.id), eq(acts.tenant_id, tenant_id)))
        .for('update')
      check(
        act && act.act_type === 'RESILIATION' && !act.superseded_at,
        'Résiliation introuvable ou déjà annulée',
        409,
      )
      const [dealRow] = await tx
        .select()
        .from(deals)
        .where(and(eq(deals.tenant_id, tenant_id), eq(deals.id, act.deal_id)))
        .for('update')
      check(dealRow, 'Dossier introuvable', 409)
      const [unit] = await tx
        .select()
        .from(units)
        .where(and(eq(units.tenant_id, tenant_id), eq(units.id, dealRow.unit_id)))
        .for('update')
      check(unit, 'Lot introuvable', 409)
      const settings = await getSettings(tx, tenant_id)
      if (act.validated_at) {
        allow(role, 'DAF')
        check(dealRow.status === 'CANCELLED', 'Dossier non résilié', 409)
      } else allow(role, 'JURIDIQUE', 'DAF')
      const [otherDeal] = await tx
        .select({ id: deals.id })
        .from(deals)
        .where(
          and(
            eq(deals.tenant_id, tenant_id),
            eq(deals.unit_id, unit.id),
            ne(deals.id, dealRow.id),
            sql`${deals.status} IN ('DRAFT','ACTIVE')`,
          ),
        )
      const [liveOption] = await tx
        .select({ id: reservationOptions.id })
        .from(reservationOptions)
        .where(
          and(
            eq(reservationOptions.tenant_id, tenant_id),
            eq(reservationOptions.unit_id, unit.id),
            eq(reservationOptions.status, 'ACTIVE'),
          ),
        )
      const decision = undoResiliationDecision({
        validatedAt: act.validated_at,
        windowDays: settings.resiliation_undo_days,
        unitStatus: unit.status,
        unitReengaged: !!(otherDeal || liveOption),
      })
      check(decision.allowed, decision.reason, 409)
      const validated = (
        await tx
          .select({ act_type: acts.act_type })
          .from(acts)
          .where(
            and(
              eq(acts.tenant_id, tenant_id),
              eq(acts.deal_id, dealRow.id),
              sql`${acts.validated_at} IS NOT NULL`,
              isNull(acts.superseded_at),
              ne(acts.id, act.id),
            ),
          )
      ).map((a) => a.act_type)
      const restored = restoredState(validated)
      // Ouvre uniquement le chemin d'annulation de cet acte (gardes SQL).
      await tx.execute(sql`select set_config('app.resiliation_undo',${act.id},true)`)
      await tx
        .update(acts)
        .set({ superseded_at: sql`now()`, undone_at: sql`now()` })
        .where(and(eq(acts.id, act.id), eq(acts.tenant_id, tenant_id)))
      // Restaure l'acte en cours remplacé à la préparation (le plus récent).
      const [replaced] = await tx
        .select()
        .from(acts)
        .where(
          and(
            eq(acts.tenant_id, tenant_id),
            eq(acts.deal_id, dealRow.id),
            isNull(acts.validated_at),
            sql`${acts.superseded_at} IS NOT NULL`,
            ne(acts.id, act.id),
          ),
        )
        .orderBy(desc(acts.created_at))
        .limit(1)
        .for('update')
      if (replaced)
        await tx
          .update(acts)
          .set({ superseded_at: null })
          .where(and(eq(acts.id, replaced.id), eq(acts.tenant_id, tenant_id)))
      await tx
        .update(deals)
        .set({
          ...(act.validated_at ? { status: restored.dealStatus } : {}),
          cancellation_reason: null,
          penalty_retained: '0.00',
        })
        .where(and(eq(deals.id, dealRow.id), eq(deals.tenant_id, tenant_id)))
      if (act.validated_at && restored.unitStatus !== unit.status)
        await tx
          .update(units)
          .set({ status: restored.unitStatus })
          .where(and(eq(units.id, unit.id), eq(units.tenant_id, tenant_id)))
      await trace(
        tx,
        actor,
        'notary_acts',
        act.id,
        x.reason,
        {
          deal_status: dealRow.status,
          unit_status: unit.status,
          cancellation_reason: dealRow.cancellation_reason,
          penalty_retained: dealRow.penalty_retained,
          validated_at: act.validated_at,
        },
        {
          deal_status: act.validated_at ? restored.dealStatus : dealRow.status,
          unit_status: act.validated_at ? restored.unitStatus : unit.status,
          restored_act_id: replaced?.id ?? null,
        },
        'RESILIATION_UNDONE',
      )
      return {
        id: act.id,
        deal_status: act.validated_at ? restored.dealStatus : dealRow.status,
        unit_status: act.validated_at ? restored.unitStatus : unit.status,
      }
    }
    case 'totpEnroll':
    case 'totpConfirm':
    case 'totpDisable':
    case 'totpReset': {
      const targetId = x.action === 'totpReset' ? x.id : actor.id
      if (x.action === 'totpReset') allow(role)
      const [target] = await tx
        .select()
        .from(users)
        .where(and(eq(users.id, targetId), eq(users.tenant_id, tenant_id)))
        .for('update')
      check(target, 'Compte introuvable', 409)
      const clear = {
        totp_ciphertext: null,
        totp_iv: null,
        totp_tag: null,
        totp_key_id: null,
        totp_enabled_at: null,
        totp_last_counter: null,
      }
      if (x.action === 'totpEnroll') {
        check(!target.totp_enabled_at, 'TOTP déjà activé : désactivez-le avant un nouvel enrôlement', 409)
        const secret = generateTotpSecret()
        await tx
          .update(users)
          .set({
            ...encryptTotpSecret(tenant_id, target.id, secret),
            totp_enabled_at: null,
            totp_last_counter: null,
          })
          .where(and(eq(users.id, target.id), eq(users.tenant_id, tenant_id)))
        await trace(
          tx, actor, 'users', target.id, 'Enrôlement TOTP commencé',
          { totp_enabled: false }, { totp_enabled: false, pending: true }, 'TOTP_ENROLL_STARTED',
        )
        // Secret affiché une seule fois, jamais relu ensuite.
        return { id: target.id, totp_secret: secret, totp_uri: totpUri(secret, target.email), totp_enabled: false }
      }
      if (x.action === 'totpConfirm') {
        check(target.totp_ciphertext && !target.totp_enabled_at, 'Aucun enrôlement TOTP en attente', 409)
        const counter = verifyUserTotp(tenant_id, target, x.code)
        check(counter !== null, 'Code TOTP invalide', 422)
        await tx
          .update(users)
          .set({ totp_enabled_at: sql`now()`, totp_last_counter: counter })
          .where(and(eq(users.id, target.id), eq(users.tenant_id, tenant_id)))
        await trace(
          tx, actor, 'users', target.id, 'TOTP activé après confirmation du code',
          { totp_enabled: false }, { totp_enabled: true }, 'TOTP_ENABLED',
        )
        return { id: target.id, totp_enabled: true }
      }
      if (x.action === 'totpDisable') {
        check(target.totp_enabled_at, 'TOTP non activé', 409)
        check(verifyUserTotp(tenant_id, target, x.code) !== null, 'Code TOTP invalide', 422)
        await tx.update(users).set(clear)
          .where(and(eq(users.id, target.id), eq(users.tenant_id, tenant_id)))
        await trace(
          tx, actor, 'users', target.id, x.reason,
          { totp_enabled: true }, { totp_enabled: false }, 'TOTP_DISABLED',
        )
        return { id: target.id, totp_enabled: false }
      }
      // totpReset : repli administrateur (téléphone perdu, clé illisible).
      check(target.totp_ciphertext || target.totp_enabled_at, 'Aucun TOTP à réinitialiser', 409)
      await tx.update(users).set(clear)
        .where(and(eq(users.id, target.id), eq(users.tenant_id, tenant_id)))
      await trace(
        tx, actor, 'users', target.id, x.reason,
        { totp_enabled: !!target.totp_enabled_at }, { totp_enabled: false }, 'TOTP_RESET',
      )
      return { id: target.id, totp_enabled: false }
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
    case 'correctUnit': {
      allow(role, 'DAF', 'JURIDIQUE')
      const [before] = await tx
        .select()
        .from(units)
        .where(and(eq(units.id, x.id), eq(units.tenant_id, tenant_id)))
        .for('update')
      check(before, 'Lot introuvable', 409)
      if (before.status !== 'AVAILABLE') allow(role, 'DAF')
      const entry = changed(
        await tx
          .update(units)
          .set({ area: x.area, base_price: x.base_price })
          .where(and(eq(units.id, x.id), eq(units.tenant_id, tenant_id)))
          .returning(),
      )
      await trace(
        tx,
        actor,
        'units',
        x.id,
        x.reason,
        { area: before.area, base_price: before.base_price },
        { area: entry.area, base_price: entry.base_price },
      )
      return { id: entry.id }
    }
    case 'correctDeal': {
      allow(role, 'DAF')
      const [before] = await tx
        .select()
        .from(deals)
        .where(and(eq(deals.id, x.id), eq(deals.tenant_id, tenant_id)))
        .for('update')
      check(before && before.status !== 'CANCELLED', 'Dossier indisponible', 409)
      const paid = await tx
        .select({ amount: payments.amount })
        .from(payments)
        .where(and(eq(payments.tenant_id, tenant_id), eq(payments.deal_id, x.id)))
      const total =
        paid.reduce((sum, m) => sum + asCents(m.amount), 0) +
        (await liveCheques(tx, tenant_id, x.id)).reduce((sum, c) => sum + asCents(c.amount), 0)
      check(
        total <= asCents(x.agreed_price),
        'Le prix corrigé est inférieur aux paiements et chèques en portefeuille',
      )
      check(
        Number(x.agreed_price) >= Number(before.penalty_retained),
        'Prix inférieur à l’indemnité retenue',
      )
      const [clientBefore] = await tx
        .select()
        .from(clients)
        .where(and(eq(clients.id, before.client_id), eq(clients.tenant_id, tenant_id)))
        .for('update')
      await tx
        .update(clients)
        .set({ name: x.client, phone: x.phone, email: x.email ?? null })
        .where(and(eq(clients.id, before.client_id), eq(clients.tenant_id, tenant_id)))
      const entry = changed(
        await tx
          .update(deals)
          .set({ agreed_price: x.agreed_price })
          .where(and(eq(deals.id, x.id), eq(deals.tenant_id, tenant_id)))
          .returning(),
      )
      await trace(
        tx,
        actor,
        'deals',
        x.id,
        x.reason,
        { agreed_price: before.agreed_price, client: clientBefore?.name, phone: clientBefore?.phone },
        { agreed_price: entry.agreed_price, client: x.client, phone: x.phone },
      )
      return { id: entry.id }
    }
    case 'correctPayment': {
      allow(role, 'DAF', 'COMPTABLE')
      const [before] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, x.id), eq(payments.tenant_id, tenant_id)))
        .for('update')
      check(before, 'Paiement introuvable', 409)
      if (before.is_released) allow(role, 'DAF')
      const entry = changed(
        await tx
          .update(payments)
          .set({ amount: x.amount })
          .where(and(eq(payments.id, x.id), eq(payments.tenant_id, tenant_id)))
          .returning(),
      )
      await trace(
        tx,
        actor,
        'payments',
        x.id,
        x.reason,
        { amount: before.amount, vat_amount: before.vat_amount },
        { amount: entry.amount, vat_amount: entry.vat_amount },
      )
      return { id: entry.id }
    }
    case 'archive': {
      const archived_at = x.archived ? sql`now()` : null
      if (x.entity === 'view') {
        const entry = changed(
          await tx
            .update(views)
            .set({ archived_at })
            .where(and(eq(views.id, x.id), eq(views.tenant_id, tenant_id), eq(views.user_id, actor.id)))
            .returning(),
        )
        await trace(tx, actor, 'saved_views', x.id, x.reason, {}, { archived: x.archived })
        return { id: entry.id }
      }
      allow(role)
      if (x.archived && x.entity === 'project') {
        const active = await tx
          .select({ id: deals.id })
          .from(deals)
          .innerJoin(units, and(eq(units.id, deals.unit_id), eq(units.tenant_id, tenant_id)))
          .where(
            and(
              eq(deals.tenant_id, tenant_id),
              eq(units.project_id, x.id),
              sql`${deals.status} IN ('DRAFT','ACTIVE')`,
            ),
          )
        check(!active.length, 'Projet avec dossiers en cours : archivage refusé', 409)
      }
      if (x.archived && x.entity === 'notary') {
        const active = await tx
          .select({ id: deals.id })
          .from(deals)
          .where(
            and(
              eq(deals.tenant_id, tenant_id),
              eq(deals.notary_id, x.id),
              sql`${deals.status} IN ('DRAFT','ACTIVE')`,
            ),
          )
        check(!active.length, 'Notaire avec dossiers en cours : archivage refusé', 409)
      }
      if (x.entity === 'project') {
        const entry = changed(
          await tx
            .update(projects)
            .set({ archived_at })
            .where(and(eq(projects.id, x.id), eq(projects.tenant_id, tenant_id)))
            .returning(),
        )
        await trace(tx, actor, 'projects', x.id, x.reason, {}, { archived: x.archived })
        return { id: entry.id }
      }
      const entry = changed(
        await tx
          .update(notaries)
          .set({ archived_at })
          .where(and(eq(notaries.id, x.id), eq(notaries.tenant_id, tenant_id)))
          .returning(),
      )
      await trace(tx, actor, 'notaries', x.id, x.reason, {}, { archived: x.archived })
      return { id: entry.id }
    }
    case 'businessSettings': {
      allow(role, 'DAF')
      const { action, ...data } = x
      check(data.option_max_days >= data.option_days, 'Durée maximale inférieure à la durée par défaut')
      const unknown = [
        ...unknownTemplateKeys(data.notary_reminder_subject),
        ...unknownTemplateKeys(data.notary_reminder_template),
      ]
      check(!unknown.length, 'Variables inconnues dans le modèle : ' + [...new Set(unknown)].join(', '))
      const entry = changed(
        await tx
          .insert(businessSettings)
          .values({ tenant_id, ...data, updated_by: actor.id })
          .onConflictDoUpdate({
            target: businessSettings.tenant_id,
            set: { ...data, updated_by: actor.id, updated_at: sql`now()` },
          })
          .returning(),
      )
      return { id: entry.id }
    }
    case 'option': {
      allow(role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
      const { settings } = await sweepReservations(tx, tenant_id)
      const days = x.duration_days ?? settings.option_days
      check(
        days <= settings.option_max_days,
        'Durée supérieure au maximum paramétré (' + settings.option_max_days + ' j)',
      )
      check(Number(x.deposit_amount) <= Number(x.agreed_price), 'Dépôt supérieur au prix convenu')
      const { unit, free } = await unitFree(tx, tenant_id, x.unit_id)
      check(unit, 'Lot introuvable', 409)
      check(free, 'Lot indisponible : option, dossier ou statut en cours', 409)
      const [queued] = await tx
        .select({ id: waitlistEntries.id })
        .from(waitlistEntries)
        .where(
          and(
            eq(waitlistEntries.tenant_id, tenant_id),
            eq(waitlistEntries.unit_id, x.unit_id),
            sql`${waitlistEntries.status} IN ('WAITING','OFFERED')`,
          ),
        )
      check(!queued, 'Liste d’attente prioritaire sur ce lot', 409)
      const [client] = await tx
        .insert(clients)
        .values({ tenant_id, name: x.client, phone: x.phone, email: x.email })
        .returning()
      const now = new Date()
      return changed(
        await tx
          .insert(reservationOptions)
          .values({
            tenant_id,
            unit_id: x.unit_id,
            client_id: client.id,
            agreed_price: x.agreed_price,
            deposit_amount: x.deposit_amount,
            starts_at: now.toISOString(),
            expires_at: new Date(now.getTime() + days * 86400000).toISOString(),
            created_by: actor.id,
          })
          .returning({ id: reservationOptions.id, expires_at: reservationOptions.expires_at }),
      )
    }
    case 'cancelOption':
    case 'extendOption': {
      allow(role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
      const { settings } = await sweepReservations(tx, tenant_id)
      const [before] = await tx
        .select()
        .from(reservationOptions)
        .where(and(eq(reservationOptions.id, x.id), eq(reservationOptions.tenant_id, tenant_id)))
        .for('update')
      check(before && before.status === 'ACTIVE', 'Option introuvable ou déjà décidée', 409)
      if (x.action === 'cancelOption') {
        const entry = changed(
          await tx
            .update(reservationOptions)
            .set({
              status: 'CANCELLED',
              decided_at: sql`now()`,
              cancel_reason: x.reason,
              updated_at: sql`now()`,
            })
            .where(and(eq(reservationOptions.id, x.id), eq(reservationOptions.status, 'ACTIVE')))
            .returning(),
        )
        await trace(
          tx,
          actor,
          'reservation_options',
          x.id,
          x.reason,
          { status: before.status, expires_at: before.expires_at },
          { status: entry.status },
          'OPTION_CANCELLED',
        )
        const offered = await promoteWaitlist(tx, tenant_id, before.unit_id, settings)
        return { id: entry.id, offered: offered?.id ?? null }
      }
      const base = Math.max(Date.now(), Date.parse(before.expires_at))
      const expires = new Date(base + x.duration_days * 86400000)
      const totalDays = (expires.getTime() - Date.parse(before.starts_at)) / 86400000
      check(
        totalDays <= settings.option_max_days,
        'Prolongation au-delà du maximum paramétré (' + settings.option_max_days + ' j)',
      )
      const entry = changed(
        await tx
          .update(reservationOptions)
          .set({ expires_at: expires.toISOString(), updated_at: sql`now()` })
          .where(and(eq(reservationOptions.id, x.id), eq(reservationOptions.status, 'ACTIVE')))
          .returning(),
      )
      await trace(
        tx,
        actor,
        'reservation_options',
        x.id,
        x.reason,
        { expires_at: before.expires_at },
        { expires_at: entry.expires_at },
        'OPTION_EXTENDED',
      )
      return { id: entry.id, expires_at: entry.expires_at }
    }
    case 'convertOption': {
      allow(role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
      await sweepReservations(tx, tenant_id)
      const [option] = await tx
        .select()
        .from(reservationOptions)
        .where(and(eq(reservationOptions.id, x.id), eq(reservationOptions.tenant_id, tenant_id)))
        .for('update')
      check(option && option.status === 'ACTIVE', 'Option introuvable, expirée ou déjà décidée', 409)
      if (x.sent_at) legal()
      const [d] = await tx
        .insert(deals)
        .values({
          tenant_id,
          client_id: option.client_id,
          unit_id: option.unit_id,
          notary_id: x.notary_id,
          agreed_price: x.agreed_price ?? option.agreed_price,
          compromis_deadline: x.compromis_deadline,
        })
        .returning()
      await tx
        .update(reservationOptions)
        .set({ status: 'CONVERTED', decided_at: sql`now()`, deal_id: d.id, updated_at: sql`now()` })
        .where(eq(reservationOptions.id, option.id))
      if (x.sent_at)
        await tx
          .insert(acts)
          .values({ tenant_id, deal_id: d.id, act_type: 'COMPROMIS', sent_at: x.sent_at })
      return { id: d.id, option_id: option.id }
    }
    case 'waitlist': {
      allow(role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
      await sweepReservations(tx, tenant_id)
      const { unit, free } = await unitFree(tx, tenant_id, x.unit_id)
      check(unit, 'Lot introuvable', 409)
      const [queued] = await tx
        .select({ id: waitlistEntries.id })
        .from(waitlistEntries)
        .where(
          and(
            eq(waitlistEntries.tenant_id, tenant_id),
            eq(waitlistEntries.unit_id, x.unit_id),
            sql`${waitlistEntries.status} IN ('WAITING','OFFERED')`,
          ),
        )
      check(
        !free || queued,
        'Lot disponible : créer une option plutôt qu’une inscription en attente',
        409,
      )
      const live = await tx
        .select({ name: clients.name, phone: clients.phone })
        .from(waitlistEntries)
        .innerJoin(
          clients,
          and(eq(clients.tenant_id, tenant_id), eq(clients.id, waitlistEntries.client_id)),
        )
        .where(
          and(
            eq(waitlistEntries.tenant_id, tenant_id),
            eq(waitlistEntries.unit_id, x.unit_id),
            sql`${waitlistEntries.status} IN ('WAITING','OFFERED')`,
          ),
        )
      check(
        !live.some((c) => norm(c.name) === norm(x.client) || (x.phone && c.phone === x.phone)),
        'Acquéreur déjà en liste d’attente sur ce lot',
        409,
      )
      const [client] = await tx
        .insert(clients)
        .values({ tenant_id, name: x.client, phone: x.phone, email: x.email })
        .returning()
      return changed(
        await tx
          .insert(waitlistEntries)
          .values({
            tenant_id,
            unit_id: x.unit_id,
            client_id: client.id,
            agreed_price: x.agreed_price ?? null,
            note: x.note,
            created_by: actor.id,
          })
          .returning({ id: waitlistEntries.id }),
      )
    }
    case 'waitlistDecision': {
      allow(role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
      const { settings } = await sweepReservations(tx, tenant_id)
      const [entry] = await tx
        .select()
        .from(waitlistEntries)
        .where(and(eq(waitlistEntries.id, x.id), eq(waitlistEntries.tenant_id, tenant_id)))
        .for('update')
      check(entry, 'Inscription introuvable', 409)
      if (x.decision === 'ACCEPT') {
        check(entry.status === 'OFFERED', 'Seul un lot proposé peut être accepté', 409)
        const days = x.duration_days ?? settings.option_days
        check(
          days <= settings.option_max_days,
          'Durée supérieure au maximum paramétré (' + settings.option_max_days + ' j)',
        )
        const [unit] = await tx
          .select()
          .from(units)
          .where(and(eq(units.tenant_id, tenant_id), eq(units.id, entry.unit_id)))
        const now = new Date()
        const [option] = await tx
          .insert(reservationOptions)
          .values({
            tenant_id,
            unit_id: entry.unit_id,
            client_id: entry.client_id,
            agreed_price: entry.agreed_price ?? unit.base_price,
            starts_at: now.toISOString(),
            expires_at: new Date(now.getTime() + days * 86400000).toISOString(),
            created_by: actor.id,
          })
          .returning()
        await tx
          .update(waitlistEntries)
          .set({
            status: 'ACCEPTED',
            decided_at: sql`now()`,
            option_id: option.id,
            updated_at: sql`now()`,
          })
          .where(eq(waitlistEntries.id, entry.id))
        return { id: entry.id, option_id: option.id, expires_at: option.expires_at }
      }
      check(
        x.decision === 'DECLINE'
          ? entry.status === 'OFFERED'
          : ['WAITING', 'OFFERED'].includes(entry.status),
        'Inscription déjà décidée',
        409,
      )
      const updated = changed(
        await tx
          .update(waitlistEntries)
          .set({
            status: x.decision === 'DECLINE' ? 'DECLINED' : 'CANCELLED',
            decided_at: sql`now()`,
            cancel_reason: x.reason || null,
            updated_at: sql`now()`,
          })
          .where(eq(waitlistEntries.id, entry.id))
          .returning(),
      )
      const offered =
        entry.status === 'OFFERED' ? await promoteWaitlist(tx, tenant_id, entry.unit_id, settings) : null
      return { id: updated.id, offered: offered?.id ?? null }
    }
    case 'prepareNotaryReminders': {
      allow(role, 'JURIDIQUE', 'DAF')
      return { id: '', ...(await prepareDueNotaryReminders(tx, actor)) }
    }
    case 'prepareNotaryReminder': {
      allow(role, 'JURIDIQUE', 'DAF')
      return prepareNotaryReminder(tx, actor, x.id)
    }
    case 'discardNotification': {
      allow(role, 'JURIDIQUE', 'DAF')
      return changed(
        await tx
          .update(preparedNotifications)
          .set({
            status: 'DISCARDED',
            discarded_at: sql`now()`,
            discarded_by: actor.id,
            discard_reason: x.reason,
          })
          .where(
            and(
              eq(preparedNotifications.id, x.id),
              eq(preparedNotifications.tenant_id, tenant_id),
              eq(preparedNotifications.status, 'PREPARED'),
            ),
          )
          .returning({ id: preparedNotifications.id }),
      )
    }

    case 'vefaProfile': {
      allow(role, 'DAF', 'JURIDIQUE')
      await lockVefa(tx, tenant_id)
      const total = x.lines.reduce((sum, l) => sum + Math.round(Number(l.percent) * 100), 0)
      check(total === 10000, 'Les pourcentages doivent totaliser 100 % (actuel ' + total / 100 + ' %)')
      const keys = x.lines.map((l) => slugKey(l.milestone_key || l.label))
      check(
        keys.every((k) => k.length >= 2),
        'Clé de jalon trop courte : précisez le libellé',
      )
      check(new Set(keys).size === keys.length, 'Clés de jalon en double dans le profil')
      if (x.project_id) {
        const [project] = await tx
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.tenant_id, tenant_id), eq(projects.id, x.project_id)))
        check(project, 'Programme introuvable', 409)
      }
      const data = {
        project_id: x.project_id,
        name: x.name,
        prenotation_threshold_pct: x.prenotation_threshold_pct,
        guarantee_alert_days: x.guarantee_alert_days,
        permit_alert_days: x.permit_alert_days,
        fund_call_due_days: x.fund_call_due_days,
        notes: x.notes,
      }
      let profileId = x.id
      if (profileId) {
        const [before] = await tx
          .select()
          .from(vefaProfiles)
          .where(and(eq(vefaProfiles.tenant_id, tenant_id), eq(vefaProfiles.id, profileId)))
          .for('update')
        check(before && before.status !== 'ARCHIVED', 'Profil VEFA introuvable ou archivé', 409)
        // Repasser en brouillon défige les lignes ; réactivation après écriture.
        await tx
          .update(vefaProfiles)
          .set({ ...data, status: 'DRAFT', updated_at: sql`now()` })
          .where(eq(vefaProfiles.id, profileId))
      } else {
        const [created] = await tx
          .insert(vefaProfiles)
          .values({ tenant_id, ...data, status: 'DRAFT', created_by: actor.id })
          .returning()
        profileId = created.id
      }
      // Lignes : désactiver puis réécrire par ordre, sans suppression, pour
      // que la somme active ne dépasse jamais 100 % pendant l'édition.
      await tx
        .update(vefaProfileLines)
        .set({ is_active: false, updated_at: sql`now()` })
        .where(
          and(eq(vefaProfileLines.tenant_id, tenant_id), eq(vefaProfileLines.profile_id, profileId)),
        )
      for (const [i, line] of x.lines.entries()) {
        const values = {
          milestone_key: keys[i],
          label: line.label,
          percent: line.percent,
          trigger_type: line.trigger_type,
          is_active: true,
          updated_at: sql`now()`,
        }
        await tx
          .insert(vefaProfileLines)
          .values({ tenant_id, profile_id: profileId, sort_order: i + 1, ...values })
          .onConflictDoUpdate({
            target: [
              vefaProfileLines.tenant_id,
              vefaProfileLines.profile_id,
              vefaProfileLines.sort_order,
            ],
            set: values,
          })
      }
      if (x.activate) {
        // Un seul profil actif par périmètre : l'ancien repasse en brouillon.
        await tx
          .update(vefaProfiles)
          .set({ status: 'DRAFT', updated_at: sql`now()` })
          .where(
            and(
              eq(vefaProfiles.tenant_id, tenant_id),
              eq(vefaProfiles.status, 'ACTIVE'),
              x.project_id ? eq(vefaProfiles.project_id, x.project_id) : isNull(vefaProfiles.project_id),
            ),
          )
        await tx
          .update(vefaProfiles)
          .set({ status: 'ACTIVE', updated_at: sql`now()` })
          .where(eq(vefaProfiles.id, profileId))
      }
      return { id: profileId, count: x.lines.length }
    }
    case 'archiveVefaProfile': {
      allow(role, 'DAF', 'JURIDIQUE')
      const entry = changed(
        await tx
          .update(vefaProfiles)
          .set({ status: 'ARCHIVED', updated_at: sql`now()` })
          .where(
            and(
              eq(vefaProfiles.tenant_id, tenant_id),
              eq(vefaProfiles.id, x.id),
              sql`${vefaProfiles.status} <> 'ARCHIVED'`,
            ),
          )
          .returning({ id: vefaProfiles.id }),
      )
      await trace(
        tx,
        actor,
        'vefa_profiles',
        x.id,
        x.reason,
        {},
        { status: 'ARCHIVED' },
        'VEFA_PROFILE_ARCHIVED',
      )
      return entry
    }
    case 'projectCompliance': {
      allow(role, 'DAF', 'JURIDIQUE')
      const { action, ...data } = x
      check(
        !data.permit_expires_at ||
          !data.permit_issued_at ||
          data.permit_expires_at >= data.permit_issued_at,
        'Expiration du permis antérieure à sa délivrance',
      )
      check(
        !data.guarantee_expires_at ||
          !data.guarantee_issued_at ||
          data.guarantee_expires_at >= data.guarantee_issued_at,
        'Expiration de la garantie antérieure à son émission',
      )
      const entry = changed(
        await tx
          .insert(projectCompliance)
          .values({ tenant_id, ...data, updated_by: actor.id })
          .onConflictDoUpdate({
            target: [projectCompliance.tenant_id, projectCompliance.project_id],
            set: { ...data, updated_by: actor.id, updated_at: sql`now()` },
          })
          .returning({ id: projectCompliance.id }),
      )
      return entry
    }
    case 'constructionMilestone': {
      allow(role, 'DAF', 'JURIDIQUE')
      const key = slugKey(x.milestone_key || x.label)
      check(key.length >= 2, 'Clé de jalon trop courte : précisez le libellé')
      if (x.id) {
        const [before] = await tx
          .select()
          .from(constructionMilestones)
          .where(
            and(eq(constructionMilestones.tenant_id, tenant_id), eq(constructionMilestones.id, x.id)),
          )
          .for('update')
        check(before && before.status === 'PLANNED', 'Jalon introuvable ou déjà constaté', 409)
        check(
          before!.project_id === x.project_id && before!.milestone_key === key,
          'Programme et clé de jalon figés : annulez puis recréez',
          409,
        )
        return changed(
          await tx
            .update(constructionMilestones)
            .set({
              label: x.label,
              sort_order: x.sort_order,
              planned_at: x.planned_at,
              updated_at: sql`now()`,
            })
            .where(eq(constructionMilestones.id, x.id))
            .returning({ id: constructionMilestones.id }),
        )
      }
      return changed(
        await tx
          .insert(constructionMilestones)
          .values({
            tenant_id,
            project_id: x.project_id,
            milestone_key: key,
            label: x.label,
            sort_order: x.sort_order,
            planned_at: x.planned_at,
            created_by: actor.id,
          })
          .returning({ id: constructionMilestones.id }),
      )
    }
    case 'reachMilestone': {
      allow(role, 'DAF', 'JURIDIQUE')
      await lockVefa(tx, tenant_id)
      const [before] = await tx
        .select()
        .from(constructionMilestones)
        .where(and(eq(constructionMilestones.tenant_id, tenant_id), eq(constructionMilestones.id, x.id)))
        .for('update')
      check(before && before.status === 'PLANNED', 'Jalon introuvable ou déjà constaté', 409)
      await tx
        .update(constructionMilestones)
        .set({
          status: 'REACHED',
          reached_at: x.reached_at,
          evidence_note: x.evidence_note,
          photo_url: x.photo_url,
          reached_by: actor.id,
          updated_at: sql`now()`,
        })
        .where(eq(constructionMilestones.id, x.id))
      await trace(
        tx,
        actor,
        'construction_milestones',
        x.id,
        x.evidence_note || 'Jalon constaté',
        { status: before!.status },
        { status: 'REACHED', reached_at: x.reached_at },
        'MILESTONE_REACHED',
      )
      // Le constat du jalon émet les appels des échéances correspondantes.
      // Permis/garantie manquants restent des alertes, pas des blocages.
      const calls = await issueCallsForMilestone(tx, actor, before!.project_id, before!.milestone_key)
      return { id: x.id, ...calls }
    }
    case 'cancelMilestone': {
      allow(role, 'DAF', 'JURIDIQUE')
      const entry = changed(
        await tx
          .update(constructionMilestones)
          .set({ status: 'CANCELLED', evidence_note: x.reason, updated_at: sql`now()` })
          .where(
            and(
              eq(constructionMilestones.tenant_id, tenant_id),
              eq(constructionMilestones.id, x.id),
              eq(constructionMilestones.status, 'PLANNED'),
            ),
          )
          .returning({ id: constructionMilestones.id }),
      )
      await trace(
        tx,
        actor,
        'construction_milestones',
        x.id,
        x.reason,
        {},
        { status: 'CANCELLED' },
        'MILESTONE_CANCELLED',
      )
      return entry
    }
    case 'generateSchedule': {
      allow(role, 'DAF', 'COMPTABLE', 'JURIDIQUE')
      return generateSchedule(tx, actor, x.deal_id)
    }
    case 'issueFundCall': {
      allow(role, 'DAF', 'COMPTABLE')
      return issueFundCall(tx, actor, x.id)
    }
    case 'cancelFundCall': {
      allow(role, 'DAF', 'COMPTABLE')
      const result = await cancelFundCall(tx, actor, x.id, x.reason)
      await trace(
        tx,
        actor,
        'fund_calls',
        x.id,
        x.reason,
        { status: 'ISSUED' },
        { status: 'CANCELLED' },
        'FUND_CALL_CANCELLED',
      )
      return result
    }
    case 'prenotation': {
      allow(role, 'DAF', 'JURIDIQUE')
      const state = await prenotationState(tx, tenant_id, x.deal_id)
      check(x.status !== 'REQUESTED' || x.requested_at, 'Date de demande de prénotation requise')
      check(x.status !== 'REGISTERED' || x.registered_at, 'Date d’inscription de la prénotation requise')
      const data = {
        status: x.status,
        threshold_pct: x.threshold_pct ?? String(state.threshold_pct),
        requested_at: x.requested_at,
        registered_at: x.registered_at,
        reference: x.reference,
        note: x.note,
      }
      const entry = changed(
        await tx
          .insert(prenotations)
          .values({ tenant_id, deal_id: x.deal_id, ...data, updated_by: actor.id })
          .onConflictDoUpdate({
            target: [prenotations.tenant_id, prenotations.deal_id],
            set: { ...data, updated_by: actor.id, updated_at: sql`now()` },
          })
          .returning({ id: prenotations.id }),
      )
      return {
        id: entry.id,
        paid_pct: state.paid_pct,
        threshold_pct: Number(data.threshold_pct),
        due_prenotation: state.due,
      }
    }
    case 'cheque': {
      allow(role, 'DAF', 'COMPTABLE')
      const { action, ...data } = x
      return createCheque(tx, actor, data)
    }
    case 'cancelCheque': {
      allow(role, 'DAF', 'COMPTABLE')
      const result = await cancelCheque(tx, actor, x.id, x.reason)
      await trace(tx, actor, 'cheques', x.id, x.reason, {}, { status: 'CANCELLED' }, 'CHEQUE_CANCELLED')
      return result
    }
    case 'bankRemittance': {
      allow(role, 'DAF', 'COMPTABLE')
      const { action, ...data } = x
      return createRemittance(tx, actor, data)
    }
    case 'cancelRemittance': {
      allow(role, 'DAF', 'COMPTABLE')
      const result = await cancelRemittance(tx, actor, x.id, x.reason)
      await trace(
        tx,
        actor,
        'bank_remittances',
        x.id,
        x.reason,
        { status: 'DEPOSITED' },
        { status: 'CANCELLED' },
        'REMITTANCE_CANCELLED',
      )
      return result
    }
    case 'chequeOutcome': {
      allow(role, 'DAF', 'COMPTABLE')
      const result = await chequeOutcome(tx, actor, x.id, x.outcome, x.date, x.reason)
      await trace(
        tx,
        actor,
        'cheques',
        x.id,
        x.reason || (x.outcome === 'CLEARED' ? 'Encaissement confirmé' : 'Impayé'),
        { status: 'REMITTED' },
        { status: x.outcome, payment_id: result.payment_id ?? null },
        x.outcome === 'CLEARED' ? 'CHEQUE_CLEARED' : 'CHEQUE_UNPAID',
      )
      return result
    }
    case 'titleTracking': {
      legal()
      const { action, ...data } = x
      return saveTitle(tx, actor, data)
    }
    case 'titleEvent': {
      legal()
      const { action, ...data } = x
      return addTitleEvent(tx, actor, data)
    }
    case 'documentTemplate': {
      allow(role, 'DAF', 'JURIDIQUE')
      validateTemplateText(x.title, x.body)
      const { action, id, ...data } = x
      const entry = changed(
        await (
          id
            ? tx
                .update(documentTemplates)
                .set({ ...data, updated_by: actor.id, updated_at: sql`now()` })
                .where(
                  and(eq(documentTemplates.id, id), eq(documentTemplates.tenant_id, tenant_id)),
                )
            : tx
                .insert(documentTemplates)
                .values({ tenant_id, ...data, created_by: actor.id, updated_by: actor.id })
        ).returning(),
      )
      return { id: entry.id }
    }
    case 'generateDocument': {
      allow(role, 'DAF', 'COMPTABLE', 'JURIDIQUE')
      const { action, ...data } = x
      return generateDocument(tx, actor, data)
    }
    case 'cancelGeneratedDocument': {
      allow(role, 'DAF', 'JURIDIQUE')
      const entry = changed(
        await tx
          .update(generatedDocuments)
          .set({
            status: 'CANCELLED',
            shared_with_buyer: false,
            cancel_reason: x.reason,
            cancelled_at: sql`now()`,
            cancelled_by: actor.id,
            updated_at: sql`now()`,
          })
          .where(
            and(
              eq(generatedDocuments.id, x.id),
              eq(generatedDocuments.tenant_id, tenant_id),
              eq(generatedDocuments.status, 'ISSUED'),
            ),
          )
          .returning({ id: generatedDocuments.id }),
      )
      await trace(tx, actor, 'generated_documents', x.id, x.reason, { status: 'ISSUED' }, { status: 'CANCELLED' }, 'DOCUMENT_CANCELLED')
      return { id: entry.id }
    }
    case 'shareGeneratedDocument': {
      allow(role, 'DAF', 'JURIDIQUE', 'COMMERCIAL')
      const entry = changed(
        await tx
          .update(generatedDocuments)
          .set({ shared_with_buyer: x.shared, updated_at: sql`now()` })
          .where(
            and(
              eq(generatedDocuments.id, x.id),
              eq(generatedDocuments.tenant_id, tenant_id),
              eq(generatedDocuments.status, 'ISSUED'),
            ),
          )
          .returning({ id: generatedDocuments.id }),
      )
      return { id: entry.id }
    }
    case 'portalAccess': {
      allow(role, 'DAF', 'JURIDIQUE')
      const result = await createPortalAccess(tx, actor, x.deal_id, x.duration_days)
      await trace(
        tx,
        actor,
        'portal_access',
        result.id,
        'Accès portail créé (jeton affiché une seule fois)',
        {},
        { deal_id: x.deal_id, expires_at: result.expires_at },
        'PORTAL_ACCESS_CREATED',
      )
      return result
    }
    case 'revokePortalAccess': {
      allow(role, 'DAF', 'JURIDIQUE')
      const entry = changed(
        await tx
          .update(portalAccess)
          .set({
            status: 'REVOKED',
            revoked_at: sql`now()`,
            revoked_by: actor.id,
            revoke_reason: x.reason,
            updated_at: sql`now()`,
          })
          .where(
            and(
              eq(portalAccess.id, x.id),
              eq(portalAccess.tenant_id, tenant_id),
              eq(portalAccess.status, 'ACTIVE'),
            ),
          )
          .returning({ id: portalAccess.id }),
      )
      await trace(tx, actor, 'portal_access', x.id, x.reason, { status: 'ACTIVE' }, { status: 'REVOKED' }, 'PORTAL_ACCESS_REVOKED')
      return { id: entry.id }
    }
    case 'portalRequestReply': {
      allow(role, 'DAF', 'JURIDIQUE', 'COMMERCIAL')
      const entry = changed(
        await tx
          .update(portalRequests)
          .set({
            status: x.status,
            response: x.response,
            responded_by: actor.id,
            responded_at: sql`now()`,
            updated_at: sql`now()`,
          })
          .where(and(eq(portalRequests.id, x.id), eq(portalRequests.tenant_id, tenant_id)))
          .returning({ id: portalRequests.id }),
      )
      return { id: entry.id }
    }
    case 'clientContact': {
      allow(role, 'DAF', 'JURIDIQUE')
      const entry = changed(
        await tx
          .update(clients)
          .set({ phone: x.phone, email: x.email })
          .where(and(eq(clients.id, x.id), eq(clients.tenant_id, tenant_id)))
          .returning({ id: clients.id }),
      )
      return { id: entry.id }
    }
    case 'setClientCin': {
      allow(role, 'DAF', 'JURIDIQUE')
      const [client] = await tx
        .select()
        .from(clients)
        .where(and(eq(clients.id, x.id), eq(clients.tenant_id, tenant_id)))
        .for('update')
      check(client && !client.anonymized_at, 'Acquéreur introuvable ou anonymisé', 409)
      const encrypted = encryptCin(tenant_id, x.id, x.cin)
      const { cin_masked, ...fields } = encrypted
      await tx
        .update(clients)
        .set({ ...fields, cin_updated_at: sql`now()` })
        .where(eq(clients.id, x.id))
      // Journal d'accès loi 09-08 : jamais la valeur, seulement le masque.
      await trace(
        tx,
        actor,
        'clients',
        x.id,
        'CIN enregistrée chiffrée',
        { cin_masked: maskCin(client!.cin_last2) },
        { cin_masked },
        'CIN_SET',
      )
      return { id: x.id, cin_masked }
    }
    case 'clearClientCin': {
      allow(role, 'DAF', 'JURIDIQUE')
      const [client] = await tx
        .select()
        .from(clients)
        .where(and(eq(clients.id, x.id), eq(clients.tenant_id, tenant_id)))
        .for('update')
      check(client?.cin_ciphertext, 'Aucune CIN enregistrée', 404)
      await tx
        .update(clients)
        .set({
          cin_ciphertext: null,
          cin_iv: null,
          cin_tag: null,
          cin_key_id: null,
          cin_last2: null,
          cin_updated_at: sql`now()`,
        })
        .where(eq(clients.id, x.id))
      await trace(tx, actor, 'clients', x.id, x.reason, { cin_masked: maskCin(client!.cin_last2) }, { cin_masked: null }, 'CIN_CLEARED')
      return { id: x.id, cin_masked: null }
    }
    case 'revealClientCin': {
      // Révélation réservée ADMIN/DAF/JURIDIQUE, motif obligatoire,
      // journalisée sans la valeur. COMPTABLE et COMMERCIAL : masqué seul.
      allow(role, 'DAF', 'JURIDIQUE')
      const [client] = await tx
        .select()
        .from(clients)
        .where(and(eq(clients.id, x.id), eq(clients.tenant_id, tenant_id)))
      check(client, 'Acquéreur introuvable', 404)
      const cin = decryptCin(tenant_id, client!)
      await trace(
        tx,
        actor,
        'clients',
        x.id,
        x.reason,
        {},
        { cin_masked: maskCin(client!.cin_last2) },
        'CIN_REVEALED',
      )
      return { id: x.id, cin, cin_masked: maskCin(client!.cin_last2) }
    }
    case 'recordConsent': {
      allow(role, 'DAF', 'JURIDIQUE')
      const [client] = await tx
        .select({ id: clients.id, anonymized_at: clients.anonymized_at })
        .from(clients)
        .where(and(eq(clients.id, x.client_id), eq(clients.tenant_id, tenant_id)))
      check(client && !client.anonymized_at, 'Acquéreur introuvable ou anonymisé', 409)
      const settings = await settingsOf(tx, tenant_id)
      const [entry] = await tx
        .insert(privacyConsents)
        .values({
          tenant_id,
          client_id: x.client_id,
          purpose: x.purpose,
          status: x.status,
          source: 'STAFF',
          notice_version: settings.privacy_notice_version,
          note: x.note,
          recorded_by: actor.id,
        })
        .returning({ id: privacyConsents.id })
      return { id: entry.id }
    }
    case 'exportClientData': {
      allow(role, 'DAF', 'JURIDIQUE')
      const [client] = await tx
        .select()
        .from(clients)
        .where(and(eq(clients.id, x.id), eq(clients.tenant_id, tenant_id)))
      check(client, 'Acquéreur introuvable', 404)
      const clientDeals = await tx
        .select()
        .from(deals)
        .where(and(eq(deals.tenant_id, tenant_id), eq(deals.client_id, x.id)))
      const dealIds = clientDeals.map((d) => d.id)
      const consents = await tx
        .select()
        .from(privacyConsents)
        .where(and(eq(privacyConsents.tenant_id, tenant_id), eq(privacyConsents.client_id, x.id)))
      const requests = await tx
        .select()
        .from(portalRequests)
        .where(and(eq(portalRequests.tenant_id, tenant_id), eq(portalRequests.client_id, x.id)))
      const documents = dealIds.length
        ? await tx
            .select({
              id: generatedDocuments.id,
              deal_id: generatedDocuments.deal_id,
              kind: generatedDocuments.kind,
              language: generatedDocuments.language,
              reference: generatedDocuments.reference,
              title: generatedDocuments.title,
              status: generatedDocuments.status,
              shared_with_buyer: generatedDocuments.shared_with_buyer,
              created_at: generatedDocuments.created_at,
            })
            .from(generatedDocuments)
            .where(eq(generatedDocuments.tenant_id, tenant_id))
        : []
      await trace(tx, actor, 'clients', x.id, 'Export des données de l’acquéreur (loi 09-08)', {}, { deals: dealIds.length }, 'PRIVACY_EXPORT')
      return {
        id: x.id,
        export_data: {
          exported_at: new Date().toISOString(),
          client: {
            id: client!.id,
            name: client!.name,
            phone: client!.phone,
            email: client!.email,
            cin_masked: maskCin(client!.cin_last2),
            anonymized_at: client!.anonymized_at,
          },
          deals: clientDeals,
          consents,
          portal_requests: requests,
          generated_documents: documents.filter((d) => dealIds.includes(d.deal_id)),
        },
      }
    }
    case 'anonymizeClient': {
      allow(role)
      check(x.confirm, 'Confirmation explicite requise pour anonymiser', 422)
      const [client] = await tx
        .select()
        .from(clients)
        .where(and(eq(clients.id, x.id), eq(clients.tenant_id, tenant_id)))
        .for('update')
      check(client && !client.anonymized_at, 'Acquéreur introuvable ou déjà anonymisé', 409)
      const active = await tx
        .select({ id: deals.id })
        .from(deals)
        .where(
          and(
            eq(deals.tenant_id, tenant_id),
            eq(deals.client_id, x.id),
            sql`${deals.status} IN ('DRAFT','ACTIVE')`,
          ),
        )
      check(!active.length, 'Dossier en cours : anonymisation refusée tant que la vente est active', 409)
      await tx
        .update(portalAccess)
        .set({
          status: 'REVOKED',
          revoked_at: sql`now()`,
          revoked_by: actor.id,
          revoke_reason: 'Anonymisation loi 09-08',
          updated_at: sql`now()`,
        })
        .where(
          and(
            eq(portalAccess.tenant_id, tenant_id),
            eq(portalAccess.client_id, x.id),
            eq(portalAccess.status, 'ACTIVE'),
          ),
        )
      const settings = await settingsOf(tx, tenant_id)
      for (const purpose of ['SALE_MANAGEMENT', 'PORTAL', 'DOCUMENT_SHARING', 'MARKETING'])
        await tx.insert(privacyConsents).values({
          tenant_id,
          client_id: x.id,
          purpose,
          status: 'WITHDRAWN',
          source: 'STAFF',
          notice_version: settings.privacy_notice_version,
          note: 'Anonymisation : ' + x.reason,
          recorded_by: actor.id,
        })
      await tx
        .update(clients)
        .set({
          name: 'Acquéreur anonymisé ' + x.id.slice(0, 8),
          phone: null,
          email: null,
          cin_ciphertext: null,
          cin_iv: null,
          cin_tag: null,
          cin_key_id: null,
          cin_last2: null,
          cin_updated_at: sql`now()`,
          anonymized_at: sql`now()`,
        })
        .where(eq(clients.id, x.id))
      await trace(tx, actor, 'clients', x.id, x.reason, {}, { anonymized: true }, 'PRIVACY_ANONYMIZED')
      return { id: x.id }
    }
    case 'alertAck': {
      // Centre d'alertes interne : acquittement journalisé, aucun envoi externe.
      await tx.insert(logs).values({
        tenant_id, actor_id: actor.id, action: 'ALERT_ACK', entity: 'alert_center',
        details: { alert_id: x.alert_id, note: x.note || null },
      })
      return { id: x.alert_id }
    }
    case 'orphanCleanup': {
      // Jamais automatique : admin, motif, confirmation, re-vérification.
      const settings = await settingsOf(tx, tenant_id)
      const referenced = (
        await tx.select({ id: acts.cloudinary_public_id }).from(acts).where(eq(acts.tenant_id, tenant_id))
      ).map((r) => r.id).filter(Boolean) as string[]
      const decision = orphanCleanupDecision({
        role, enabled: settings.orphan_cleanup_enabled, publicIds: x.public_ids,
        referenced, reason: x.reason, confirmation: x.confirmation,
      })
      check(decision.allowed, decision.reason, 403)
      const deleted = await cleanupOrphans(decision.ids)
      await tx.insert(logs).values({
        tenant_id, actor_id: actor.id, action: 'ORPHAN_CLEANUP', entity: 'cloudinary',
        details: { reason: x.reason, requested: decision.ids, deleted },
      })
      return { id: deleted[0] || decision.ids[0], count: deleted.length }
    }
    case 'deliverySettings': {
      const { action, ...data } = x
      await updateDeliverySettings(tx, actor, data)
      return { id: tenant_id }
    }
    case 'checklistCreate': {
      const { action, ...data } = x
      const created = await createChecklist(tx, actor, data)
      return { id: created.checklist.id, count: created.items.length }
    }
    case 'checklistItemAdd': {
      const { action, ...data } = x
      return { id: (await addChecklistItem(tx, actor, data)).id }
    }
    case 'checklistItemUpdate': {
      const { action, ...data } = x
      return { id: (await updateChecklistItem(tx, actor, data)).id }
    }
    case 'checklistTransition': {
      const { action, ...data } = x
      return { id: (await transitionChecklist(tx, actor, data)).id }
    }
    case 'checklistPv': {
      const { action, ...data } = x
      const updated = await recordPv(tx, actor, data)
      return { id: updated.id, sha256: updated.pv_sha256_hash || undefined }
    }
    case 'savCreate': {
      const { action, ...data } = x
      return { id: (await createSavCase(tx, actor, data)).id }
    }
    case 'savTransition': {
      const { action, ...data } = x
      return { id: (await transitionSavCase(tx, actor, data)).id }
    }
    case 'fiscalYearCreate': { const { action, ...data } = x; return { id: (await createFiscalYear(tx, actor, data)).id } }
    case 'fiscalYearClose': { const { action, ...data } = x; const r = await closeFiscalYear(tx, actor, data); return { id: r.id, sha256: r.close_sha256_hash || undefined } }
    case 'fiscalYearReopen': { const { action, ...data } = x; return { id: (await reopenFiscalYear(tx, actor, data)).id } }
    case 'commercialFlags': { const { action, ...data } = x; await updateCommercialFlags(tx, actor, data); return { id: tenant_id } }
    case 'agencyCreate': { const { action, ...data } = x; return { id: (await createAgency(tx, actor, data)).id } }
    case 'agencyArchive': { const { action, ...data } = x; return { id: (await archiveAgency(tx, actor, data)).id } }
    case 'allocationCreate': { const { action, ...data } = x; return { id: (await createAllocation(tx, actor, data)).id } }
    case 'allocationCancel': { const { action, ...data } = x; return { id: (await cancelAllocation(tx, actor, data)).id } }
    case 'attributionCreate': { const { action, ...data } = x; return { id: (await createAttribution(tx, actor, data)).id } }
    case 'settlementCreate': { const { action, ...data } = x; const r = await createSettlement(tx, actor, data); return { id: r.id } }
    case 'campaignCreate': { const { action, ...data } = x; return { id: (await createCampaign(tx, actor, data)).id } }
    case 'campaignTransition': { const { action, ...data } = x; return { id: (await transitionCampaign(tx, actor, data)).id } }
    case 'eoiCreate': { const { action, ...data } = x; const r = await createEoiEntry(tx, actor, data); return { id: r.id } }
    case 'eoiTransition': { const { action, ...data } = x; return { id: (await transitionEoiEntry(tx, actor, data)).id } }
    case 'showcaseUnit': { const { action, ...data } = x; return { id: (await setShowcaseUnit(tx, actor, data)).id } }
    case 'whatsappDraftCreate': { const { action, ...data } = x; return { id: (await createWhatsappDraft(tx, actor, data)).id } }
    case 'whatsappDraftDiscard': { const { action, ...data } = x; return { id: (await discardWhatsappDraft(tx, actor, data)).id } }
    case 'view': {
      const { action, ...data } = x
      return changed(
        await tx
          .insert(views)
          .values({ tenant_id, user_id: actor.id, ...data })
          .onConflictDoUpdate({
            target: [views.tenant_id, views.user_id, views.entity_type, views.name],
            set: { hidden: x.hidden, archived_at: null },
          })
          .returning({ id: views.id }),
      )
    }
  }
}
