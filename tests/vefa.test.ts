import { test } from 'node:test'
import assert from 'node:assert/strict'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx } from '../scripts/database'
import { demoAccount, scoped, type Principal } from '../lib/server/db'
import { execute } from '../lib/server/actions'
import { snapshot } from '../lib/server/read'
import { allocatePaid, paidPercent, scheduleAmounts, vefaAlerts } from '../lib/vefa'
import { today } from '../lib/shared'

const past = (days: number) => new Date(Date.parse(today()) - days * 86400000).toISOString().slice(0, 10)
const future = (days: number) => past(-days)

test('Lot 3 calculs purs : centimes, imputation, alertes', () => {
  // La dernière ligne absorbe l'arrondi : somme exacte au centime.
  const amounts = scheduleAmounts(100001, [
    { percent: '33.33' },
    { percent: '33.33' },
    { percent: '33.34' },
  ])
  assert.equal(
    amounts.reduce((a, b) => a + b, 0),
    100001,
  )
  assert.throws(() => scheduleAmounts(1000, [{ percent: '50' }]), /100/)
  const allocated = allocatePaid([{ amount: '100.00' }, { amount: '50.00' }], 12000)
  assert.deepEqual(
    allocated.map((a) => [a.paid_cents, a.remaining_cents]),
    [
      [10000, 0],
      [2000, 3000],
    ],
  )
  assert.equal(paidPercent(50000, 100000), 50)
  const alerts = vefaAlerts({
    day: today(),
    projects: [{ id: 'p1', name: 'Alia' }],
    compliance: [],
    rules: {
      p1: {
        prenotation_threshold_pct: 50,
        guarantee_alert_days: 30,
        permit_alert_days: 30,
        hasProfile: false,
      },
    },
    deals: [],
    installments: [],
    milestones: [],
    prenotations: [],
  })
  assert.deepEqual(alerts.map((a) => a.kind).sort(), ['GUARANTEE_MISSING', 'PERMIT_MISSING'])
})

test('Lot 3 : profils VEFA, échéancier, appels, garde-fous, prénotation', async (t) => {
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
  const pid2 = (await cmd(admin, { action: 'project', name: 'Boreal', city: 'Rabat', tf_mere: '82/02' }))
    .id
  const nid = (
    await cmd(admin, { action: 'notary', name: 'Me Test', city: 'Rabat', email: 'etude@example.com' })
  ).id
  const mkUnit = async (code: string, project_id = pid) =>
    (
      await cmd(legal, {
        action: 'unit',
        project_id,
        lot_code: code,
        area: 61,
        kind: 'Appartement',
        base_price: 1000000,
      })
    ).id
  const u1 = await mkUnit('A-1')
  const u2 = await mkUnit('A-2')
  const u3 = await mkUnit('B-1', pid2)

  const lines = [
    { label: 'Signature', milestone_key: 'signature', percent: 10, trigger_type: 'SIGNING' },
    {
      label: 'Fondations achevées',
      milestone_key: 'fondations',
      percent: 30,
      trigger_type: 'MILESTONE',
    },
    { label: 'Gros œuvre achevé', milestone_key: 'gros_oeuvre', percent: 40, trigger_type: 'MILESTONE' },
    { label: 'Livraison', milestone_key: 'livraison', percent: 20, trigger_type: 'DELIVERY' },
  ]
  const profile = (over: Record<string, unknown> = {}) => ({
    action: 'vefaProfile',
    project_id: null,
    name: 'Profil société',
    prenotation_threshold_pct: 50,
    guarantee_alert_days: 30,
    permit_alert_days: 30,
    fund_call_due_days: 15,
    activate: true,
    lines,
    ...over,
  })

  await t.test('Sans profil : alertes permis/garantie, échéancier refusé proprement', async () => {
    const deal = await cmd(legal, {
      action: 'deal',
      unit_id: u1,
      notary_id: nid,
      client: 'Acquéreur Un',
      agreed_price: 999999.99,
    })
    ;(t as unknown as { deal1: string }).deal1 = deal.id
    await assert.rejects(cmd(daf, { action: 'generateSchedule', deal_id: deal.id }), /profil VEFA/)
    const data = await read()
    const kinds = data.vefaAlerts.map((a) => a.kind)
    assert.ok(kinds.includes('PERMIT_MISSING'))
    assert.ok(kinds.includes('GUARANTEE_MISSING'))
    assert.ok(kinds.includes('PROFILE_MISSING'))
    // Le commercial voit les alertes programme, pas les échéanciers.
    const bizData = await read(biz)
    assert.ok(bizData.vefaAlerts.every((a) => !a.deal_id))
    assert.equal(bizData.installments.length, 0)
  })
  const deal1 = (t as unknown as { deal1: string }).deal1

  await t.test('Profil paramétrable : rôles, total 100 %, seuils modifiables', async () => {
    await assert.rejects(cmd(biz, profile()))
    await assert.rejects(cmd(daf, profile({ lines: lines.map((l) => ({ ...l, percent: 20 })) })), /100/)
    await assert.rejects(cmd(daf, profile({ lines: [...lines, { ...lines[0], percent: 0 }] })))
    const created = await cmd(daf, profile())
    assert.ok(created.id)
    const data = await read()
    const active = data.vefaProfiles.find((p) => p.id === created.id)!
    assert.equal(active.status, 'ACTIVE')
    assert.equal(Number(active.prenotation_threshold_pct), 50)
    assert.equal(data.vefaProfileLines.filter((l) => l.profile_id === created.id).length, 4)
    // Profil programme prioritaire sur le profil société, seuil différent.
    const projectProfile = await cmd(legal, {
      ...profile(),
      project_id: pid2,
      name: 'Profil Boreal',
      prenotation_threshold_pct: 40,
      fund_call_due_days: 10,
    })
    assert.ok(projectProfile.id)
    const after = await read()
    assert.equal(after.vefaProfiles.filter((p) => p.status === 'ACTIVE').length, 2)
  })

  await t.test('Échéancier au centime, régénération avant appel seulement', async () => {
    const gen = await cmd(compta, { action: 'generateSchedule', deal_id: deal1 })
    assert.equal(gen.count, 4)
    let data = await read()
    let schedule = data.installments.filter((i) => i.deal_id === deal1)
    assert.equal(schedule.length, 4)
    const total = schedule.reduce((s, i) => s + Math.round(Number(i.amount) * 100), 0)
    assert.equal(total, 99999999)
    assert.equal(schedule[0].amount, '100000.00')
    // Régénération : nouvelle génération, anciennes lignes annulées en base.
    const regen = await cmd(daf, { action: 'generateSchedule', deal_id: deal1 })
    assert.equal(regen.generation, 2)
    data = await read()
    schedule = data.installments.filter((i) => i.deal_id === deal1)
    assert.equal(schedule.length, 4)
    assert.ok(schedule.every((i) => i.generation === 2))
  })

  await t.test('Appel manuel, couverture par paiements, annulation tracée', async () => {
    const data = await read()
    const first = data.installments.find((i) => i.deal_id === deal1 && i.sort_order === 1)!
    await assert.rejects(cmd(legal, { action: 'issueFundCall', id: first.id }))
    const call = await cmd(compta, { action: 'issueFundCall', id: first.id })
    assert.match(call.reference!, /^AF-\d{4}-0001$/)
    assert.equal(call.amount, '100000.00')
    assert.equal(call.due_at, future(15))
    // Régénération refusée tant que l'appel est émis.
    await assert.rejects(cmd(daf, { action: 'generateSchedule', deal_id: deal1 }), /appel/)
    // Paiement partiel puis total de la première échéance.
    await cmd(compta, {
      action: 'payment',
      deal_id: deal1,
      paid_at: today(),
      amount: 100000,
      method: 'Virement',
      reference: 'VIR-1',
      is_escrow: false,
      vat_rate: 0,
    })
    const after = await read()
    const line = after.installments.find((i) => i.id === first.id)!
    assert.equal(line.remaining_amount, '0.00')
    assert.equal(line.overdue, false)
    // Annulation de l'appel : échéance repasse prévue, journal conservé.
    await cmd(daf, { action: 'cancelFundCall', id: call.id, reason: 'Appel émis en double' })
    const final = await read()
    assert.equal(final.fundCalls.find((c) => c.id === call.id)?.status, 'CANCELLED')
    assert.equal(final.installments.find((i) => i.id === first.id)?.status, 'PLANNED')
    assert.ok(final.audit.some((a) => a.action === 'FUND_CALL_CANCELLED'))
    // Échéance couverte : nouvel appel refusé.
    await assert.rejects(cmd(compta, { action: 'issueFundCall', id: first.id }), /couverte/)
  })

  await t.test('Jalon atteint : appels émis en lot, référence séquentielle', async () => {
    const deal2 = await cmd(legal, {
      action: 'deal',
      unit_id: u2,
      notary_id: nid,
      client: 'Acquéreur Deux',
      agreed_price: 800000,
    })
    await cmd(daf, { action: 'generateSchedule', deal_id: deal2.id })
    const milestone = await cmd(legal, {
      action: 'constructionMilestone',
      project_id: pid,
      label: 'Fondations achevées',
      milestone_key: 'fondations',
      sort_order: 1,
      planned_at: future(30),
    })
    await assert.rejects(
      cmd(legal, {
        action: 'constructionMilestone',
        project_id: pid,
        label: 'Fondations bis',
        milestone_key: 'fondations',
        sort_order: 2,
      }),
    )
    await assert.rejects(cmd(biz, { action: 'reachMilestone', id: milestone.id, reached_at: today() }))
    const reached = await cmd(legal, {
      action: 'reachMilestone',
      id: milestone.id,
      reached_at: today(),
      evidence_note: 'PV de constat fictif',
    })
    // deal1 (reste 300 000) et deal2 (240 000) : deux appels.
    assert.equal(reached.issued, 2)
    const data = await read()
    const calls = data.fundCalls.filter((c) => c.status === 'ISSUED')
    assert.equal(calls.length, 2)
    assert.deepEqual(calls.map((c) => c.amount).sort(), ['240000.00', '300000.00'])
    assert.ok(calls.every((c) => /^AF-\d{4}-000[23]$/.test(c.reference)))
    assert.ok(data.audit.some((a) => a.action === 'MILESTONE_REACHED'))
    // Jalon déjà constaté : second constat refusé.
    await assert.rejects(
      cmd(legal, { action: 'reachMilestone', id: milestone.id, reached_at: today() }),
      /déjà/,
    )
  })

  await t.test('Prénotation dès le seuil paramétré, suivi demandé/inscrite', async () => {
    // deal1 : 100 000 / 999 999,99 ≈ 10 % ; payer jusqu'à 50 %.
    await cmd(compta, {
      action: 'payment',
      deal_id: deal1,
      paid_at: today(),
      amount: 400000,
      method: 'Virement',
      reference: 'VIR-2',
      is_escrow: true,
      vat_rate: 0,
    })
    let data = await read()
    const paid = data.vefaPaid.find((v) => v.deal_id === deal1)!
    assert.ok(paid.paid_pct >= 50)
    assert.ok(data.vefaAlerts.some((a) => a.kind === 'PRENOTATION_DUE' && a.deal_id === deal1))
    await assert.rejects(cmd(compta, { action: 'prenotation', deal_id: deal1, status: 'REQUESTED' }))
    await assert.rejects(
      cmd(legal, { action: 'prenotation', deal_id: deal1, status: 'REQUESTED' }),
      /Date de demande/,
    )
    const requested = await cmd(legal, {
      action: 'prenotation',
      deal_id: deal1,
      status: 'REQUESTED',
      requested_at: today(),
      reference: 'REQ-1',
    })
    assert.equal(requested.due_prenotation, true)
    await cmd(legal, {
      action: 'prenotation',
      deal_id: deal1,
      status: 'REGISTERED',
      requested_at: today(),
      registered_at: today(),
      reference: 'REQ-1',
    })
    data = await read()
    assert.ok(!data.vefaAlerts.some((a) => a.kind === 'PRENOTATION_DUE' && a.deal_id === deal1))
    assert.equal(data.prenotations.find((p) => p.deal_id === deal1)?.status, 'REGISTERED')
  })

  await t.test('Conformité permis/garantie : alertes expiration, jamais de blocage', async () => {
    await cmd(legal, {
      action: 'projectCompliance',
      project_id: pid,
      permit_number: 'PC-1',
      permit_issued_at: past(700),
      permit_expires_at: future(10),
      guarantee_kind: 'Garantie d’achèvement',
      guarantee_issuer: 'Banque Test',
      guarantee_reference: 'GA-1',
      guarantee_amount: 2000000,
      guarantee_issued_at: past(100),
      guarantee_expires_at: past(1),
    })
    const data = await read()
    const kinds = data.vefaAlerts.filter((a) => a.project_id === pid).map((a) => a.kind)
    assert.ok(kinds.includes('PERMIT_EXPIRING'))
    assert.ok(kinds.includes('GUARANTEE_EXPIRED'))
    assert.ok(!kinds.includes('PERMIT_MISSING'))
    // Garantie expirée = alerte, pas blocage : un dossier reste créable.
    const u4 = await mkUnit('A-4')
    const deal = await cmd(legal, {
      action: 'deal',
      unit_id: u4,
      notary_id: nid,
      client: 'Acquéreur Quatre',
      agreed_price: 700000,
    })
    assert.ok(deal.id)
    // Dates incohérentes refusées.
    await assert.rejects(
      cmd(legal, {
        action: 'projectCompliance',
        project_id: pid,
        permit_issued_at: today(),
        permit_expires_at: past(1),
      }),
      /antérieure/,
    )
  })

  await t.test('Profil programme : seuil et délai propres au programme', async () => {
    const deal3 = await cmd(legal, {
      action: 'deal',
      unit_id: u3,
      notary_id: nid,
      client: 'Acquéreur Trois',
      agreed_price: 500000,
    })
    await cmd(daf, { action: 'generateSchedule', deal_id: deal3.id })
    const data = await read()
    const line = data.installments.find((i) => i.deal_id === deal3.id && i.sort_order === 1)!
    const call = await cmd(compta, { action: 'issueFundCall', id: line.id })
    assert.equal(call.due_at, future(10))
    const paidInfo = data.vefaPaid.find((v) => v.deal_id === deal3.id)!
    assert.equal(paidInfo.threshold_pct, 40)
  })

  await t.test('Appel en retard signalé, archivage de profil tracé', async () => {
    const data = await read()
    const issued = data.fundCalls.find((c) => c.status === 'ISSUED')!
    assert.ok(issued)
    // Forcer l'échéance dans le passé via un appel déjà émis impossible par
    // l'API : vérifier le calcul d'alerte sur données synthétiques.
    const alerts = vefaAlerts({
      day: today(),
      projects: [{ id: pid, name: 'Alia' }],
      compliance: [
        {
          project_id: pid,
          permit_number: 'PC-1',
          permit_expires_at: null,
          guarantee_kind: 'Garantie',
          guarantee_reference: 'GA-1',
          guarantee_expires_at: null,
        },
      ],
      rules: {
        [pid]: {
          prenotation_threshold_pct: 50,
          guarantee_alert_days: 30,
          permit_alert_days: 30,
          hasProfile: true,
        },
      },
      deals: [
        {
          id: 'd1',
          project_id: pid,
          lot_code: 'A-1',
          client: 'X',
          status: 'ACTIVE',
          agreed_price: '1000.00',
          paid_cents: 0,
        },
      ],
      installments: [
        {
          deal_id: 'd1',
          milestone_key: 'fondations',
          label: 'Fondations',
          status: 'CALLED',
          due_at: past(3),
          remaining_cents: 30000,
        },
      ],
      milestones: [],
      prenotations: [],
    })
    assert.ok(alerts.some((a) => a.kind === 'CALL_OVERDUE' && a.severity === 'danger'))
    const profile = data.vefaProfiles.find((p) => p.project_id === pid2)!
    await cmd(daf, { action: 'archiveVefaProfile', id: profile.id, reason: 'Programme terminé' })
    const after = await read()
    assert.equal(after.vefaProfiles.find((p) => p.id === profile.id)?.status, 'ARCHIVED')
    assert.ok(after.audit.some((a) => a.action === 'VEFA_PROFILE_ARCHIVED'))
  })
})
