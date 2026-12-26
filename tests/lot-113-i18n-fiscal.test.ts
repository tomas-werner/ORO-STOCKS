import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { formatMoneyLocale, isLocale, labelLocale, localeDir, shellText, tShell } from '../lib/i18n'
import { overlapsFiscal, validateFiscalYear } from '../lib/fiscal'
import { passkeysEnabled, validCredentialId, validateChallenge } from '../lib/passkeys'

test('parité FR/EN/AR du shell', () => {
  const keys = Object.keys(shellText.fr).sort()
  assert.deepEqual(Object.keys(shellText.en).sort(), keys)
  assert.deepEqual(Object.keys(shellText.ar).sort(), keys)
  assert.equal(tShell('en', 'units'), 'Inventory')
  assert.equal(localeDir('ar'), 'rtl')
  assert.equal(isLocale('en'), true)
  assert.equal(isLocale('de'), false)
  assert.equal(labelLocale('SOLD', 'en', 'x'), 'Sold')
  assert.ok(formatMoneyLocale(1000, 'fr').includes('1'))
})
test('portail EN et sélecteur locale branchés', () => {
  assert.ok(readFileSync('components/Portal.tsx', 'utf8').includes('Buyer portal'))
  assert.ok(readFileSync('components/Workspace.tsx', 'utf8').includes('oro-locale'))
  assert.ok(readFileSync('app/globals.css', 'utf8').includes('prefers-reduced-motion'))
  assert.ok(readFileSync('app/globals.css', 'utf8').includes('skipLink'))
})
test('exercice souple validation et chevauchement', () => {
  assert.equal(validateFiscalYear({ label: '2026', starts_at: '2026-01-01', ends_at: '2026-12-31' }), null)
  assert.ok(validateFiscalYear({ label: 'x', starts_at: '2026-12-31', ends_at: '2026-01-01' }))
  assert.equal(overlapsFiscal({ starts_at: '2026-01-01', ends_at: '2026-12-31' }, { starts_at: '2026-06-01', ends_at: '2027-05-31' }), true)
})
test('passkeys fermées par défaut, défi usage unique', () => {
  assert.equal(passkeysEnabled({}), false)
  assert.equal(passkeysEnabled({ ORO_PASSKEYS_ENABLED: '1' }), true)
  assert.ok(validateChallenge({ expires_at: '2999-01-01', used_at: '2026-01-01' }))
  assert.equal(validCredentialId('abcDEF123_-xyzABCDEF'), true)
  assert.equal(validCredentialId('court'), false)
})
test('migration 015 et actions branchées', () => {
  const mig = readFileSync('db/migrations/015_fiscal_passkeys.sql', 'utf8')
  assert.ok(mig.includes('fiscal_years') && mig.includes('passkey_credentials') && mig.includes('ps_tenant()'))
  assert.ok(readFileSync('lib/server/actions.ts', 'utf8').includes('fiscalYearClose'))
  assert.ok(readFileSync('lib/server/files.ts', 'utf8').includes('fiscal_year_id'))
})
