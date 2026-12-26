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
  vefaProfiles,
  vefaProfileLines,
  projectCompliance,
  constructionMilestones,
  dealInstallments,
  fundCalls,
  prenotations,
  bankRemittances,
  cheques,
  unitTitles,
  titleEvents,
  documentTemplates,
  generatedDocuments,
  portalAccess,
  portalRequests,
  privacyConsents,
} from '../../db/schema'
import { sweepReservations } from './reservations'
import type { Tx, Actor } from './db'
import { asCents, can, today } from '../shared'
import { paidPercent, vefaAlerts } from '../vefa'
import { allocateCover, collectionAlerts, collectionTotals, isLiveCheque, recoveryFor } from '../cheques'
import { titleAlerts } from '../titles'
import { maskCin } from '../privacy'
import { cinEncryptionConfigured } from './privacy'
import { totpEncryptionConfigured } from './totp'
import { SNAPSHOT_LIMITS, snapshotPagination } from '../production'
import { internalAlerts } from '../alerts'
import { fundCallReminders, stockAnomalies } from './vefa'
import { getDeliverySettings, listDelivery } from './delivery'
import { listFiscalYears } from './fiscal'
import { listCommercial } from './commercial'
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
    .limit(SNAPSHOT_LIMITS.units)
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
    : await tx.select().from(deals).where(eq(deals.tenant_id, t)).orderBy(desc(deals.created_at)).limit(SNAPSHOT_LIMITS.deals)
  const actList = !vault
    ? []
    : await tx.select().from(acts).where(eq(acts.tenant_id, t)).orderBy(desc(acts.created_at)).limit(SNAPSHOT_LIMITS.acts)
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
          totp_enabled_at: users.totp_enabled_at,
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
  // --- Lot 3 VEFA -----------------------------------------------------------
  // Profils, conformité permis/garantie et jalons : visibles de tous les
  // rôles (le commercial doit voir les alertes avant de vendre). Échéanciers,
  // appels et prénotations : DAF, comptable, juridique.
  const vefaFinance = can(role, 'DAF', 'COMPTABLE', 'JURIDIQUE')
  const profileList = await tx
    .select()
    .from(vefaProfiles)
    .where(eq(vefaProfiles.tenant_id, t))
    .orderBy(asc(vefaProfiles.created_at))
  const profileLines = await tx
    .select()
    .from(vefaProfileLines)
    .where(and(eq(vefaProfileLines.tenant_id, t), eq(vefaProfileLines.is_active, true)))
    .orderBy(asc(vefaProfileLines.sort_order))
  const complianceList = await tx
    .select()
    .from(projectCompliance)
    .where(eq(projectCompliance.tenant_id, t))
  const milestoneList = await tx
    .select()
    .from(constructionMilestones)
    .where(eq(constructionMilestones.tenant_id, t))
    .orderBy(asc(constructionMilestones.sort_order), asc(constructionMilestones.created_at))
  const allDeals = commercial ? [] : await tx.select().from(deals).where(eq(deals.tenant_id, t))
  const paidRows = commercial
    ? []
    : await tx
        .select({ deal_id: payments.deal_id, total: sql<string>`coalesce(sum(${payments.amount}),0)::text` })
        .from(payments)
        .where(eq(payments.tenant_id, t))
        .groupBy(payments.deal_id)
  const paidByDeal = new Map<string, number>()
  for (const p of paidRows) paidByDeal.set(p.deal_id, asCents(p.total))
  // --- Lot 4 encaissements -------------------------------------------------
  // Chèques/effets et remises : DAF, comptable, administrateur uniquement.
  const chequeList = finance
    ? await tx
        .select()
        .from(cheques)
        .where(eq(cheques.tenant_id, t))
        .orderBy(asc(cheques.due_at), asc(cheques.created_at))
        .limit(5000)
    : []
  const remittanceList = finance
    ? await tx
        .select()
        .from(bankRemittances)
        .where(eq(bankRemittances.tenant_id, t))
        .orderBy(desc(bankRemittances.deposited_at), desc(bankRemittances.created_at))
        .limit(1000)
    : []
  const liveByDeal = new Map<string, typeof chequeList>()
  for (const c of chequeList.filter((c) => isLiveCheque(c.status))) {
    const list = liveByDeal.get(c.deal_id) || []
    list.push(c)
    liveByDeal.set(c.deal_id, list)
  }
  const unitById = new Map(source.map((u) => [u.id, u]))
  const clientNames = new Map(
    (commercial
      ? []
      : await tx
          .select({ id: clients.id, name: clients.name })
          .from(clients)
          .where(eq(clients.tenant_id, t))
    ).map((c) => [c.id, c.name]),
  )
  const installmentRows = vefaFinance
    ? await tx
        .select()
        .from(dealInstallments)
        .where(eq(dealInstallments.tenant_id, t))
        .orderBy(
          asc(dealInstallments.deal_id),
          desc(dealInstallments.generation),
          asc(dealInstallments.sort_order),
        )
        .limit(5000)
    : []
  // Génération courante par dossier, imputation FIFO des paiements.
  const byDealInst = new Map<string, typeof installmentRows>()
  for (const row of installmentRows) {
    const list = byDealInst.get(row.deal_id) || []
    list.push(row)
    byDealInst.set(row.deal_id, list)
  }
  const installmentList = [...byDealInst.entries()].flatMap(([deal_id, rows]) => {
    const live = rows.filter((r) => r.status !== 'CANCELLED')
    const generation = live[0]?.generation
    return allocateCover(
      live.filter((r) => r.generation === generation),
      paidByDeal.get(deal_id) || 0,
      liveByDeal.get(deal_id) || [],
    ).map((r) => ({
      ...r,
      paid_amount: (r.paid_cents / 100).toFixed(2),
      cheque_amount: (r.cheque_cents / 100).toFixed(2),
      remaining_amount: (r.remaining_cents / 100).toFixed(2),
      overdue: r.status === 'CALLED' && !!r.due_at && r.due_at < today() && r.remaining_cents > 0,
    }))
  })
  const fundCallList = vefaFinance
    ? await tx
        .select()
        .from(fundCalls)
        .where(eq(fundCalls.tenant_id, t))
        .orderBy(desc(fundCalls.issued_at), desc(fundCalls.created_at))
        .limit(1000)
    : []
  const prenotationList = vefaFinance
    ? await tx.select().from(prenotations).where(eq(prenotations.tenant_id, t))
    : []
  const activeProfiles = profileList.filter((p) => p.status === 'ACTIVE')
  const rules: Record<
    string,
    {
      prenotation_threshold_pct: number
      guarantee_alert_days: number
      permit_alert_days: number
      hasProfile: boolean
    }
  > = {}
  for (const project of projectList) {
    const resolved =
      activeProfiles.find((p) => p.project_id === project.id) ||
      activeProfiles.find((p) => !p.project_id)
    rules[project.id] = resolved
      ? {
          prenotation_threshold_pct: Number(resolved.prenotation_threshold_pct),
          guarantee_alert_days: resolved.guarantee_alert_days,
          permit_alert_days: resolved.permit_alert_days,
          hasProfile: true,
        }
      : {
          prenotation_threshold_pct: 50,
          guarantee_alert_days: 30,
          permit_alert_days: 30,
          hasProfile: false,
        }
  }
  const alerts = vefaAlerts({
    day: today(),
    projects: projectList,
    compliance: complianceList,
    rules,
    deals: allDeals.map((d) => ({
      id: d.id,
      project_id: unitById.get(d.unit_id)?.project_id || '',
      lot_code: unitById.get(d.unit_id)?.lot_code || '',
      client: clientNames.get(d.client_id) || '',
      status: d.status,
      agreed_price: d.agreed_price,
      paid_cents: paidByDeal.get(d.id) || 0,
    })),
    installments: installmentList,
    milestones: milestoneList,
    prenotations: prenotationList,
  }).filter(
    // Le commercial ne voit que les alertes programme (permis, garantie, profil).
    (a) => !commercial || !a.deal_id,
  )
  const vefaPaid = vefaFinance
    ? allDeals.map((d) => ({
        deal_id: d.id,
        paid_pct: paidPercent(paidByDeal.get(d.id) || 0, asCents(d.agreed_price)),
        threshold_pct:
          Number(prenotationList.find((p) => p.deal_id === d.id)?.threshold_pct) ||
          rules[unitById.get(d.unit_id)?.project_id || '']?.prenotation_threshold_pct ||
          50,
      }))
    : []

  const recoveryList = finance
    ? allDeals
        .filter((d) => d.status !== 'CANCELLED')
        .map((d) => {
          const lines = installmentList.filter((i) => i.deal_id === d.id)
          const overdueLines = lines.filter((i) => i.overdue)
          const rec = recoveryFor({
            deal_id: d.id,
            price_cents: asCents(d.agreed_price),
            paid_cents: paidByDeal.get(d.id) || 0,
            cheques: chequeList.filter((c) => c.deal_id === d.id),
            day: today(),
            overdueCallCents: overdueLines.reduce((sum, i) => sum + i.remaining_cents, 0),
          })
          const oldestOverdue = overdueLines
            .map((i) => i.due_at)
            .filter(Boolean)
            .sort()[0]
          return {
            ...rec,
            lot_code: unitById.get(d.unit_id)?.lot_code || '',
            client: clientNames.get(d.client_id) || '',
            overdue_since_days: oldestOverdue
              ? Math.round((Date.parse(today()) - Date.parse(oldestOverdue)) / 86400000)
              : null,
          }
        })
    : []
  const dealLabel = new Map(
    allDeals.map((d) => [
      d.id,
      {
        lot_code: unitById.get(d.unit_id)?.lot_code || '',
        client: clientNames.get(d.client_id) || '',
      },
    ]),
  )
  const collectionAlertList = finance
    ? collectionAlerts({
        day: today(),
        settings,
        cheques: chequeList.map((c) => ({
          ...c,
          lot_code: dealLabel.get(c.deal_id)?.lot_code || '',
          client: dealLabel.get(c.deal_id)?.client || '',
        })),
        remittances: remittanceList,
        recoveries: recoveryList,
      })
    : []
  const collectionSummary = finance
    ? {
        ...collectionTotals(chequeList, today()),
        remaining_cents: recoveryList.reduce((sum, r) => sum + r.remaining_cents, 0),
        covered_cents: recoveryList.reduce((sum, r) => sum + r.covered_cents, 0),
        net_cents: recoveryList.reduce((sum, r) => sum + r.net_cents, 0),
        overdue_cents: recoveryList.reduce((sum, r) => sum + r.overdue_cents, 0),
      }
    : null

  // --- Lot 5 TF, portail, documents FR/AR, loi 09-08 -----------------------
  // Suivi TF visible de tous (le TF individuel l'était déjà) ; événements
  // fonciers, documents, consentements et journal d'accès réservés aux
  // rôles métier ; demandes portail aussi au commercial (SAV).
  const titleList = await tx
    .select()
    .from(unitTitles)
    .where(eq(unitTitles.tenant_id, t))
    .orderBy(asc(unitTitles.created_at))
    .limit(5000)
  const titleEventList = commercial
    ? []
    : await tx
        .select()
        .from(titleEvents)
        .where(eq(titleEvents.tenant_id, t))
        .orderBy(desc(titleEvents.event_at), desc(titleEvents.created_at))
        .limit(1000)
  const mortgageList = vault
    ? await tx
        .select()
        .from(encumbrances)
        .where(eq(encumbrances.tenant_id, t))
        .orderBy(desc(encumbrances.released_at))
    : []
  const titleAlertList = titleAlerts({
    day: today(),
    alertDays: settings.title_alert_days,
    projects: projectList,
    units: source,
    titles: titleList,
    encumbrances: mortgageList,
  }).filter((a) => !commercial || a.kind === 'TITLE_MISSING_SOLD')
  const documentRole = can(role, 'DAF', 'COMPTABLE', 'JURIDIQUE')
  const templateList = documentRole
    ? await tx
        .select()
        .from(documentTemplates)
        .where(eq(documentTemplates.tenant_id, t))
        .orderBy(desc(documentTemplates.updated_at))
        .limit(200)
    : []
  const generatedList = documentRole
    ? await tx
        .select()
        .from(generatedDocuments)
        .where(eq(generatedDocuments.tenant_id, t))
        .orderBy(desc(generatedDocuments.created_at))
        .limit(500)
    : []
  const portalRole = can(role, 'DAF', 'JURIDIQUE', 'COMMERCIAL')
  const portalAccessList = portalRole
    ? await tx
        .select({
          id: portalAccess.id,
          deal_id: portalAccess.deal_id,
          client_id: portalAccess.client_id,
          status: portalAccess.status,
          expires_at: portalAccess.expires_at,
          last_access_at: portalAccess.last_access_at,
          access_count: portalAccess.access_count,
          consent_at: portalAccess.consent_at,
          revoked_at: portalAccess.revoked_at,
          revoke_reason: portalAccess.revoke_reason,
          created_at: portalAccess.created_at,
        })
        .from(portalAccess)
        .where(eq(portalAccess.tenant_id, t))
        .orderBy(desc(portalAccess.created_at))
        .limit(1000)
    : []
  const portalRequestList = portalRole
    ? await tx
        .select()
        .from(portalRequests)
        .where(eq(portalRequests.tenant_id, t))
        .orderBy(desc(portalRequests.created_at))
        .limit(1000)
    : []
  const consentList = can(role, 'DAF', 'JURIDIQUE')
    ? await tx
        .select()
        .from(privacyConsents)
        .where(eq(privacyConsents.tenant_id, t))
        .orderBy(desc(privacyConsents.created_at))
        .limit(1000)
    : []
  const privacyJournal = can(role, 'DAF', 'JURIDIQUE')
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
        .where(
          and(
            eq(logs.tenant_id, t),
            sql`${logs.action} LIKE 'CIN\_%' OR ${logs.action} LIKE 'PRIVACY\_%' OR ${logs.action} LIKE 'PORTAL\_%'`,
          ),
        )
        .orderBy(desc(logs.created_at))
        .limit(200)
    : []
  // Acquéreurs : jamais le chiffré CIN au navigateur, seulement le masque.
  const clientList = commercial
    ? []
    : (
        await tx
          .select({
            id: clients.id,
            tenant_id: clients.tenant_id,
            name: clients.name,
            phone: clients.phone,
            email: clients.email,
            cin_last2: clients.cin_last2,
            cin_updated_at: clients.cin_updated_at,
            anonymized_at: clients.anonymized_at,
          })
          .from(clients)
          .where(eq(clients.tenant_id, t))
      ).map((c) => ({ ...c, cin_masked: maskCin(c.cin_last2), has_cin: !!c.cin_last2 }))


  const optionsList = can(role, 'DAF', 'JURIDIQUE', 'COMMERCIAL')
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
      : []
  const waitlistList = can(role, 'DAF', 'JURIDIQUE', 'COMMERCIAL')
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
      : []
  const notificationsList = can(role, 'DAF', 'JURIDIQUE')
      ? await tx
          .select()
          .from(preparedNotifications)
          .where(eq(preparedNotifications.tenant_id, t))
          .orderBy(desc(preparedNotifications.prepared_at))
          .limit(200)
      : []
  const [me] = await tx
    .select({ totp_enabled_at: users.totp_enabled_at, totp_pending: users.totp_ciphertext })
    .from(users)
    .where(and(eq(users.id, id), eq(users.tenant_id, t)))
  // Lot 8 — centre d'alertes interne unifié + journal d'acquittement.
  // Aucun envoi externe : lecture, action directe, acquittement tracé.
  const alertJournal = await tx
    .select({ id: logs.id, actor: users.name, action: logs.action, created_at: logs.created_at, details: logs.details })
    .from(logs)
    .leftJoin(users, and(eq(users.id, logs.actor_id), eq(users.tenant_id, t)))
    .where(and(eq(logs.tenant_id, t), sql`${logs.action} IN ('ALERT_ACK','ORPHAN_CLEANUP','EXPORT_ACCOUNTING')`))
    .orderBy(desc(logs.created_at)).limit(100)
  const ackedAlerts = new Set(alertJournal.filter((j) => j.action === 'ALERT_ACK').map((j) => String(j.details.alert_id || '')))
  const alertCenter = internalAlerts({
    day: today(), horizonDays: settings.alert_horizon_days, optionAlertDays: settings.option_alert_days,
    vefaAlerts: alerts, collectionAlerts: collectionAlertList, titleAlerts: titleAlertList,
    fundCalls: fundCallList, options: optionsList, notifications: notificationsList,
    dealLabel: (id) => { const d = dealLabel.get(id); return d ? '· ' + d.lot_code + ' · ' + d.client : '' },
    unitLabel: (id) => unitById.get(id)?.lot_code || '',
  }).map((a) => ({ ...a, acked: ackedAlerts.has(a.id) }))
  // P1 1.10.0 — anomalies stock et relances d'appels dues, lecture seule,
  // aucun envoi externe. Réservé finance/admin comme les appels de fonds.
  const anomalies = finance || admin ? await stockAnomalies(tx) : []
  const deliveryVisible = can(role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  const delivery = deliveryVisible ? await listDelivery(tx, t) : { checklists: [], savCases: [] }
  const deliverySettings = await getDeliverySettings(tx, t)
  const fiscalYears = can(role, 'DAF', 'COMPTABLE') ? await listFiscalYears(tx, t) : []
  // P3 1.14.0 : lecture bornée, montants de commission filtrés dans
  // listCommercial (DAF/COMPTABLE/ADMIN), drapeaux visibles de tous.
  const commercialData = await listCommercial(tx, user)
  const reminders = finance || admin ? await fundCallReminders(tx, t) : []
  for (const a of anomalies)
    alertCenter.unshift({
      id: 'anomaly:' + a.kind + ':' + (a.unit_id || a.deal_id || a.lot_code || ''),
      category: 'ANOMALY', kind: a.kind,
      severity: a.severity === 'danger' ? 'danger' : 'warning',
      message: `Anomalie stock ${a.kind}${a.lot_code ? ' · lot ' + a.lot_code : ''} — à vérifier avant toute nouvelle promesse sur ce lot.`,
      due_at: null, deal_id: a.deal_id, unit_id: a.unit_id,
      action: a.deal_id
        ? { kind: 'deal', target: a.deal_id, label: 'Ouvrir le dossier' }
        : a.unit_id
          ? { kind: 'unit', target: a.unit_id, label: 'Ouvrir le lot' }
          : { kind: 'settings', target: 'alerts', label: 'Centre d’alertes' },
      acked: ackedAlerts.has('anomaly:' + a.kind + ':' + (a.unit_id || a.deal_id || a.lot_code || '')),
    })
  return {
    user: {
      ...user,
      totp_enabled: !!me?.totp_enabled_at,
      totp_pending: !!me?.totp_pending && !me?.totp_enabled_at,
    },
    orgs,
    day: today(),
    projects: projectList,
    units: unitList,
    notaries: notaryList.map((n) => (commercial ? { ...n, phone: null, email: null } : n)),
    clients: clientList,
    deals: dealList,
    acts: actList,
    payments: finance
      ? await tx.select().from(payments).where(eq(payments.tenant_id, t)).orderBy(desc(payments.paid_at)).limit(SNAPSHOT_LIMITS.payments)
      : [],
    mortgages: mortgageList,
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
    options: optionsList,
    waitlist: waitlistList,
    notifications: notificationsList,
    vefaProfiles: profileList,
    vefaProfileLines: profileLines,
    compliance: complianceList,
    milestones: milestoneList,
    installments: installmentList,
    fundCalls: fundCallList,
    prenotations: prenotationList,
    vefaAlerts: alerts,
    vefaPaid,
    cheques: chequeList,
    remittances: remittanceList,
    recovery: recoveryList,
    collectionAlerts: collectionAlertList,
    collectionSummary,
    titles: titleList,
    titleEvents: titleEventList,
    titleAlerts: titleAlertList,
    documentTemplates: templateList,
    generatedDocuments: generatedList,
    portalAccess: portalAccessList,
    portalRequests: portalRequestList,
    consents: consentList,
    privacyJournal,
    alertCenter,
    alertJournal,
    stockAnomalies: anomalies,
    fundCallReminders: reminders,
    delivery,
    deliverySettings,
    fiscalYears,
    commercial: commercialData,
    pagination: snapshotPagination({
      units: unitList.length,
      deals: dealList.length,
      acts: actList.length,
      clients: clientList.length,
      cheques: chequeList.length,
      installments: installmentList.length,
      titles: titleList.length,
      audit: audit.length,
    }),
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
          cinEncryption: cinEncryptionConfigured(),
          totpEncryption: totpEncryptionConfigured(),
        }
      : null,
  }
}
export type Data = Awaited<ReturnType<typeof snapshot>>
