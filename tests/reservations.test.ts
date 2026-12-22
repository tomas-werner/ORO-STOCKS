import { test } from 'node:test'
import assert from 'node:assert/strict'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx } from '../scripts/database'
import { demoAccount, scoped, type Principal } from '../lib/server/db'
import { execute } from '../lib/server/actions'
import { snapshot } from '../lib/server/read'
import { sweepReservations } from '../lib/server/reservations'
import { defaultSettings, today } from '../lib/shared'

const past = (days: number) => new Date(Date.parse(today()) - days * 86400000).toISOString().slice(0, 10)

test('Lot 2 : options, liste d’attente, relances notaire préparées', async (t) => {
  const pg = await temporaryDatabase()
  t.after(pg.stop)
  Object.assign(process.env, { NODE_ENV: 'development', PS_DEMO: '1', ORO_PERSIST: '1' })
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
  const mkUnit = async (code: string) =>
    (
      await cmd(legal, {
        action: 'unit',
        project_id: pid,
        lot_code: code,
        area: 61,
        kind: 'Appartement',
        base_price: 250000,
      })
    ).id
  const u1 = await mkUnit('A-1')
  const u2 = await mkUnit('A-2')
  const u3 = await mkUnit('A-3')

  await t.test('Règles paramétrables : défauts, rôle, variables du modèle', async () => {
    assert.equal((await read()).settings.option_days, defaultSettings.option_days)
    await assert.rejects(cmd(biz, { action: 'businessSettings', ...defaultSettings, option_days: 5 }))
    await assert.rejects(
      cmd(daf, { action: 'businessSettings', ...defaultSettings, option_days: 40, option_max_days: 30 }),
    )
    await assert.rejects(
      cmd(daf, {
        action: 'businessSettings',
        ...defaultSettings,
        notary_reminder_template: 'Bonjour {inconnu}, relance.',
      }),
    )
    await cmd(daf, {
      action: 'businessSettings',
      ...defaultSettings,
      option_days: 5,
      option_max_days: 10,
      waitlist_offer_days: 2,
      notary_reminder_days: 30,
    })
    const settings = (await read()).settings
    assert.equal(settings.option_days, 5)
    assert.equal(settings.option_max_days, 10)
  })

  let optionId = ''
  await t.test('Option bloquante, liste d’attente ordonnée, doublons refusés', async () => {
    await assert.rejects(cmd(biz, { action: 'waitlist', unit_id: u1, client: 'Trop Tôt' }), /disponible/)
    await assert.rejects(
      cmd(compta, { action: 'option', unit_id: u1, client: 'X', agreed_price: 240000 }),
    )
    await assert.rejects(
      cmd(biz, { action: 'option', unit_id: u1, client: 'X', agreed_price: 240000, duration_days: 11 }),
      /maximum/,
    )
    optionId = (
      await cmd(biz, {
        action: 'option',
        unit_id: u1,
        client: 'Premier',
        phone: '0600000001',
        agreed_price: 240000,
        deposit_amount: 20000,
      })
    ).id
    const data = await read(biz)
    assert.equal(data.units.find((u) => u.id === u1)?.reserved, true)
    assert.equal(data.options.find((o) => o.id === optionId)?.client_name, 'Premier')
    await assert.rejects(
      cmd(biz, { action: 'option', unit_id: u1, client: 'Second', agreed_price: 245000 }),
    )
    await assert.rejects(
      cmd(biz, {
        action: 'deal',
        unit_id: u1,
        notary_id: nid,
        client: 'Second',
        agreed_price: 245000,
      }),
      /option/,
    )
    await cmd(biz, {
      action: 'waitlist',
      unit_id: u1,
      client: 'Attente Un',
      phone: '0600000002',
      agreed_price: 242000,
    })
    await cmd(biz, { action: 'waitlist', unit_id: u1, client: 'Attente Deux', phone: '0600000003' })
    await assert.rejects(
      cmd(biz, { action: 'waitlist', unit_id: u1, client: 'Attente Un', phone: '0600000099' }),
      /déjà/,
    )
    const queue = (await read()).waitlist.filter((w) => w.unit_id === u1)
    assert.deepEqual(
      queue.map((w) => w.client_name),
      ['Attente Un', 'Attente Deux'],
    )
    // Le comptable ne voit ni options ni relances préparées.
    const finance = await read(compta)
    assert.equal(finance.options.length, 0)
    assert.equal(finance.notifications.length, 0)
  })

  await t.test('Prolongation bornée et tracée, annulation puis proposition', async () => {
    await assert.rejects(
      cmd(biz, { action: 'extendOption', id: optionId, duration_days: 6, reason: 'Délai banque' }),
      /maximum/,
    )
    await cmd(biz, { action: 'extendOption', id: optionId, duration_days: 3, reason: 'Délai banque' })
    assert.ok((await read()).audit.some((a) => a.action === 'OPTION_EXTENDED'))
    const cancelled = await cmd(biz, {
      action: 'cancelOption',
      id: optionId,
      reason: 'Désistement acquéreur',
    })
    assert.ok(cancelled.offered)
    const queue = (await read()).waitlist.filter((w) => w.unit_id === u1)
    assert.equal(queue[0].status, 'OFFERED')
    assert.ok(queue[0].offer_expires_at)
    assert.equal(queue[1].status, 'WAITING')
    // Un nouvel arrivant ne court-circuite pas la proposition en cours.
    await assert.rejects(
      cmd(biz, { action: 'option', unit_id: u1, client: 'Pressé', agreed_price: 250000 }),
    )
  })

  await t.test('Acceptation de la proposition puis conversion en dossier', async () => {
    const offered = (await read()).waitlist.find((w) => w.unit_id === u1 && w.status === 'OFFERED')!
    const accepted = await cmd(biz, { action: 'waitlistDecision', id: offered.id, decision: 'ACCEPT' })
    assert.ok(accepted.option_id)
    const option = (await read()).options.find((o) => o.id === accepted.option_id)
    assert.equal(option?.client_name, 'Attente Un')
    assert.equal(option?.agreed_price, '242000.00')
    const deal = await cmd(biz, {
      action: 'convertOption',
      id: accepted.option_id,
      notary_id: nid,
    })
    const data = await read()
    assert.equal(data.options.find((o) => o.id === accepted.option_id)?.status, 'CONVERTED')
    assert.equal(data.deals.find((d) => d.id === deal.id)?.agreed_price, '242000.00')
    assert.equal(data.units.find((u) => u.id === u1)?.reserved, true)
  })

  await t.test('Expiration automatique de l’option puis de la proposition', async () => {
    const opt = (
      await cmd(biz, {
        action: 'option',
        unit_id: u2,
        client: 'Éphémère',
        agreed_price: 240000,
        duration_days: 1,
      })
    ).id
    await cmd(biz, { action: 'waitlist', unit_id: u2, client: 'Suivant' })
    const inTwoDays = new Date(Date.now() + 2 * 86400000)
    const swept = await scoped(admin, (tx, u) => sweepReservations(tx, u.tenant_id, inTwoDays))
    assert.equal(swept.expiredOptions, 1)
    assert.equal(swept.offered, 1)
    let data = await read()
    assert.equal(data.options.find((o) => o.id === opt)?.status, 'EXPIRED')
    assert.equal(data.waitlist.find((w) => w.unit_id === u2)?.status, 'OFFERED')
    const inTenDays = new Date(Date.now() + 10 * 86400000)
    const swept2 = await scoped(admin, (tx, u) => sweepReservations(tx, u.tenant_id, inTenDays))
    assert.equal(swept2.expiredOffers, 1)
    data = await read()
    assert.equal(data.waitlist.find((w) => w.unit_id === u2)?.status, 'EXPIRED')
    assert.equal(data.units.find((u) => u.id === u2)?.reserved, false)
  })

  await t.test('Refus de proposition : le candidat suivant est proposé', async () => {
    const opt = (
      await cmd(biz, { action: 'option', unit_id: u3, client: 'Titulaire', agreed_price: 240000 })
    ).id
    await cmd(biz, { action: 'waitlist', unit_id: u3, client: 'Refusant' })
    await cmd(biz, { action: 'waitlist', unit_id: u3, client: 'Patient' })
    await cmd(biz, { action: 'cancelOption', id: opt, reason: 'Désistement' })
    const offered = (await read()).waitlist.find((w) => w.unit_id === u3 && w.status === 'OFFERED')!
    assert.equal(offered.client_name, 'Refusant')
    await cmd(biz, {
      action: 'waitlistDecision',
      id: offered.id,
      decision: 'DECLINE',
      reason: 'Budget revu',
    })
    const queue = (await read()).waitlist.filter((w) => w.unit_id === u3)
    assert.equal(queue.find((w) => w.client_name === 'Refusant')?.status, 'DECLINED')
    assert.equal(queue.find((w) => w.client_name === 'Patient')?.status, 'OFFERED')
  })

  await t.test('Relances notaire préparées : dues, dédoublonnées, jamais envoyées', async () => {
    const u4 = await mkUnit('A-4')
    const deal = await cmd(legal, {
      action: 'deal',
      unit_id: u4,
      notary_id: nid,
      client: 'Acquéreur Relance',
      agreed_price: 240000,
      sent_at: past(40),
    })
    assert.ok(deal.id)
    await assert.rejects(cmd(biz, { action: 'prepareNotaryReminders' }))
    const first = await cmd(legal, { action: 'prepareNotaryReminders' })
    assert.equal(first.due, 1)
    assert.equal(first.prepared, 1)
    const second = await cmd(legal, { action: 'prepareNotaryReminders' })
    assert.equal(second.prepared, 0)
    assert.equal(second.already, 1)
    const notes = (await read(legal)).notifications
    assert.equal(notes.length, 1)
    assert.equal(notes[0].status, 'PREPARED')
    assert.equal(notes[0].sent_at, null)
    assert.equal(notes[0].provider, null)
    assert.equal(notes[0].recipient_email, 'etude@example.com')
    assert.match(notes[0].subject, /A-4/)
    assert.match(notes[0].body, /Me Test/)
    assert.match(notes[0].body, /40 jours/)
    await cmd(legal, {
      action: 'discardNotification',
      id: notes[0].id,
      reason: 'Relance faite par téléphone',
    })
    const third = await cmd(legal, { action: 'prepareNotaryReminders' })
    assert.equal(third.prepared, 1)
    assert.equal((await read(legal)).notifications.length, 2)
  })
})
