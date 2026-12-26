import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  DEFAULT_DOSSIER_STEPS,
  DEFAULT_HANDOVER_STEPS,
  canTransitionChecklist,
  canTransitionItem,
  canTransitionSav,
  canonicalPvPayload,
  checklistDerivedStatus,
  checklistProgress,
  completionBlockers,
  defaultSteps,
  effectiveSteps,
  effectiveStepsSafe,
  isSha256Hex,
  pvFingerprintMatches,
  savDerivedStatus,
  savDueDate,
  stepKeyFromLabel,
  validateSteps,
} from '../lib/delivery'

// Lot P2-C — tests purs checklist dossier + livraison / SAV léger.
// Aucune base : la migration 014 et lib/server/delivery.ts se valident en
// recette PostgreSQL (embedded-postgres refuse root dans cet
// environnement ; voir rapport du lot).

test('P2-C modèles de départ : clés uniques, copies indépendantes', () => {
  for (const kind of ['DOSSIER', 'LIVRAISON'] as const) {
    const steps = defaultSteps(kind)
    assert.ok(steps.length >= 5)
    assert.equal(new Set(steps.map((s) => s.key)).size, steps.length)
    assert.ok(steps.some((s) => s.required))
    steps[0].label = 'modifié'
    assert.notEqual(defaultSteps(kind)[0].label, 'modifié')
  }
  assert.ok(DEFAULT_HANDOVER_STEPS.some((s) => s.key === 'pv_signe'))
  assert.ok(DEFAULT_DOSSIER_STEPS.some((s) => s.key === 'acte_vente'))
})

test('P2-C validateSteps : modèle société, clés déduites, refus explicites', () => {
  const steps = validateSteps([
    { label: 'Clés remises', required: true },
    { key: 'compteurs', label: 'Compteurs relevés', required: false },
    { label: 'PV signé' },
  ])
  assert.deepEqual(
    steps.map((s) => s.key),
    ['cles_remises', 'compteurs', 'pv_signe'],
  )
  assert.equal(steps[2].required, true)
  assert.equal(stepKeyFromLabel('  Réserves — notées ! '), 'reserves_notees')
  assert.throws(() => validateSteps([]), /1 à 60/)
  assert.throws(() => validateSteps([{ label: 'x' }]), /libellé/)
  assert.throws(
    () =>
      validateSteps([
        { key: 'aa', label: 'Étape A' },
        { key: 'aa', label: 'Étape B' },
      ]),
    /double/,
  )
  assert.throws(() => validateSteps([{ key: 'Clé Invalide', label: 'Étape' }]), /clé invalide/)
})

test('P2-C effectiveSteps : modèle société prioritaire, vide = départ', () => {
  assert.deepEqual(effectiveSteps([], 'DOSSIER'), defaultSteps('DOSSIER'))
  assert.deepEqual(effectiveSteps(null, 'LIVRAISON'), defaultSteps('LIVRAISON'))
  const custom = [{ key: 'visite', label: 'Visite', required: false }]
  assert.deepEqual(effectiveSteps(custom, 'LIVRAISON'), custom)
  assert.throws(() => effectiveSteps([{ label: 'x' }], 'DOSSIER'), /libellé/)
  // Affichage : une donnée héritée invalide ne casse pas l'écran.
  assert.deepEqual(effectiveStepsSafe([{ label: 'x' }], 'DOSSIER'), defaultSteps('DOSSIER'))
})

test('P2-C transitions checklist / point / SAV', () => {
  assert.ok(canTransitionChecklist('OPEN', 'IN_PROGRESS'))
  assert.ok(canTransitionChecklist('IN_PROGRESS', 'COMPLETED'))
  assert.ok(canTransitionChecklist('COMPLETED', 'IN_PROGRESS')) // réouverture tracée
  assert.ok(!canTransitionChecklist('CANCELLED', 'OPEN'))
  assert.ok(!canTransitionChecklist('COMPLETED', 'CANCELLED'))
  assert.ok(canTransitionItem('PENDING', 'BLOCKED'))
  assert.ok(canTransitionItem('BLOCKED', 'DONE'))
  assert.ok(canTransitionItem('DONE', 'PENDING'))
  assert.ok(!canTransitionItem('DONE', 'BLOCKED'))
  assert.ok(canTransitionSav('OPEN', 'RESOLVED'))
  assert.ok(canTransitionSav('RESOLVED', 'CLOSED'))
  assert.ok(canTransitionSav('RESOLVED', 'IN_PROGRESS'))
  assert.ok(!canTransitionSav('CLOSED', 'OPEN'))
  assert.ok(!canTransitionSav('OPEN', 'CLOSED'))
})

const item = (over: Record<string, unknown>) => ({
  item_key: 'etape',
  label: 'Étape',
  is_required: true,
  status: 'PENDING',
  ...over,
})

test('P2-C progression et bloqueurs de terminaison', () => {
  const items = [
    item({ item_key: 'a', label: 'A', status: 'DONE' }),
    item({ item_key: 'b', label: 'B', status: 'NOT_APPLICABLE' }),
    item({ item_key: 'c', label: 'C', is_required: false, status: 'PENDING' }),
    item({ item_key: 'd', label: 'D', status: 'PENDING' }),
  ]
  const progress = checklistProgress(items)
  assert.equal(progress.percent, 33) // 1 fait / 3 applicables
  assert.equal(progress.required_remaining, 1)
  assert.deepEqual(completionBlockers({ kind: 'DOSSIER' }, items), [
    'Étape obligatoire non terminée : D',
  ])
  const blocked = [...items.slice(0, 3), item({ item_key: 'd', label: 'D', status: 'BLOCKED' })]
  assert.deepEqual(completionBlockers({ kind: 'DOSSIER' }, blocked), ['Réserve / blocage ouvert : D'])
  const done = items.map((i) => ({
    ...i,
    status: i.status === 'PENDING' && i.is_required ? 'DONE' : i.status,
  }))
  assert.deepEqual(completionBlockers({ kind: 'DOSSIER' }, done), [])
  assert.deepEqual(completionBlockers({ kind: 'DOSSIER' }, []), ['Checklist sans étape'])
  // Exigence PV = paramètre société, livraison uniquement.
  assert.equal(completionBlockers({ kind: 'LIVRAISON' }, done, { pvRequired: true }).length, 1)
  assert.deepEqual(completionBlockers({ kind: 'DOSSIER' }, done, { pvRequired: true }), [])
  assert.deepEqual(
    completionBlockers({ kind: 'LIVRAISON', pv_sha256_hash: 'a'.repeat(64) }, done, {
      pvRequired: true,
    }),
    [],
  )
})

test('P2-C SAV : échéance société et retard dérivé', () => {
  assert.equal(savDueDate('2026-12-26', 14), '2027-01-09')
  assert.equal(savDueDate('2026-12-26', 0), '2026-12-27') // borné à 1 jour minimum
  assert.deepEqual(savDerivedStatus({ status: 'OPEN', due_at: '2026-12-20' }, '2026-12-26'), {
    open: true,
    overdue: true,
    overdue_days: 6,
  })
  assert.equal(
    savDerivedStatus({ status: 'RESOLVED', due_at: '2026-12-20' }, '2026-12-26').overdue,
    false,
  )
  assert.equal(
    checklistDerivedStatus({ status: 'IN_PROGRESS', due_at: '2026-12-26' }, '2026-12-26').overdue,
    false,
  )
  assert.equal(
    checklistDerivedStatus({ status: 'COMPLETED', due_at: '2026-12-01' }, '2026-12-26').overdue,
    false,
  )
})

test('P2-C PV : contenu canonique déterministe et empreinte SHA-256', () => {
  const base = {
    checklist_id: '11111111-1111-1111-1111-111111111111',
    deal_id: '22222222-2222-2222-2222-222222222222',
    kind: 'LIVRAISON',
    pv_reference: ' PV-2026-001 ',
    pv_signed_at: '2026-12-26T10:00:00.000Z',
    items: [
      { item_key: 'pv_signe', status: 'DONE' },
      { item_key: 'cles_remises', status: 'DONE' },
    ],
  }
  const payload = canonicalPvPayload(base)
  // Ordre des étapes indifférent, référence/date normalisées.
  assert.equal(
    payload,
    canonicalPvPayload({
      ...base,
      pv_reference: 'PV-2026-001',
      pv_signed_at: '2026-12-26',
      items: [...base.items].reverse(),
    }),
  )
  const hash = createHash('sha256').update(payload).digest('hex')
  assert.ok(isSha256Hex(hash))
  assert.ok(pvFingerprintMatches(hash, hash))
  // Tout changement couvert change l'empreinte recalculée.
  const changed = createHash('sha256')
    .update(
      canonicalPvPayload({
        ...base,
        items: [{ item_key: 'pv_signe', status: 'PENDING' }, base.items[1]],
      }),
    )
    .digest('hex')
  assert.ok(!pvFingerprintMatches(hash, changed))
  assert.ok(!pvFingerprintMatches(null, hash))
  assert.ok(!isSha256Hex('PV-2026-001'))
})
