import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildFullExport, EXPORT_ENTITIES } from '../lib/import-export'

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('1.12 export complet : livraison/SAV inclus, PV conservé, secrets retirés', () => {
  for (const entity of ['delivery_checklists', 'delivery_checklist_items', 'sav_cases'])
    assert.ok(EXPORT_ENTITIES.includes(entity as never), entity)
  const full = buildFullExport({
    delivery_checklists: [{ id: 'c1', pv_sha256_hash: 'a'.repeat(64), token_hash: 'secret' }],
    users: [{ id: 'u1', totp_ciphertext: 'secret', email: 'a@example.test' }],
  })
  const checklist = full.files.find((f) => f.name === 'delivery_checklists.csv')!.content
  assert.match(checklist, /pv_sha256_hash/)
  assert.doesNotMatch(checklist, /token_hash|secret/)
  assert.doesNotMatch(full.files.find((f) => f.name === 'users.csv')!.content, /totp_ciphertext/)
})

test('1.12 branchements : actions, snapshot, UI dossier et routes présentes', () => {
  const actions = read('lib/server/actions.ts')
  for (const action of [
    'deliverySettings', 'checklistCreate', 'checklistItemAdd', 'checklistItemUpdate',
    'checklistTransition', 'checklistPv', 'savCreate', 'savTransition',
  ]) assert.match(actions, new RegExp(`case '${action}'`))
  assert.match(read('lib/server/read.ts'), /listDelivery\(tx, t\)/)
  assert.match(read('components/Detail.tsx'), /Checklist dossier, livraison & SAV/)
  assert.match(read('app/api/import/route.ts'), /simulateUnitImport/)
  assert.match(read('app/api/export/route.ts'), /exportFull/)
  assert.match(read('components/Dialogs.tsx'), /Simuler sans écrire/)
  assert.match(read('components/Preferences.tsx'), /Export complet anti-lock-in/)
})
