import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import {
  ESCROW_NOTICE,
  escrowReleaseDecision,
  restoredState,
  undoResiliationDecision,
} from '../lib/cancellation'
import { base32Decode, base32Encode, totpCode, verifyTotpCounter } from '../lib/production'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx } from '../scripts/database'
import { demoAccount, scoped, startAccess, type Principal } from '../lib/server/db'
import { execute } from '../lib/server/actions'
import { snapshot } from '../lib/server/read'
import { today } from '../lib/shared'
import { acts, logs } from '../db/schema'
import { eq } from 'drizzle-orm'
import { past } from '../scripts/fixtures'

test('1.8.0 annulation résiliation : fenêtre, paramètre 0, lot réengagé', () => {
  const now = new Date('2026-12-24T12:00:00Z')
  const base = { now, windowDays: 30, unitStatus: 'AVAILABLE', unitReengaged: false }
  assert.equal(undoResiliationDecision({ ...base, validatedAt: null }).allowed, true)
  assert.equal(
    undoResiliationDecision({ ...base, validatedAt: '2026-12-20T12:00:00Z' }).allowed,
    true,
  )
  assert.equal(
    undoResiliationDecision({ ...base, validatedAt: '2026-11-01T12:00:00Z' }).allowed,
    false,
  )
  assert.equal(
    undoResiliationDecision({ ...base, windowDays: 0, validatedAt: '2026-12-24T11:00:00Z' })
      .allowed,
    false,
  )
  assert.equal(
    undoResiliationDecision({
      ...base,
      validatedAt: '2026-12-20T12:00:00Z',
      unitReengaged: true,
    }).allowed,
    false,
  )
  assert.deepEqual(restoredState(['COMPROMIS']), { dealStatus: 'ACTIVE', unitStatus: 'COMPROMIS' })
  assert.deepEqual(restoredState(['COMPROMIS', 'ACTE_VENTE']), {
    dealStatus: 'ACTIVE',
    unitStatus: 'SOLD',
  })
  assert.deepEqual(restoredState([]), { dealStatus: 'DRAFT', unitStatus: 'AVAILABLE' })
})

test('1.8.0 séquestre après résiliation : paramètres et motif', () => {
  const base = { allowedAfterCancel: true, reasonRequiredAfterCancel: true }
  assert.equal(escrowReleaseDecision({ ...base, dealStatus: 'ACTIVE' }).allowed, true)
  assert.equal(
    escrowReleaseDecision({ ...base, dealStatus: 'CANCELLED', reason: 'Crédit notaire' }).allowed,
    true,
  )
  assert.equal(escrowReleaseDecision({ ...base, dealStatus: 'CANCELLED' }).allowed, false)
  assert.equal(
    escrowReleaseDecision({
      dealStatus: 'CANCELLED',
      allowedAfterCancel: false,
      reasonRequiredAfterCancel: false,
      reason: 'x'.repeat(5),
    }).allowed,
    false,
  )
  assert.match(ESCROW_NOTICE, /ne remplace pas un notaire, un expert-comptable ni un conseil juridique/)
})

test('1.8.0 TOTP base32 et compteur anti-rejeu', () => {
  const bytes = randomBytes(20)
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes)
  const secret = base32Encode(bytes)
  const at = 1_700_000_000_000
  const counter = verifyTotpCounter(secret, totpCode(secret, at), at)
  assert.equal(counter, Math.floor(at / 1000 / 30))
  assert.equal(verifyTotpCounter(secret, 'abc', at), null)
})

test('1.8.0 PostgreSQL : TOTP connexion, résiliation annulée, séquestre tracé', async (t) => {
  const pg = await temporaryDatabase()
  t.after(pg.stop)
  process.env.TOTP_ENCRYPTION_KEY = randomBytes(32).toString('base64')
  await ownerTx((tx) => initCompany(tx, 'Atlas 1.8', 'ps.admin@gmail.com'))
  const user = (role: string) => demoAccount('ps.' + role + '@gmail.com')
  const admin = await user('admin')
  const cmd = (w: Principal, input: unknown) => scoped(w, (tx, u) => execute(tx, u, input))
  const read = (w: Principal = admin) => scoped(w, snapshot)
  for (const role of ['DAF', 'JURIDIQUE', 'COMPTABLE'])
    await cmd(admin, {
      action: 'user',
      name: role,
      email: 'ps.' + role.toLowerCase() + '@gmail.com',
      role,
      is_active: true,
    })
  const [daf, legal, compta] = await Promise.all(['daf', 'juridique', 'comptable'].map(user))

  await t.test('TOTP : enrôlement chiffré, confirmation, connexion, rejeu refusé, repli admin', async () => {
    const enrolled = await cmd(daf, { action: 'totpEnroll' })
    assert.ok(enrolled.totp_secret && enrolled.totp_uri?.startsWith('otpauth://totp/'))
    const secret = enrolled.totp_secret!
    // Le secret en clair n'apparaît ni dans le snapshot ni dans l'audit.
    assert.ok(!JSON.stringify(await read()).includes(secret))
    await assert.rejects(cmd(daf, { action: 'totpConfirm', code: '000000' }).catch((e) => {
      if (totpCode(secret) === '000000') return { id: 'skip' }
      throw e
    }))
    await cmd(daf, { action: 'totpConfirm', code: totpCode(secret) })
    assert.equal((await read(daf)).user.totp_enabled, true)
    // Connexion sans code : société non accordée.
    assert.deepEqual(await startAccess(daf.email, { mode: 'local', grants: [] }), [])
    // Désactivation par code (compteur suivant), puis ré-enrôlement.
    await cmd(daf, { action: 'totpDisable', code: totpCode(secret, Date.now() + 30_000), reason: 'Changement de téléphone' })
    assert.equal((await read(daf)).user.totp_enabled, false)
    const again = await cmd(daf, { action: 'totpEnroll' })
    await cmd(daf, { action: 'totpConfirm', code: totpCode(again.totp_secret!) })
    // Connexion avec code : accordée ; rejeu du même code refusé.
    const code = totpCode(again.totp_secret!, Date.now() + 30_000)
    assert.equal((await startAccess(daf.email, { mode: 'local', grants: [] }, code)).length, 1)
    assert.deepEqual(await startAccess(daf.email, { mode: 'local', grants: [] }, code), [])
    const team = (await read()).team
    const dafRow = team.find((u) => u.email === daf.email)!
    await assert.rejects(cmd(legal, { action: 'totpReset', id: dafRow.id, reason: 'Perdu' }))
    await cmd(admin, { action: 'totpReset', id: dafRow.id, reason: 'Téléphone perdu, identité vérifiée' })
    assert.equal((await read(daf)).user.totp_enabled, false)
    assert.equal((await startAccess(daf.email, { mode: 'local', grants: [] })).length, 1)
  })

  const pid = (await cmd(admin, { action: 'project', name: 'Alia', city: 'Rabat', tf_mere: '82/01' })).id
  const nid = (await cmd(admin, { action: 'notary', name: 'Me Test', city: 'Rabat' })).id
  const mkUnit = async (lot: string) =>
    (await cmd(legal, {
      action: 'unit', project_id: pid, lot_code: lot, area: 61, kind: 'Appartement', base_price: 250000,
    })).id
  const stamp = async (id: string) =>
    scoped(legal, (tx) =>
      tx.update(acts).set({
        ref_number: 'R', signed_at: today(), received_at: today(),
        cloudinary_asset_id: randomUUID(), cloudinary_public_id: randomUUID(),
        cloudinary_version: 1, sha256_hash: 'c'.repeat(64),
      }).where(eq(acts.id, id)),
    )

  await t.test('Résiliation validée annulée par la DAF : dossier et lot restaurés, audit', async () => {
    const unit_id = await mkUnit('B-1')
    const deal_id = (await cmd(legal, {
      action: 'deal', unit_id, notary_id: nid, client: 'Test', agreed_price: 240000, sent_at: past(5),
    })).id
    const compromis = (await read()).acts.find((a) => a.deal_id === deal_id)!
    await stamp(compromis.id)
    await cmd(legal, { action: 'validate', id: compromis.id })
    const pay = (await cmd(compta, {
      action: 'payment', deal_id, reference: 'S1', method: 'Virement', amount: 20000,
      vat_rate: 20, is_escrow: true, paid_at: today(),
    })).id
    const resil = (await cmd(legal, {
      action: 'act', act_type: 'RESILIATION', sent_at: today(), deal_id,
      cancellation_reason: 'Désistement', penalty_retained: 5000,
    })).id
    await stamp(resil)
    await cmd(daf, { action: 'validate', id: resil })
    let data = await read()
    assert.equal(data.deals.find((d) => d.id === deal_id)?.status, 'CANCELLED')
    assert.equal(data.units.find((u) => u.id === unit_id)?.status, 'AVAILABLE')

    // Séquestre après résiliation : motif obligatoire, rôle, puis déblocage tracé.
    await assert.rejects(cmd(compta, { action: 'release', id: pay, released_at: today() }))
    await assert.rejects(cmd(legal, { action: 'release', id: pay, released_at: today(), reason: 'Crédit reçu' }))
    await cmd(daf, { action: 'release', id: pay, released_at: today(), reason: 'Crédit notaire après résiliation' })
    data = await read()
    assert.equal(data.payments.find((p) => p.id === pay)?.is_released, true)

    // Annulation : juridique refusé, DAF accepté, état restauré.
    await assert.rejects(cmd(legal, { action: 'cancelResiliation', id: resil, reason: 'Erreur' }))
    const undone = await cmd(daf, { action: 'cancelResiliation', id: resil, reason: 'Résiliation signée par erreur' })
    assert.equal(undone.deal_status, 'ACTIVE')
    assert.equal(undone.unit_status, 'COMPROMIS')
    data = await read()
    const deal = data.deals.find((d) => d.id === deal_id)!
    assert.equal(deal.status, 'ACTIVE')
    assert.equal(deal.cancellation_reason, null)
    assert.equal(data.units.find((u) => u.id === unit_id)?.status, 'COMPROMIS')
    const actions = await scoped(admin, (tx) => tx.select().from(logs))
    for (const expected of ['ESCROW_RELEASED_AFTER_CANCEL', 'RESILIATION_UNDONE', 'TOTP_ENABLED', 'TOTP_RESET'])
      assert.ok(actions.some((l) => l.action === expected), expected)
    // Double annulation refusée.
    await assert.rejects(cmd(daf, { action: 'cancelResiliation', id: resil, reason: 'Encore' }))
  })

  await t.test('Paramètres : fenêtre 0 et séquestre interdit bloquent', async () => {
    const settings = (await read()).settings
    await cmd(daf, {
      action: 'businessSettings', ...settings,
      resiliation_undo_days: 0, escrow_release_after_cancel: false,
    })
    const unit_id = await mkUnit('B-2')
    const deal_id = (await cmd(legal, {
      action: 'deal', unit_id, notary_id: nid, client: 'Test 2', agreed_price: 240000,
    })).id
    const pay = (await cmd(compta, {
      action: 'payment', deal_id, reference: 'S2', method: 'Virement', amount: 10000,
      vat_rate: 20, is_escrow: true, paid_at: today(),
    })).id
    // Abandon d'une résiliation non validée par le juridique.
    const pending = (await cmd(legal, {
      action: 'act', act_type: 'RESILIATION', sent_at: today(), deal_id,
      cancellation_reason: 'À confirmer',
    })).id
    await cmd(legal, { action: 'cancelResiliation', id: pending, reason: 'Acquéreur revenu' })
    assert.equal((await read()).deals.find((d) => d.id === deal_id)?.cancellation_reason, null)
    const resil = (await cmd(legal, {
      action: 'act', act_type: 'RESILIATION', sent_at: today(), deal_id,
      cancellation_reason: 'Désistement définitif',
    })).id
    await stamp(resil)
    await cmd(daf, { action: 'validate', id: resil })
    await assert.rejects(cmd(daf, { action: 'cancelResiliation', id: resil, reason: 'Trop tard' }))
    await assert.rejects(
      cmd(compta, { action: 'release', id: pay, released_at: today(), reason: 'Crédit reçu' }),
    )
    // Lot réengagé : même fenêtre rouverte, annulation refusée.
    await cmd(daf, {
      action: 'businessSettings', ...(await read()).settings,
      resiliation_undo_days: 30, escrow_release_after_cancel: true,
    })
    await cmd(legal, { action: 'deal', unit_id, notary_id: nid, client: 'Nouveau', agreed_price: 230000 })
    await assert.rejects(cmd(daf, { action: 'cancelResiliation', id: resil, reason: 'Retour' }))
  })
})
