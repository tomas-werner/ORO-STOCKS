import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx } from '../scripts/database'
import { demoAccount, scoped, type Principal } from '../lib/server/db'
import { execute } from '../lib/server/actions'
import { snapshot } from '../lib/server/read'
import { portalAction } from '../lib/server/portal'
import { decryptCin, encryptCin } from '../lib/server/privacy'
import { quotePartSum, quotePartText, titleAlerts } from '../lib/titles'
import { builtinTemplate, exactAmount, renderDocument } from '../lib/bilingual'
import { maskCin, normalizeCin } from '../lib/privacy'
import { defaultSettings, today } from '../lib/shared'
import { portalAccess } from '../db/schema'

const past = (days: number) =>
  new Date(Date.parse(today()) - days * 86400000).toISOString().slice(0, 10)

test('Lot 5 calculs purs : quote-part exacte, alertes TF, documents FR/AR, masque CIN', () => {
  assert.equal(quotePartText({ numerator: 250, denominator: 10000 })?.text, '1/40 · 2,5 %')
  assert.equal(
    quotePartSum([
      { numerator: 1, denominator: 3 },
      { numerator: 1, denominator: 3 },
      { numerator: 1, denominator: 3 },
    ]).complete,
    true,
  )
  assert.equal(
    quotePartSum([
      { numerator: 6000, denominator: 10000 },
      { numerator: 5000, denominator: 10000 },
    ]).over,
    true,
  )
  const alerts = titleAlerts({
    day: today(),
    alertDays: 30,
    projects: [{ id: 'p1', name: 'Alia', tf_mere: '82/01' }],
    units: [
      { id: 'u1', project_id: 'p1', lot_code: 'A-1', status: 'SOLD' },
      { id: 'u2', project_id: 'p1', lot_code: 'A-2', status: 'AVAILABLE' },
    ],
    titles: [
      {
        unit_id: 'u1',
        status: 'SPLIT_REQUESTED',
        tf_individuel: null,
        quote_part_numerator: 6000,
        quote_part_denominator: 10000,
        split_requested_at: past(45),
      },
      {
        unit_id: 'u2',
        status: 'MOTHER_ONLY',
        tf_individuel: null,
        quote_part_numerator: 5000,
        quote_part_denominator: 10000,
        split_requested_at: null,
      },
    ],
    encumbrances: [
      { unit_id: 'u1', bank: 'Banque Test', requested_at: past(40), released_at: null },
    ],
  })
  assert.deepEqual(
    alerts.map((a) => a.kind).sort(),
    ['QUOTE_PART_OVER', 'RELEASE_STALE', 'TITLE_MISSING_SOLD', 'TITLE_SPLIT_STALE'],
  )
  assert.equal(exactAmount(123456789), '1 234 567,89')
  assert.equal(exactAmount(-50), '-0,50')
  const ar = builtinTemplate('BALANCE_STATEMENT', 'AR')
  assert.match(renderDocument(ar.body, { societe: 'Atlas', date: '01/01/2026', acquereur: 'X', lot: 'A-1', projet: 'Alia', ville: 'Rabat', prix: '1,00', paye: '0,50', sequestre: '0,00', solde: '0,50', tf_mere: '82/01', tf_individuel: '—', quote_part: '—', notaire: 'Me Test', reference: 'DOC-1', montant: '0,50', echeance: '—' }), /كشف الرصيد/)
  const bilingual = builtinTemplate('FUND_CALL', 'BILINGUAL')
  assert.match(bilingual.body, /Appel de fonds/)
  assert.match(bilingual.body, /طلب دفع/)
  assert.equal(normalizeCin(' ab-123 456 '), 'AB123456')
  assert.equal(maskCin('56'), '••••••56')
})

test('Lot 5 CIN : chiffrement AES-GCM, AAD, rotation de clé', () => {
  const tenant = '11111111-1111-1111-1111-111111111111'
  const client = '22222222-2222-2222-2222-222222222222'
  const oldKey = randomBytes(32).toString('base64')
  const newKey = randomBytes(32).toString('base64')
  process.env.CIN_ENCRYPTION_KEY = oldKey
  process.env.CIN_ENCRYPTION_KEY_ID = 'v1'
  delete process.env.CIN_ENCRYPTION_KEY_PREVIOUS
  const encrypted = encryptCin(tenant, client, 'AB123456')
  assert.equal(encrypted.cin_masked, '••••••56')
  assert.ok(!encrypted.cin_ciphertext.includes('AB123456'))
  const row = { id: client, ...encrypted }
  assert.equal(decryptCin(tenant, row), 'AB123456')
  // Copié sur un autre acquéreur ou une autre société : illisible (AAD).
  assert.throws(() => decryptCin(tenant, { ...row, id: '33333333-3333-3333-3333-333333333333' }))
  assert.throws(() => decryptCin('44444444-4444-4444-4444-444444444444', row))
  // Rotation : nouvelle clé courante, ancienne en PREVIOUS.
  process.env.CIN_ENCRYPTION_KEY = newKey
  process.env.CIN_ENCRYPTION_KEY_ID = 'v2'
  process.env.CIN_ENCRYPTION_KEY_PREVIOUS = oldKey
  assert.equal(decryptCin(tenant, row), 'AB123456')
  delete process.env.CIN_ENCRYPTION_KEY_PREVIOUS
  assert.throws(() => decryptCin(tenant, row), /illisible/)
  process.env.CIN_ENCRYPTION_KEY = oldKey
})

test('Lot 5 : TF lot par lot, portail, documents FR/AR, loi 09-08', async (t) => {
  const pg = await temporaryDatabase()
  t.after(pg.stop)
  Object.assign(process.env, { NODE_ENV: 'development', PS_DEMO: '1', ORO_PERSIST: '1' })
  process.env.CIN_ENCRYPTION_KEY = randomBytes(32).toString('base64')
  process.env.CIN_ENCRYPTION_KEY_ID = 'test'
  delete process.env.CIN_ENCRYPTION_KEY_PREVIOUS
  await ownerTx((tx) => initCompany(tx, 'Atlas', 'ps.admin@gmail.com'))
  const user = (role: string) => demoAccount('ps.' + role + '@gmail.com')
  const admin = await user('admin')
  const cmd = async (w: Principal, input: unknown) => scoped(w, (tx, u) => execute(tx, u, input))
  const read = (w: Principal = admin) => scoped(w, snapshot)
  for (const role of ['COMMERCIAL', 'COMPTABLE', 'JURIDIQUE', 'DAF'])
    await cmd(admin, {
      action: 'user',
      name: role,
      email: 'ps.' + role.toLowerCase() + '@gmail.com',
      role,
      is_active: true,
    })
  const [legal, biz, daf, compta] = await Promise.all(
    ['juridique', 'commercial', 'daf', 'comptable'].map(user),
  )
  const pid = (await cmd(admin, { action: 'project', name: 'Alia', city: 'Rabat', tf_mere: '82/01' })).id
  const nid = (
    await cmd(admin, { action: 'notary', name: 'Me Test', city: 'Rabat', email: 'etude@example.com' })
  ).id
  const unit1 = await cmd(legal, {
    action: 'unit',
    project_id: pid,
    lot_code: 'A-1',
    area: 80,
    kind: 'Appartement',
    base_price: 1000000,
  })
  const unit2 = await cmd(legal, {
    action: 'unit',
    project_id: pid,
    lot_code: 'A-2',
    area: 60,
    kind: 'Appartement',
    base_price: 800000,
  })
  const deal = await cmd(legal, {
    action: 'deal',
    unit_id: unit1.id,
    notary_id: nid,
    client: 'Acquéreur Test',
    phone: '0600000000',
    email: 'acquereur@example.com',
    agreed_price: 1000000,
  })
  const dealId = deal.id
  let data = await read()
  const clientId = data.deals.find((d) => d.id === dealId)!.client_id
  assert.equal(data.clients.find((c) => c.id === clientId)?.email, 'acquereur@example.com')
  // Le lot naît avec son suivi TF (TF mère seul, pas encore de TF individuel).
  assert.equal(data.titles.find((x) => x.unit_id === unit1.id)?.status, 'MOTHER_ONLY')

  await t.test('TF : éclatement, quote-part exacte, plafond programme, journal', async () => {
    await assert.rejects(
      cmd(biz, {
        action: 'titleTracking',
        unit_id: unit1.id,
        status: 'SPLIT_REQUESTED',
        split_requested_at: past(10),
      }),
    )
    await cmd(legal, {
      action: 'titleTracking',
      unit_id: unit1.id,
      status: 'SPLIT_REQUESTED',
      quote_part_numerator: 6000,
      quote_part_denominator: 10000,
      split_requested_at: past(10),
      requisition_no: 'REQ-2026-1',
      conservation: 'Conservation de Rabat',
    })
    // 60 % + 50 % > 100 % : refusé au rationnel exact.
    await assert.rejects(
      cmd(legal, {
        action: 'titleTracking',
        unit_id: unit2.id,
        status: 'MOTHER_ONLY',
        quote_part_numerator: 5000,
        quote_part_denominator: 10000,
      }),
      /au-delà de 100/,
    )
    await cmd(legal, {
      action: 'titleTracking',
      unit_id: unit2.id,
      status: 'MOTHER_ONLY',
      quote_part_numerator: 4000,
      quote_part_denominator: 10000,
    })
    const registered = await cmd(legal, {
      action: 'titleTracking',
      unit_id: unit1.id,
      status: 'SPLIT_REGISTERED',
      tf_individuel: '12345 / 01',
      quote_part_numerator: 6000,
      quote_part_denominator: 10000,
      split_requested_at: past(10),
      split_registered_at: today(),
      requisition_no: 'REQ-2026-1',
      conservation: 'Conservation de Rabat',
    })
    assert.equal(registered.title_status, 'SPLIT_REGISTERED')
    data = await read()
    // TF individuel synchronisé sur le lot.
    assert.equal(data.units.find((u) => u.id === unit1.id)?.tf_individuel, '12345/01')
    assert.ok(data.titleEvents.some((e) => e.unit_id === unit1.id && e.kind === 'SPLIT_REGISTERED'))
    await cmd(legal, {
      action: 'titleEvent',
      unit_id: unit1.id,
      kind: 'RELEASE_REQUESTED',
      event_at: today(),
      reference: 'ML-1',
      note: 'Mainlevée demandée à la banque',
    })
    await assert.rejects(
      cmd(legal, { action: 'titleTracking', unit_id: unit1.id, status: 'MOTHER_ONLY' }),
      /Failed query/,
    )
    // Commercial : suivi TF visible, événements et documents masqués.
    const bizData = await read(biz)
    assert.ok(bizData.titles.length >= 2)
    assert.equal(bizData.titleEvents.length, 0)
    assert.equal(bizData.generatedDocuments.length, 0)
    assert.equal(bizData.clients.length, 0)
  })

  await t.test('CIN chiffrée et masquée selon les rôles, révélation journalisée', async () => {
    await assert.rejects(cmd(compta, { action: 'setClientCin', id: clientId, cin: 'AB123456' }))
    const set = await cmd(legal, { action: 'setClientCin', id: clientId, cin: 'ab-123456' })
    assert.equal(set.cin_masked, '••••••56')
    data = await read()
    const client = data.clients.find((c) => c.id === clientId)!
    assert.equal(client.cin_masked, '••••••56')
    assert.ok(!JSON.stringify(data).includes('AB123456'))
    assert.ok(!JSON.stringify(data).includes('cin_ciphertext'))
    await assert.rejects(
      cmd(compta, { action: 'revealClientCin', id: clientId, reason: 'Contrôle comptable' }),
    )
    await assert.rejects(
      cmd(biz, { action: 'revealClientCin', id: clientId, reason: 'Contrôle commercial' }),
    )
    const revealed = await cmd(daf, {
      action: 'revealClientCin',
      id: clientId,
      reason: 'Vérification compromis',
    })
    assert.equal(revealed.cin, 'AB123456')
    data = await read()
    const journal = data.privacyJournal.filter((e) => e.record_id === clientId)
    assert.ok(journal.some((e) => e.action === 'CIN_SET'))
    assert.ok(journal.some((e) => e.action === 'CIN_REVEALED'))
    assert.ok(!JSON.stringify(journal).includes('AB123456'))
  })

  await t.test('Consentements, portail acquéreur, SAV, révocation et expiration', async () => {
    await cmd(legal, {
      action: 'recordConsent',
      client_id: clientId,
      purpose: 'SALE_MANAGEMENT',
      status: 'GRANTED',
      note: 'Recueilli à la signature',
    })
    await cmd(compta, {
      action: 'payment',
      deal_id: dealId,
      paid_at: today(),
      amount: 250000,
      method: 'Virement',
      reference: 'VIR-1',
      is_escrow: false,
      vat_rate: 0,
    })
    await assert.rejects(cmd(biz, { action: 'portalAccess', deal_id: dealId }))
    const first = await cmd(daf, { action: 'portalAccess', deal_id: dealId, duration_days: 30 })
    assert.ok(first.token && first.path?.startsWith('/portail/'))
    data = await read()
    assert.ok(!JSON.stringify(data.portalAccess).includes(first.token!))
    assert.ok(!JSON.stringify(data.portalAccess).includes('token_hash'))
    // Consentement portail requis avant toute donnée.
    let view: any = await portalAction({ action: 'view', token: first.token })
    assert.equal(view.consent_required, true)
    assert.match(view.notice_fr, /09-08/)
    assert.match(view.notice_ar, /09-08/)
    await portalAction({ action: 'consent', token: first.token, granted: true })
    view = await portalAction({ action: 'view', token: first.token })
    assert.equal(view.consent_required, false)
    assert.equal(view.price, '1 000 000,00')
    assert.equal(view.paid, '250 000,00')
    assert.equal(view.balance, '750 000,00')
    assert.equal(view.tf_mere, '82/01')
    assert.equal(view.tf_individuel, '12345/01')
    assert.equal(view.quote_part, '3/5 · 60 %')
    const created: any = await portalAction({
      action: 'request',
      token: first.token,
      kind: 'SAV',
      subject: 'Finition cuisine',
      body: 'Merci de vérifier la finition de la cuisine.',
    })
    assert.equal(created.created, true)
    data = await read()
    const req = data.portalRequests.find((r) => r.id === created.id)!
    assert.equal(req.status, 'OPEN')
    await cmd(biz, {
      action: 'portalRequestReply',
      id: req.id,
      status: 'RESOLVED',
      response: 'Intervention programmée cette semaine.',
    })
    view = await portalAction({ action: 'view', token: first.token })
    assert.equal(view.requests[0].status, 'RESOLVED')
    assert.match(view.requests[0].response, /programmée/)
    // Renouvellement : l'ancien lien meurt, le nouveau fonctionne.
    const second = await cmd(legal, { action: 'portalAccess', deal_id: dealId })
    await assert.rejects(portalAction({ action: 'view', token: first.token }), /invalide|révoqué/)
    view = await portalAction({ action: 'view', token: second.token })
    assert.equal(view.consent_required, false)
    // Expiration forcée en base : refus explicite.
    await ownerTx(async (tx) => {
      // Base de test uniquement : le garde interdit ce recul en production.
      await tx.execute(sql`alter table portal_access disable trigger portal_access_guard`)
      await tx
        .update(portalAccess)
        .set({
          created_at: new Date(Date.now() - 2 * 86400000).toISOString(),
          expires_at: new Date(Date.now() - 1000).toISOString(),
        })
        .where(sql`${portalAccess.id} = ${second.id}`)
      await tx.execute(sql`alter table portal_access enable trigger portal_access_guard`)
    })
    await assert.rejects(portalAction({ action: 'view', token: second.token }), /expiré/)
    // Révocation par l'équipe.
    const third = await cmd(daf, { action: 'portalAccess', deal_id: dealId })
    await cmd(daf, { action: 'revokePortalAccess', id: third.id, reason: 'Demande acquéreur' })
    await assert.rejects(portalAction({ action: 'view', token: third.token }), /invalide|révoqué/)
    ;(t as unknown as { token: string }).token = (await cmd(daf, { action: 'portalAccess', deal_id: dealId })).token!
  })
  const token = (t as unknown as { token: string }).token

  await t.test('Documents FR/AR : modèles, génération figée, partage portail', async () => {
    await assert.rejects(
      cmd(legal, {
        action: 'documentTemplate',
        name: 'Modèle invalide',
        kind: 'CUSTOM',
        language: 'FR',
        title: 'Titre {inconnu}',
        body: 'Corps du modèle avec {inconnu}.',
      }),
      /Variables inconnues/,
    )
    const template = await cmd(legal, {
      action: 'documentTemplate',
      name: 'Relevé Atlas',
      kind: 'BALANCE_STATEMENT',
      language: 'FR',
      title: 'Relevé {reference} — {acquereur}',
      body: '{societe}\n\nSolde du lot {lot} : {solde} MAD (prix {prix}, payé {paye}).',
    })
    const fr = await cmd(compta, {
      action: 'generateDocument',
      deal_id: dealId,
      kind: 'BALANCE_STATEMENT',
      language: 'FR',
      template_id: template.id,
      shared_with_buyer: false,
    })
    assert.match(fr.reference!, /^DOC-\d{4}-0001$/)
    assert.match(fr.document_body!, /Solde du lot A-1 : 750 000,00 MAD/)
    assert.match(fr.sha256!, /^[a-f0-9]{64}$/)
    const bilingual = await cmd(daf, {
      action: 'generateDocument',
      deal_id: dealId,
      kind: 'BALANCE_STATEMENT',
      language: 'BILINGUAL',
      shared_with_buyer: true,
    })
    assert.match(bilingual.document_body!, /Relevé de solde/)
    assert.match(bilingual.document_body!, /كشف الرصيد/)
    let view: any = await portalAction({ action: 'view', token })
    assert.equal(view.documents.length, 1)
    assert.equal(view.documents[0].reference, bilingual.reference)
    // Annulation : retire du portail, texte figé conservé au journal.
    await cmd(legal, {
      action: 'cancelGeneratedDocument',
      id: bilingual.id,
      reason: 'Montant à régénérer',
    })
    view = await portalAction({ action: 'view', token })
    assert.equal(view.documents.length, 0)
    data = await read()
    const cancelled = data.generatedDocuments.find((d) => d.id === bilingual.id)!
    assert.equal(cancelled.status, 'CANCELLED')
    assert.equal(cancelled.shared_with_buyer, false)
    await assert.rejects(
      cmd(biz, { action: 'generateDocument', deal_id: dealId, kind: 'CUSTOM', language: 'FR' }),
    )
  })

  await t.test('Export et anonymisation loi 09-08', async () => {
    const exported = await cmd(legal, { action: 'exportClientData', id: clientId })
    const payload = JSON.stringify(exported.export_data)
    assert.match(payload, /••••••56/)
    assert.ok(!payload.includes('AB123456'))
    assert.ok(!payload.includes('cin_ciphertext'))
    // Dossier actif : anonymisation refusée.
    await assert.rejects(
      cmd(admin, {
        action: 'anonymizeClient',
        id: clientId,
        reason: 'Demande acquéreur',
        confirm: true,
      }),
      /Dossier en cours/,
    )
    // Acquéreur sans dossier actif (option) : anonymisation complète.
    const option = await cmd(biz, {
      action: 'option',
      unit_id: unit2.id,
      client: 'Candidate Anonyme',
      email: 'candidate@example.com',
      agreed_price: 800000,
      deposit_amount: 0,
    })
    assert.ok(option.id)
    data = await read()
    const optionClientId = data.options.find((o) => o.id === option.id)!.client_id
    await cmd(legal, { action: 'setClientCin', id: optionClientId, cin: 'CD789012' })
    await assert.rejects(
      cmd(daf, {
        action: 'anonymizeClient',
        id: optionClientId,
        reason: 'Demande acquéreur',
        confirm: true,
      }),
    )
    await cmd(admin, {
      action: 'anonymizeClient',
      id: optionClientId,
      reason: 'Demande acquéreur',
      confirm: true,
    })
    data = await read()
    const anonymized = data.clients.find((c) => c.id === optionClientId)!
    assert.match(anonymized.name, /anonymisé/)
    assert.equal(anonymized.email, null)
    assert.equal(anonymized.cin_masked, null)
    assert.ok(anonymized.anonymized_at)
    assert.ok(
      data.consents
        .filter((c) => c.client_id === optionClientId)
        .every((c) => c.status === 'WITHDRAWN'),
    )
    assert.ok(data.privacyJournal.some((e) => e.action === 'PRIVACY_ANONYMIZED'))
  })

  await t.test('Réglages paramétrables lot 5', async () => {
    await cmd(daf, {
      action: 'businessSettings',
      ...defaultSettings,
      portal_access_days: 45,
      title_alert_days: 15,
      privacy_notice_version: '2.0',
    })
    data = await read()
    assert.equal(data.settings.portal_access_days, 45)
    assert.equal(data.settings.title_alert_days, 15)
    assert.equal(data.settings.privacy_notice_version, '2.0')
    assert.equal(data.integrations?.cinEncryption, true)
  })
})
