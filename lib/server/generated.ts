import { createHash } from 'node:crypto'
import { and, desc, eq, sql } from 'drizzle-orm'
import {
  clients,
  deals,
  documentTemplates,
  fundCalls,
  generatedDocuments,
  notaries,
  payments,
  projects,
  tenants,
  units,
  unitTitles,
} from '../../db/schema'
import { asCents, check, dateFR, today } from '../shared'
import {
  builtinTemplate,
  exactAmount,
  renderDocument,
  unknownDocumentKeys,
} from '../bilingual'
import { quotePartText } from '../titles'
import type { Tx } from './db'

type Actor = { id: string; tenant_id: string }

// Références DOC-AAAA-NNNN séquentielles par société, sérialisées par verrou.
async function nextReference(tx: Tx, tenant_id: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${'oro-documents:' + tenant_id}))`,
  )
  const year = today().slice(0, 4)
  const rows = await tx
    .select({ reference: generatedDocuments.reference })
    .from(generatedDocuments)
    .where(
      and(
        eq(generatedDocuments.tenant_id, tenant_id),
        sql`${generatedDocuments.reference} LIKE ${'DOC-' + year + '-%'}`,
      ),
    )
  const max = rows.reduce((m, r) => Math.max(m, Number(r.reference.split('-').pop()) || 0), 0)
  return `DOC-${year}-${String(max + 1).padStart(4, '0')}`
}

export function validateTemplateText(title: string, body: string) {
  const unknown = [...unknownDocumentKeys(title), ...unknownDocumentKeys(body)]
  check(
    !unknown.length,
    'Variables inconnues dans le modèle : ' + [...new Set(unknown)].join(', '),
    422,
  )
}

// Génère un document FR/AR figé pour un dossier : modèle du promoteur
// (actif, même type et langue) ou modèle intégré. Montants exacts au
// centime depuis les paiements enregistrés ; l'appel de fonds et le reçu
// reprennent le dernier appel émis / dernier paiement du dossier.
export async function generateDocument(
  tx: Tx,
  actor: Actor,
  input: {
    deal_id: string
    kind: string
    language: string
    template_id: string | null
    shared_with_buyer: boolean
  },
) {
  const [row] = await tx
    .select({
      deal: deals,
      unit: units,
      project: projects,
      client: clients,
      notary: notaries,
      tenant: tenants,
    })
    .from(deals)
    .innerJoin(units, and(eq(units.tenant_id, actor.tenant_id), eq(units.id, deals.unit_id)))
    .innerJoin(
      projects,
      and(eq(projects.tenant_id, actor.tenant_id), eq(projects.id, units.project_id)),
    )
    .innerJoin(
      clients,
      and(eq(clients.tenant_id, actor.tenant_id), eq(clients.id, deals.client_id)),
    )
    .innerJoin(
      notaries,
      and(eq(notaries.tenant_id, actor.tenant_id), eq(notaries.id, deals.notary_id)),
    )
    .innerJoin(tenants, eq(tenants.id, actor.tenant_id))
    .where(and(eq(deals.tenant_id, actor.tenant_id), eq(deals.id, input.deal_id)))
  check(row, 'Dossier introuvable', 404)
  const { deal, unit, project, client, notary, tenant } = row!
  check(deal.status !== 'CANCELLED' || input.kind === 'BALANCE_STATEMENT',
    'Dossier résilié : seul un relevé de solde peut être généré', 409)

  let template: { id: string | null; title: string; body: string }
  if (input.template_id) {
    const [custom] = await tx
      .select()
      .from(documentTemplates)
      .where(
        and(
          eq(documentTemplates.tenant_id, actor.tenant_id),
          eq(documentTemplates.id, input.template_id),
          eq(documentTemplates.is_active, true),
        ),
      )
    check(custom, 'Modèle introuvable ou archivé', 404)
    check(
      custom!.kind === input.kind && custom!.language === input.language,
      'Modèle d’un autre type ou d’une autre langue',
      422,
    )
    template = { id: custom!.id, title: custom!.title, body: custom!.body }
  } else {
    const [custom] = await tx
      .select()
      .from(documentTemplates)
      .where(
        and(
          eq(documentTemplates.tenant_id, actor.tenant_id),
          eq(documentTemplates.kind, input.kind),
          eq(documentTemplates.language, input.language),
          eq(documentTemplates.is_active, true),
        ),
      )
      .orderBy(desc(documentTemplates.updated_at))
      .limit(1)
    template = custom
      ? { id: custom.id, title: custom.title, body: custom.body }
      : { id: null, ...builtinTemplate(input.kind, input.language) }
  }
  validateTemplateText(template.title, template.body)

  const dealPayments = await tx
    .select()
    .from(payments)
    .where(and(eq(payments.tenant_id, actor.tenant_id), eq(payments.deal_id, deal.id)))
    .orderBy(desc(payments.paid_at), desc(payments.id))
  const paidCents = dealPayments
    .filter((p) => p.is_released)
    .reduce((s, p) => s + asCents(p.amount), 0)
  const escrowCents = dealPayments
    .filter((p) => !p.is_released)
    .reduce((s, p) => s + asCents(p.amount), 0)
  const priceCents = asCents(deal.agreed_price)
  const balanceCents = Math.max(0, priceCents - paidCents - escrowCents)

  const [lastCall] = await tx
    .select()
    .from(fundCalls)
    .where(
      and(
        eq(fundCalls.tenant_id, actor.tenant_id),
        eq(fundCalls.deal_id, deal.id),
        eq(fundCalls.status, 'ISSUED'),
      ),
    )
    .orderBy(desc(fundCalls.issued_at), desc(fundCalls.created_at))
    .limit(1)
  const [title] = await tx
    .select()
    .from(unitTitles)
    .where(and(eq(unitTitles.tenant_id, actor.tenant_id), eq(unitTitles.unit_id, unit.id)))
  const quote = title?.quote_part_numerator && title?.quote_part_denominator
    ? quotePartText({
        numerator: title.quote_part_numerator,
        denominator: title.quote_part_denominator,
      })?.text
    : null

  const reference = await nextReference(tx, actor.tenant_id)
  const amountCents =
    input.kind === 'FUND_CALL'
      ? lastCall
        ? asCents(lastCall.amount)
        : balanceCents
      : input.kind === 'PAYMENT_RECEIPT'
        ? dealPayments[0]
          ? asCents(dealPayments[0].amount)
          : 0
        : balanceCents
  if (input.kind === 'PAYMENT_RECEIPT')
    check(dealPayments.length, 'Aucun paiement enregistré : reçu impossible', 422)
  const values: Record<string, string> = {
    societe: tenant.name,
    acquereur: client.name,
    lot: unit.lot_code,
    projet: project.name,
    ville: project.city,
    prix: exactAmount(priceCents),
    paye: exactAmount(paidCents + escrowCents),
    sequestre: exactAmount(escrowCents),
    solde: exactAmount(balanceCents),
    montant: exactAmount(amountCents),
    echeance: lastCall ? lastCall.reference + ' · ' + dateFR(lastCall.due_at) : '—',
    date: dateFR(today()),
    reference,
    tf_mere: project.tf_mere,
    tf_individuel: title?.tf_individuel || unit.tf_individuel || '—',
    quote_part: quote || '—',
    notaire: notary.name,
  }
  const titleText = renderDocument(template.title, values)
  const body = renderDocument(template.body, values)
  check(body.length <= 12000, 'Document généré trop long', 422)
  const [entry] = await tx
    .insert(generatedDocuments)
    .values({
      tenant_id: actor.tenant_id,
      deal_id: deal.id,
      template_id: template.id,
      kind: input.kind,
      language: input.language,
      reference,
      title: titleText,
      body,
      sha256_hash: createHash('sha256').update(body).digest('hex'),
      shared_with_buyer: input.shared_with_buyer,
      issued_by: actor.id,
    })
    .returning()
  return {
    id: entry.id,
    reference,
    sha256: entry.sha256_hash,
    document_title: titleText,
    document_body: body,
  }
}
