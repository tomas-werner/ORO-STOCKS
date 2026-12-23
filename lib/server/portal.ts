import { createHash, randomBytes } from 'node:crypto'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import {
  acts,
  cheques,
  clients,
  constructionMilestones,
  dealInstallments,
  deals,
  fundCalls,
  generatedDocuments,
  payments,
  portalAccess,
  portalRequests,
  prenotations,
  privacyConsents,
  projects,
  tenants,
  units,
  unitTitles,
} from '../../db/schema'
import { asCents, check, today } from '../shared'
import { exactAmount } from '../bilingual'
import { privacyNoticeText } from '../privacy'
import { quotePartText, titleStatusLabel } from '../titles'
import { allocateCover, isLiveCheque } from '../cheques'
import { context, db, type Tx } from './db'
import { getSettings } from './reservations'

type Actor = { id: string; tenant_id: string }

export const portalTokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex')

// Création d'un accès portail par l'équipe : le jeton clair n'est retourné
// qu'une fois (à transmettre à l'acquéreur par le canal habituel), seule
// son empreinte SHA-256 est stockée. Un nouvel accès révoque l'ancien.
export async function createPortalAccess(
  tx: Tx,
  actor: Actor,
  deal_id: string,
  durationDays: number | null,
) {
  const [deal] = await tx
    .select()
    .from(deals)
    .where(and(eq(deals.tenant_id, actor.tenant_id), eq(deals.id, deal_id)))
    .for('update')
  check(deal && deal.status !== 'CANCELLED', 'Dossier introuvable ou résilié', 409)
  const [client] = await tx
    .select()
    .from(clients)
    .where(and(eq(clients.tenant_id, actor.tenant_id), eq(clients.id, deal!.client_id)))
  check(client && !client.anonymized_at, 'Acquéreur anonymisé : portail impossible', 409)
  const settings = await getSettings(tx, actor.tenant_id)
  const days = durationDays ?? settings.portal_access_days
  check(days >= 1 && days <= 365, 'Durée d’accès portail entre 1 et 365 jours', 422)
  await tx
    .update(portalAccess)
    .set({
      status: 'REVOKED',
      revoked_at: sql`now()`,
      revoked_by: actor.id,
      revoke_reason: 'Remplacé par un nouvel accès',
      updated_at: sql`now()`,
    })
    .where(
      and(
        eq(portalAccess.tenant_id, actor.tenant_id),
        eq(portalAccess.deal_id, deal_id),
        eq(portalAccess.status, 'ACTIVE'),
      ),
    )
  const token = randomBytes(32).toString('base64url')
  const expires = new Date(Date.now() + days * 86400000)
  const [entry] = await tx
    .insert(portalAccess)
    .values({
      tenant_id: actor.tenant_id,
      deal_id,
      client_id: deal!.client_id,
      token_hash: portalTokenHash(token),
      expires_at: expires.toISOString(),
      created_by: actor.id,
    })
    .returning()
  return {
    id: entry.id,
    token,
    path: '/portail/' + token,
    expires_at: entry.expires_at,
  }
}

const portalInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('view'), token: z.string().min(20).max(200) }),
  z.object({
    action: z.literal('consent'),
    token: z.string().min(20).max(200),
    granted: z.boolean(),
  }),
  z.object({
    action: z.literal('request'),
    token: z.string().min(20).max(200),
    kind: z.enum(['SAV', 'DOCUMENT', 'QUESTION', 'OTHER']).default('SAV'),
    subject: z.string().trim().min(2).max(160),
    body: z.string().trim().min(2).max(4000),
  }),
])

// Résolution du jeton : recherche par empreinte exacte sous la politique
// portal_lookup, puis bascule dans le contexte société (RLS complète).
// Jeton inconnu, révoqué ou expiré : même refus, sans détail.
async function resolvePortal(tx: Tx, token: string) {
  const hash = portalTokenHash(token)
  await tx.execute(sql`select set_config('app.portal_hash',${hash},true)`)
  const [found] = await tx
    .select()
    .from(portalAccess)
    .where(and(eq(portalAccess.token_hash, hash), eq(portalAccess.status, 'ACTIVE')))
  check(found, 'Lien portail invalide ou révoqué', 403)
  check(
    new Date(found!.expires_at).getTime() > Date.now(),
    'Lien portail expiré : demandez un nouvel accès à votre promoteur',
    403,
  )
  await context(tx, found!.tenant_id)
  const [access] = await tx
    .select()
    .from(portalAccess)
    .where(
      and(
        eq(portalAccess.tenant_id, found!.tenant_id),
        eq(portalAccess.id, found!.id),
        eq(portalAccess.status, 'ACTIVE'),
      ),
    )
    .for('update')
  check(access, 'Lien portail invalide ou révoqué', 403)
  return access!
}

async function latestConsent(tx: Tx, tenant_id: string, client_id: string) {
  const [consent] = await tx
    .select()
    .from(privacyConsents)
    .where(
      and(
        eq(privacyConsents.tenant_id, tenant_id),
        eq(privacyConsents.client_id, client_id),
        eq(privacyConsents.purpose, 'PORTAL'),
      ),
    )
    .orderBy(desc(privacyConsents.created_at), desc(privacyConsents.id))
    .limit(1)
  return consent
}

export async function portalAction(input: unknown) {
  const x = portalInput.parse(input)
  return db().transaction(async (tx) => {
    const access = await resolvePortal(tx, x.token)
    const t = access.tenant_id
    const settings = await getSettings(tx, t)
    const [deal] = await tx
      .select()
      .from(deals)
      .where(and(eq(deals.tenant_id, t), eq(deals.id, access.deal_id)))
    check(deal, 'Dossier introuvable', 404)
    const [unit] = await tx
      .select()
      .from(units)
      .where(and(eq(units.tenant_id, t), eq(units.id, deal!.unit_id)))
    const [project] = await tx
      .select()
      .from(projects)
      .where(and(eq(projects.tenant_id, t), eq(projects.id, unit!.project_id)))
    const [client] = await tx
      .select({ id: clients.id, name: clients.name, anonymized_at: clients.anonymized_at })
      .from(clients)
      .where(and(eq(clients.tenant_id, t), eq(clients.id, access.client_id)))
    check(client && !client.anonymized_at, 'Accès portail fermé', 403)
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, t))

    if (x.action === 'consent') {
      await tx.insert(privacyConsents).values({
        tenant_id: t,
        client_id: access.client_id,
        purpose: 'PORTAL',
        status: x.granted ? 'GRANTED' : 'WITHDRAWN',
        source: 'PORTAL',
        notice_version: settings.privacy_notice_version,
        note: x.granted ? 'Acceptation depuis le portail acquéreur' : 'Retrait depuis le portail acquéreur',
      })
      await tx
        .update(portalAccess)
        .set({ consent_at: x.granted ? sql`now()` : null, updated_at: sql`now()` })
        .where(eq(portalAccess.id, access.id))
      if (!x.granted)
        return { consent_required: true, withdrawn: true, notice_version: settings.privacy_notice_version }
    }

    const consent = await latestConsent(tx, t, access.client_id)
    if (!consent || consent.status !== 'GRANTED') {
      return {
        consent_required: true,
        company: tenant?.name || '',
        client: client!.name,
        project: project!.name,
        lot: unit!.lot_code,
        notice_version: settings.privacy_notice_version,
        notice_fr: privacyNoticeText(settings.privacy_notice_version, 'FR'),
        notice_ar: privacyNoticeText(settings.privacy_notice_version, 'AR'),
        expires_at: access.expires_at,
      }
    }

    if (x.action === 'request') {
      const [entry] = await tx
        .insert(portalRequests)
        .values({
          tenant_id: t,
          deal_id: access.deal_id,
          client_id: access.client_id,
          portal_access_id: access.id,
          kind: x.kind,
          subject: x.subject,
          body: x.body,
        })
        .returning()
      return { created: true, id: entry.id }
    }

    // Journal d'accès : compteur et dernier accès, au plus une écriture par
    // heure et par accès (l'audit suit via le déclencheur ps_log).
    const last = access.last_access_at ? new Date(access.last_access_at).getTime() : 0
    if (Date.now() - last > 3600000)
      await tx
        .update(portalAccess)
        .set({
          last_access_at: sql`now()`,
          access_count: access.access_count + 1,
          updated_at: sql`now()`,
        })
        .where(eq(portalAccess.id, access.id))

    const dealPayments = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.tenant_id, t), eq(payments.deal_id, deal!.id)))
      .orderBy(asc(payments.paid_at))
    const paidCents = dealPayments.filter((p) => p.is_released).reduce((s, p) => s + asCents(p.amount), 0)
    const escrowCents = dealPayments.filter((p) => !p.is_released).reduce((s, p) => s + asCents(p.amount), 0)
    const priceCents = asCents(deal!.agreed_price)
    const dealCheques = await tx
      .select()
      .from(cheques)
      .where(and(eq(cheques.tenant_id, t), eq(cheques.deal_id, deal!.id)))
      .orderBy(asc(cheques.due_at))
    const installmentRows = await tx
      .select()
      .from(dealInstallments)
      .where(and(eq(dealInstallments.tenant_id, t), eq(dealInstallments.deal_id, deal!.id)))
      .orderBy(desc(dealInstallments.generation), asc(dealInstallments.sort_order))
    const liveInstallments = installmentRows.filter((i) => i.status !== 'CANCELLED')
    const generation = liveInstallments[0]?.generation
    const installments = allocateCover(
      liveInstallments.filter((i) => i.generation === generation),
      paidCents + escrowCents,
      dealCheques.filter((c) => isLiveCheque(c.status)),
    ).map((i) => ({
      label: i.label,
      percent: i.percent,
      amount: exactAmount(asCents(i.amount)),
      paid: exactAmount(i.paid_cents),
      cheque: exactAmount(i.cheque_cents),
      remaining: exactAmount(i.remaining_cents),
      status: i.status,
      due_at: i.due_at,
      overdue: i.status === 'CALLED' && !!i.due_at && i.due_at < today() && i.remaining_cents > 0,
    }))
    const calls = await tx
      .select()
      .from(fundCalls)
      .where(and(eq(fundCalls.tenant_id, t), eq(fundCalls.deal_id, deal!.id)))
      .orderBy(desc(fundCalls.issued_at))
    const milestones = await tx
      .select()
      .from(constructionMilestones)
      .where(
        and(
          eq(constructionMilestones.tenant_id, t),
          eq(constructionMilestones.project_id, project!.id),
        ),
      )
      .orderBy(asc(constructionMilestones.sort_order), asc(constructionMilestones.created_at))
    const dealActs = await tx
      .select()
      .from(acts)
      .where(and(eq(acts.tenant_id, t), eq(acts.deal_id, deal!.id)))
      .orderBy(asc(acts.created_at))
    const [title] = await tx
      .select()
      .from(unitTitles)
      .where(and(eq(unitTitles.tenant_id, t), eq(unitTitles.unit_id, unit!.id)))
    const [prenotation] = await tx
      .select()
      .from(prenotations)
      .where(and(eq(prenotations.tenant_id, t), eq(prenotations.deal_id, deal!.id)))
    const documents = await tx
      .select({
        id: generatedDocuments.id,
        kind: generatedDocuments.kind,
        language: generatedDocuments.language,
        reference: generatedDocuments.reference,
        title: generatedDocuments.title,
        body: generatedDocuments.body,
        sha256_hash: generatedDocuments.sha256_hash,
        created_at: generatedDocuments.created_at,
      })
      .from(generatedDocuments)
      .where(
        and(
          eq(generatedDocuments.tenant_id, t),
          eq(generatedDocuments.deal_id, deal!.id),
          eq(generatedDocuments.shared_with_buyer, true),
          eq(generatedDocuments.status, 'ISSUED'),
        ),
      )
      .orderBy(desc(generatedDocuments.created_at))
      .limit(100)
    const requests = await tx
      .select()
      .from(portalRequests)
      .where(
        and(
          eq(portalRequests.tenant_id, t),
          eq(portalRequests.deal_id, deal!.id),
          eq(portalRequests.client_id, access.client_id),
        ),
      )
      .orderBy(desc(portalRequests.created_at))
      .limit(100)

    return {
      consent_required: false,
      company: tenant?.name || '',
      client: client!.name,
      project: project!.name,
      city: project!.city,
      lot: unit!.lot_code,
      kind: unit!.kind,
      area: unit!.area,
      deal_status: deal!.status,
      unit_status: unit!.status,
      price: exactAmount(priceCents),
      paid: exactAmount(paidCents),
      escrow: exactAmount(escrowCents),
      balance: exactAmount(Math.max(0, priceCents - paidCents - escrowCents)),
      paid_pct: priceCents ? Math.round(((paidCents + escrowCents) / priceCents) * 10000) / 100 : 0,
      tf_mere: project!.tf_mere,
      tf_individuel: title?.tf_individuel || unit!.tf_individuel,
      title_status: title?.status || 'MOTHER_ONLY',
      title_status_label: titleStatusLabel(title?.status || 'MOTHER_ONLY'),
      quote_part:
        title?.quote_part_numerator && title?.quote_part_denominator
          ? quotePartText({
              numerator: title.quote_part_numerator,
              denominator: title.quote_part_denominator,
            })?.text
          : null,
      prenotation: prenotation?.status || null,
      expires_at: access.expires_at,
      notice_version: settings.privacy_notice_version,
      installments,
      fund_calls: calls.map((c) => ({
        reference: c.reference,
        amount: exactAmount(asCents(c.amount)),
        issued_at: c.issued_at,
        due_at: c.due_at,
        status: c.status,
      })),
      payments: dealPayments.map((p) => ({
        paid_at: p.paid_at,
        amount: exactAmount(asCents(p.amount)),
        method: p.method,
        reference: p.reference,
        escrow: !p.is_released,
      })),
      cheques: dealCheques.map((c) => ({
        kind: c.instrument_kind,
        number: c.cheque_number,
        bank: c.bank,
        amount: exactAmount(asCents(c.amount)),
        due_at: c.due_at,
        status: c.status,
      })),
      milestones: milestones
        .filter((m) => m.status !== 'CANCELLED')
        .map((m) => ({
          label: m.label,
          status: m.status,
          planned_at: m.planned_at,
          reached_at: m.reached_at,
          evidence_note: m.evidence_note,
          photo_url: m.photo_url,
        })),
      acts: dealActs
        .filter((a) => !a.superseded_at)
        .map((a) => ({
          act_type: a.act_type,
          sent_at: a.sent_at,
          signed_at: a.signed_at,
          received_at: a.received_at,
          validated: !!a.validated_at,
        })),
      documents,
      requests: requests.map((r) => ({
        id: r.id,
        kind: r.kind,
        subject: r.subject,
        body: r.body,
        status: r.status,
        response: r.response,
        created_at: r.created_at,
        responded_at: r.responded_at,
      })),
    }
  })
}
