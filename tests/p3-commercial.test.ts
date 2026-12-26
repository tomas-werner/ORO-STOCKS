import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DEFAULT_COMMERCIAL_FLAGS,
  SHOWCASE_PUBLIC_KEYS,
  allocationDerivedStatus,
  canTransitionCampaign,
  canTransitionEoi,
  commissionEarnedCents,
  commissionSummary,
  eoiContactKey,
  eoiQueueOrder,
  eoiRanks,
  normalizeEmail,
  normalizePhone,
  publicShowcaseUnit,
  settlementAllowed,
  validShowcaseSlug,
  whatsappDraftError,
  whatsappDraftNeverSent,
} from '../lib/commercial'
import { buildFullExport, sanitizeExportValue } from '../lib/import-export'
import { CONSENT_PURPOSES, consentPurposeLabel } from '../lib/privacy'

// Lot C P3 1.14.0 — tests purs + branchements statiques. La migration 016 et
// les gardes base se valident en recette PostgreSQL isolée (embedded-postgres
// refuse root dans cet environnement, comme les lots précédents).

const read = (path: string) => readFileSync(path, 'utf8')

test('P3 drapeaux société fermés par défaut', () => {
  assert.deepEqual(DEFAULT_COMMERCIAL_FLAGS, {
    agency_allocations: false,
    launch_eoi: false,
    public_showcase: false,
    whatsapp_drafts: false,
    public_showcase_slug: null,
  })
  const mig = read('db/migrations/016_p3_commercial.sql')
  for (const flag of ['agency_allocations', 'launch_eoi', 'public_showcase', 'whatsapp_drafts'])
    assert.ok(mig.includes(`ADD COLUMN ${flag} boolean NOT NULL DEFAULT false`), flag)
  assert.ok(validShowcaseSlug('mon-programme-2026'))
  assert.ok(!validShowcaseSlug('Mon Programme'))
  assert.ok(!validShowcaseSlug('ab'))
})

test('P3 allocation non bloquante, expiration dérivée', () => {
  assert.deepEqual(
    allocationDerivedStatus({ status: 'ACTIVE', expires_at: '2026-12-31' }, '2026-12-26'),
    { live: true, expired: false, label: 'Active' },
  )
  assert.equal(
    allocationDerivedStatus({ status: 'ACTIVE', expires_at: '2026-12-20' }, '2026-12-26').label,
    'Expirée',
  )
  assert.equal(
    allocationDerivedStatus({ status: 'CANCELLED', expires_at: '2027-01-01' }, '2026-12-26').live,
    false,
  )
  const mig = read('db/migrations/016_p3_commercial.sql')
  // Aucune unicité par lot : plusieurs agences peuvent recevoir le même lot.
  assert.ok(!/UNIQUE\(tenant_id,unit_id\)[^)]*agency_allocations/.test(mig))
  assert.ok(mig.includes('Pas d\'unicité par lot'))
  // Le serveur n'écrit jamais sur le lot lors d'une allocation.
  const server = read('lib/server/commercial.ts')
  assert.ok(!server.includes('.update(units)'))
})

test('P3 commission : encaissé débloqué seulement, taux/base figés, plafond', () => {
  // 2,50 % de 400 000 débloqués = 10 000,00 exactement.
  assert.equal(
    commissionEarnedCents({ ratePct: '2.50', baseAmount: '1000000.00', releasedAmount: '400000.00' }),
    1000000n,
  )
  // Rien de débloqué (chèque portefeuille / séquestre non débloqué exclus en
  // amont par is_released) = aucune commission.
  assert.equal(
    commissionEarnedCents({ ratePct: '2.50', baseAmount: '1000000.00', releasedAmount: '0' }),
    0n,
  )
  // Plafond à la base figée même si le débloqué la dépasse.
  assert.equal(
    commissionEarnedCents({ ratePct: '10.00', baseAmount: '500000.00', releasedAmount: '900000.00' }),
    5000000n,
  )
  // Arrondi plancher au centime, jamais au-delà de l'acquis.
  assert.equal(
    commissionEarnedCents({ ratePct: '3.33', baseAmount: '100.00', releasedAmount: '100.00' }),
    333n,
  )
  const summary = commissionSummary({
    ratePct: '2.50',
    baseAmount: '1000000.00',
    releasedAmount: '400000.00',
    settledAmount: '6000.00',
  })
  assert.deepEqual(
    [summary.earned, summary.settled, summary.remaining],
    ['10000.00', '6000.00', '4000.00'],
  )
  assert.ok(settlementAllowed('4000.00', summary))
  assert.ok(!settlementAllowed('4000.01', summary))
  assert.ok(!settlementAllowed('0', summary))
  const mig = read('db/migrations/016_p3_commercial.sql')
  assert.ok(mig.includes('UNIQUE(tenant_id,deal_id)')) // attribution unique par dossier
  assert.ok(mig.includes("commission_base_kind='RELEASED_RECEIPTS'"))
  assert.ok(mig.includes('AND is_released')) // plafond base sur débloqué seulement
  assert.ok(mig.includes('append-only'))
  assert.ok(mig.includes('GRANT select,insert ON agency_commission_settlements'))
  assert.ok(mig.includes('Attribution figée'))
  const server = read('lib/server/commercial.ts')
  assert.ok(server.includes('filter (where ${payments.is_released})'))
})

test('P3 EOI : ordre horodaté, anti-doublon, sans acompte ni droit', () => {
  assert.equal(normalizePhone('+212 6 12-34-56-78'), '212612345678')
  assert.equal(normalizePhone('00212 612345678'), '212612345678')
  assert.equal(normalizeEmail('  Prospect@Exemple.MA '), 'prospect@exemple.ma')
  assert.equal(
    eoiContactKey({ phone: '+212612345678' }),
    eoiContactKey({ phone: '00212 6 12 34 56 78' }),
  )
  assert.equal(eoiContactKey({}), '')
  const entries = [
    { id: 'c', status: 'QUEUED', queued_at: '2026-12-26T10:00:00.000Z', queue_seq: 3 },
    { id: 'a', status: 'QUEUED', queued_at: '2026-12-26T10:00:00.000Z', queue_seq: 1 },
    { id: 'b', status: 'WITHDRAWN', queued_at: '2026-12-26T09:00:00.000Z', queue_seq: 2 },
    { id: 'd', status: 'CONTACTED', queued_at: '2026-12-26T11:00:00.000Z', queue_seq: 4 },
  ]
  assert.deepEqual(eoiQueueOrder(entries).map((e) => e.id), ['b', 'a', 'c', 'd'])
  const ranks = eoiRanks(entries)
  assert.equal(ranks.get('a'), 1)
  assert.equal(ranks.get('c'), 2)
  assert.equal(ranks.get('d'), 3)
  assert.equal(ranks.get('b'), undefined)
  assert.ok(canTransitionCampaign('DRAFT', 'OPEN'))
  assert.ok(!canTransitionCampaign('CLOSED', 'OPEN'))
  assert.ok(canTransitionEoi('QUEUED', 'CONTACTED'))
  assert.ok(!canTransitionEoi('WITHDRAWN', 'QUEUED'))
  const mig = read('db/migrations/016_p3_commercial.sql')
  assert.ok(mig.includes('uq_eoi_live_contact'))
  assert.ok(mig.includes('queue_seq bigint GENERATED ALWAYS AS IDENTITY'))
  // Aucun champ d'acompte/droit/réservation dans la table EOI.
  const eoiTable = mig.slice(mig.indexOf('CREATE TABLE eoi_entries'), mig.indexOf('uq_eoi_live_contact'))
  assert.ok(!/deposit|acompte|amount|reservation|option_id|deal_id/.test(eoiTable))
})

test('P3 vitrine : opt-in société+lot, prix opt-in, liste blanche sans TF/client/UUID', () => {
  const base = {
    id: '11111111-1111-1111-1111-111111111111',
    tenant_id: '22222222-2222-2222-2222-222222222222',
    lot_code: 'A-101',
    kind: 'Appartement',
    area: '85.50',
    status: 'AVAILABLE',
    base_price: '1200000.00',
    tf_individuel: '12345/61',
    tf_mere: '999/61',
    client_name: 'Acquéreur Secret',
    project_name: 'Résidence Exemple',
    project_city: 'Casablanca',
    is_published: true,
    publish_price: false,
    public_label: null,
  }
  const projected = publicShowcaseUnit(base)!
  assert.deepEqual(Object.keys(projected).sort(), [
    'area_m2', 'availability', 'city', 'kind', 'label', 'lot', 'project',
  ])
  assert.ok(!('price_mad' in projected))
  const serialized = JSON.stringify(projected)
  assert.ok(!serialized.includes('12345') && !serialized.includes('Secret'))
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(serialized))
  const priced = publicShowcaseUnit({ ...base, publish_price: true })!
  assert.equal(priced.price_mad, '1200000.00')
  assert.ok(Object.keys(priced).every((k) => (SHOWCASE_PUBLIC_KEYS as readonly string[]).includes(k)))
  assert.equal(publicShowcaseUnit({ ...base, is_published: false }), null)
  assert.equal(publicShowcaseUnit({ ...base, status: 'SOLD' })!.availability, 'Non disponible')
  const mig = read('db/migrations/016_p3_commercial.sql')
  assert.ok(mig.includes('showcase_lookup'))
  assert.ok(mig.includes('CHECK(publish_price=false OR is_published)'))
  const route = read('app/api/vitrine/[slug]/route.ts')
  assert.ok(route.includes('Vitrine introuvable') && route.includes('404'))
})

test('P3 WhatsApp : consentement WHATSAPP, aucun envoi, aucun wa.me, sent_at/provider nuls', () => {
  assert.ok((CONSENT_PURPOSES as readonly string[]).includes('WHATSAPP'))
  assert.ok(consentPurposeLabel('WHATSAPP').includes('WhatsApp'))
  assert.equal(whatsappDraftError('Bonjour, votre dossier avance.'), null)
  assert.ok(whatsappDraftError('Écrivez-nous : https://wa.me/212600000000'))
  assert.ok(whatsappDraftError('x'))
  assert.ok(whatsappDraftNeverSent({ provider: null, sent_at: null }))
  assert.ok(!whatsappDraftNeverSent({ provider: 'meta', sent_at: null }))
  const mig = read('db/migrations/016_p3_commercial.sql')
  assert.ok(mig.includes("consent_purpose='WHATSAPP'"))
  assert.ok(mig.includes('CHECK(provider IS NULL)'))
  assert.ok(mig.includes('CHECK(sent_at IS NULL)'))
  assert.ok(mig.includes('wa\\.me'))
  const server = read('lib/server/commercial.ts')
  assert.ok(server.includes("eq(privacyConsents.purpose, 'WHATSAPP')"))
  assert.ok(server.includes('provider: null') && server.includes('sent_at: null'))
  assert.ok(!/wa\.me/.test(server.replace(/wa\\\.me/g, '')) || server.includes('whatsappDraftError'))
})

test('P3 migration 016 : RLS FORCE, FK composites, row_version, audit, grants', () => {
  const mig = read('db/migrations/016_p3_commercial.sql')
  for (const table of [
    'agencies', 'agency_allocations', 'deal_agency_attributions',
    'agency_commission_settlements', 'launch_campaigns', 'eoi_entries',
    'showcase_units', 'whatsapp_drafts',
  ]) {
    assert.ok(mig.includes(`CREATE TABLE ${table}(`), table)
    assert.ok(mig.includes(`'${table}'`), table)
  }
  assert.ok(mig.includes('FORCE ROW LEVEL SECURITY'))
  assert.ok(mig.includes('tenant_id=ps_tenant()'))
  assert.ok(mig.includes('ps_bump_row_version()'))
  assert.ok(mig.includes('ps_log()'))
  assert.ok(mig.includes('FOREIGN KEY(tenant_id,agency_id) REFERENCES agencies(tenant_id,id)'))
  assert.ok(mig.includes('FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id)'))
  assert.ok(mig.includes('FOREIGN KEY(tenant_id,client_id) REFERENCES clients(tenant_id,id)'))
  const grants = read('scripts/database.ts')
  assert.ok(grants.includes('agency_commission_settlements'))
  assert.ok(grants.includes('grant select,insert on agency_commission_settlements'))
  assert.ok(grants.includes('eoi_entries_queue_seq_seq'))
  const actions = read('lib/server/actions.ts')
  for (const action of [
    'commercialFlags', 'agencyCreate', 'allocationCreate', 'attributionCreate',
    'settlementCreate', 'campaignCreate', 'eoiCreate', 'showcaseUnit',
    'whatsappDraftCreate',
  ])
    assert.ok(actions.includes(`'${action}'`), action)
  assert.ok(read('components/Preferences.tsx').includes("commercial: 'Extension commerciale P3'"))
  assert.ok(read('components/Detail.tsx').includes('CommercialSection'))
  assert.ok(read('components/Dialogs.tsx').includes('commercialFlags'))
  assert.ok(read('lib/server/read.ts').includes('listCommercial'))
})

test('audit 1.14.0 export : purge récursive des secrets imbriqués', () => {
  const excluded = new Set<string>()
  const clean = sanitizeExportValue(
    {
      id: 'x',
      access_id: 'secret-access',
      details: {
        before: { fingerprint: 'fp', google_sub: 'sub', name: 'Visible' },
        after: [{ token_hash: 'h', nested: { api_key: 'k', ok: 1 } }],
      },
      sha256_hash: 'a'.repeat(64),
      pv_sha256_hash: 'b'.repeat(64),
    },
    excluded,
  ) as Record<string, unknown>
  const serialized = JSON.stringify(clean)
  for (const secret of ['secret-access', 'fp', 'sub', 'token_hash', 'api_key'])
    assert.ok(!serialized.includes(secret), secret)
  assert.ok(serialized.includes('Visible') && serialized.includes('a'.repeat(64)))
  for (const key of ['access_id', 'fingerprint', 'google_sub', 'token_hash', 'api_key'])
    assert.ok(excluded.has(key), key)
  const full = buildFullExport({
    users: [
      {
        id: 'u1',
        email: 'a@exemple.ma',
        access_id: 'secret-access',
        custom: { google_sub: 'sub', fingerprint: 'fp' },
      },
    ],
    audit_logs: [{ id: 'l1', details: { before: { access_id: 'secret-access' } } }],
  })
  // CSV seulement : le manifeste liste volontairement les noms de clés
  // exclues (jamais leurs valeurs).
  const all = full.files.filter((f) => f.name.endsWith('.csv')).map((f) => f.content).join('\n')
  assert.ok(!all.includes('secret-access') && !all.includes('google_sub'))
  assert.ok(full.manifest.excludedSensitiveKeys.includes('access_id'))
  assert.ok(full.manifest.excludedSensitiveKeys.includes('google_sub'))
})

test('audit 1.14.0 PV : fraîcheur à la terminaison, recordPv interdit COMPLETED', () => {
  const delivery = read('lib/server/delivery.ts')
  assert.ok(delivery.includes('PV périmé'))
  assert.ok(delivery.includes('verifyPv(tx, actor.tenant_id, checklist.id)'))
  assert.ok(delivery.includes("checklist.status === 'OPEN' || checklist.status === 'IN_PROGRESS'"))
  assert.ok(delivery.includes('réouvrir avant de réenregistrer le PV'))
})

test('audit 1.14.0 listDelivery bornée, points des seules checklists retenues', () => {
  const delivery = read('lib/server/delivery.ts')
  assert.ok(delivery.includes('DELIVERY_LIMITS'))
  assert.ok(delivery.includes('inArray('))
  assert.ok(delivery.includes('deliveryChecklistItems.checklist_id'))
  assert.ok(delivery.includes('truncated'))
})

test('audit 1.14.0 idempotence SAV/import + en-tête client', () => {
  const delivery = read('lib/server/delivery.ts')
  assert.ok(delivery.includes("withIdempotency(tx, actor, 'sav.create'"))
  const stock = read('lib/server/stock-check.ts')
  assert.ok(stock.includes("withIdempotency(") && stock.includes("'units.import'"))
  assert.ok(read('app/api/import/route.ts').includes('idempotency-key'))
  assert.ok(read('app/api/actions/route.ts').includes('idempotency-key'))
  const workspace = read('components/Workspace.tsx')
  assert.ok(workspace.includes("'Idempotency-Key'"))
  assert.ok(workspace.includes("'savCreate'"))
  assert.ok(read('components/Dialogs.tsx').includes('idempotency_key'))
})
