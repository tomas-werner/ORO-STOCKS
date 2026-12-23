import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HELP,
  IMPORT_TEMPLATE_CSV,
  STARTER_DOCUMENTS,
  STARTER_VEFA_PROFILES,
  STARTER_VIEWS,
  explainImportError,
  onboardingProgress,
  onboardingSteps,
} from '../lib/autonomy'

test('Lot 7 aide FR/AR complète pour chaque espace', () => {
  for (const space of ['home', 'units', 'deals', 'vault', 'finance', 'settings', 'portal'] as const)
    for (const lang of ['fr', 'ar'] as const) {
      const help = HELP[space][lang]
      assert.ok(help.title.length > 2)
      assert.ok(help.purpose.length > 10)
      assert.equal(help.steps.length, 3)
      assert.ok(help.example.length > 10)
    }
})

test('Lot 7 onboarding reprenable, étapes cochées par les données', () => {
  const state = {
    hasCompany: true,
    hasProject: false,
    hasUnits: false,
    hasDeal: false,
    hasTeam: false,
  }
  const empty = onboardingProgress(state)
  assert.equal(empty.done, 1)
  assert.equal(empty.next?.id, 'hasProject')
  const full = onboardingProgress({
    hasCompany: true,
    hasProject: true,
    hasUnits: true,
    hasDeal: true,
    hasTeam: true,
  })
  assert.equal(full.complete, true)
  assert.equal(onboardingSteps(state).length, 5)
})

test('Lot 7 modèle import et erreurs en langage simple', () => {
  assert.equal(
    IMPORT_TEMPLATE_CSV.split('\r\n')[0],
    'lot_code;tf_individuel;kind;area;base_price;availability;tf_mere',
  )
  assert.ok(IMPORT_TEMPLATE_CSV.includes('Disponible'))
  assert.ok(explainImportError('En-têtes du modèle : lot_code').includes('modèle'))
  assert.ok(explainImportError('TF mère absent à la ligne 3').includes('titre foncier mère'))
  assert.ok(explainImportError('Ligne 2 : prix incorrect').includes('dirhams'))
  assert.equal(explainImportError('Autre erreur'), 'Autre erreur')
})

test('Lot 7 modèles de démarrage cohérents', () => {
  assert.equal(STARTER_DOCUMENTS.length, 15)
  for (const profile of STARTER_VEFA_PROFILES) {
    assert.equal(
      profile.lines.reduce((sum, l) => sum + l.percent, 0),
      100,
    )
    assert.ok(profile.notice.includes('Ne remplace pas un notaire, un expert-comptable'))
    assert.ok(profile.notice.includes('responsable de ses paramètres'))
  }
  assert.deepEqual(Object.keys(STARTER_VIEWS).sort(), [
    'ADMIN',
    'COMMERCIAL',
    'COMPTABLE',
    'DAF',
    'JURIDIQUE',
  ])
})
