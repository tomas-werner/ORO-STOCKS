import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { runtimeSettings } from '../scripts/runtime'
import { temporaryDatabase } from '../scripts/local'
import { withOwner } from '../scripts/database'
import { checkDatabase } from '../scripts/checks'
import { mode } from '../lib/server/mode'
const url =
  'postgresql://runtime:exemple@ep-test-pooler.eu-central-1.aws.neon.tech/recette?sslmode=verify-full'
const direct = url.replace('-pooler.', '.')
const cfg = {
  DATABASE_URL: url,
  REALTIME_URL: direct,
  AUTH_SECRET: randomBytes(48).toString('hex'),
  NEXTAUTH_URL: 'https://test.example.org',
  CLOUDINARY_CLOUD_NAME: 'test',
  CLOUDINARY_API_SECRET: 'test',
  CLOUDINARY_API_KEY: 'test',
  CHECK_PDF_ID: 'immo/test/exemple.pdf',
  CHECK_PDF_SHA256: '1'.repeat(64),
  CHECK_PDF_VERSION: '1',
}
test('Production isolée des secrets de préparation et des modes de démonstration', () => {
  assert.equal(runtimeSettings(cfg).PORT, 3000)
  // Loi 09-08 : clé CIN facultative au démarrage, format strict si présente.
  assert.ok(
    runtimeSettings({ ...cfg, CIN_ENCRYPTION_KEY: randomBytes(32).toString('base64') })
      .CIN_ENCRYPTION_KEY,
  )
  assert.throws(() => runtimeSettings({ ...cfg, CIN_ENCRYPTION_KEY: 'trop-court' }))
  for (const change of [
    { DIRECT_URL: direct },
    { PS_DEMO: '1' },
    { ADMIN_EMAIL: 'test@example.org' },
    { AUTH_SECRET: 'A'.repeat(48) },
    { CLOUDINARY_API_SECRET: '' },
    { CHECK_PDF_SHA256: '' },
  ])
    assert.throws(() => runtimeSettings({ ...cfg, ...change }))
})
test('Refus du serveur HTTP et des connexions PostgreSQL incohérentes', () => {
  for (const bad of [
    'http://stock.example.org',
    'https://stock.example.org/path',
    'https://host@stock.example.org',
  ]) {
    assert.throws(() => runtimeSettings({ ...cfg, NEXTAUTH_URL: bad }))
    Object.assign(process.env, { NODE_ENV: 'production', ...cfg, NEXTAUTH_URL: bad })
    assert.equal(mode(), 'off')
  }
  for (const v of [
    direct,
    url.replace('verify-full', 'disable'),
    url.replace('recette', 'oro_stocks_demo'),
    url + '&sslmode=disable',
  ])
    assert.throws(() => runtimeSettings({ ...cfg, DATABASE_URL: v }))
  for (const v of [
    url,
    direct.replace('ep-test', 'ep-other'),
    direct.replace('runtime', 'owner'),
    direct.replace('recette', 'different'),
  ])
    assert.throws(() => runtimeSettings({ ...cfg, REALTIME_URL: v }))
})
test('Refus si le rôle applicatif peut consulter la préparation ou effacer des lots', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  const url = process.env.DATABASE_URL!
  await withOwner((c) =>
    c.query('CREATE SCHEMA oro_preparation; GRANT USAGE ON SCHEMA oro_preparation TO ps_runtime'),
  )
  await assert.rejects(checkDatabase(url), /Rôle/)
  await withOwner((c) =>
    c.query(
      'REVOKE USAGE ON SCHEMA oro_preparation FROM ps_runtime; GRANT DELETE ON units TO ps_runtime',
    ),
  )
  await assert.rejects(checkDatabase(url), /Rôle/)
})

test('Refus du démarrage si les protections du métier sont désactivées ou élargies', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  const check = () => checkDatabase(process.env.DATABASE_URL!)
  const change = (query: string) => withOwner((c) => c.query(query))
  await check()
  await change('alter table notary_acts disable trigger trg_notary_act_validated')
  await assert.rejects(check(), /Déclencheur/)
  await change(
    'alter table notary_acts enable trigger trg_notary_act_validated; create policy test on units for select using (true)',
  )
  await assert.rejects(check(), /Politiques/)
  await change('drop policy test on units;alter policy isolation on units using(true)')
  await assert.rejects(check(), /Cloisonnement/)
  await change(
    "alter policy isolation on units using (tenant_id=ps_tenant());drop index uq_one_active_deal_per_unit;create unique index uq_one_active_deal_per_unit on deals (tenant_id,unit_id) where status='ACTIVE'",
  )
  await assert.rejects(check(), /Index/)
})
