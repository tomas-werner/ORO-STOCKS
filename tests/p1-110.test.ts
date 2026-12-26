import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'
import { temporaryDatabase } from '../scripts/local'
import { initCompany, ownerTx } from '../scripts/database'
import { demoAccount, scoped, type Principal } from '../lib/server/db'
import { execute } from '../lib/server/actions'
import { fundCallReminders, generateSchedule, issueFundCall, stockAnomalies } from '../lib/server/vefa'
import {
  fundCallDerivedStatus,
  installmentDerivedStatus,
  parseReminderCadence,
  reminderState,
  stableStringify,
} from '../lib/vefa'
import { today } from '../lib/shared'

const plus = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10)

test('P1 statuts fins dérivés : échéances et appels', () => {
  const day = '2026-12-26'
  const inst = (over: Record<string, unknown>) =>
    installmentDerivedStatus(
      { status: 'PLANNED', due_at: null, amount_cents: 10000, remaining_cents: 10000, ...over },
      day,
    )
  assert.equal(inst({}).status, 'A_VENIR')
  assert.equal(inst({ status: 'CALLED', due_at: '2026-12-26' }).status, 'EXIGIBLE')
  assert.equal(inst({ remaining_cents: 4000 }).status, 'PARTIELLEMENT_REGLEE')
  assert.equal(inst({ remaining_cents: 0 }).status, 'REGLEE')
  assert.equal(inst({ status: 'CANCELLED', remaining_cents: 0 }).status, 'ANNULEE')
  const late = inst({ status: 'CALLED', due_at: '2026-12-20', remaining_cents: 4000 })
  assert.equal(late.status, 'EN_RETARD')
  assert.equal(late.partial, true)
  assert.equal(late.overdue_days, 6)
  // Couverture déduite des paiements + chèques quand remaining absent.
  assert.equal(
    installmentDerivedStatus(
      {
        status: 'CALLED',
        due_at: '2027-01-10',
        amount_cents: 10000,
        paid_cents: 6000,
        cheque_cents: 4000,
      },
      day,
    ).status,
    'REGLEE',
  )
  const call = (over: Record<string, unknown>) =>
    fundCallDerivedStatus(
      { status: 'ISSUED', due_at: '2027-01-10', amount_cents: 10000, remaining_cents: 10000, ...over },
      day,
    )
  assert.equal(call({}).status, 'EXIGIBLE')
  assert.equal(call({ remaining_cents: 1 }).status, 'PARTIELLEMENT_REGLEE')
  assert.equal(call({ due_at: '2026-12-01' }).status, 'EN_RETARD')
  assert.equal(call({ status: 'CANCELLED' }).label, 'Annulée')
})

test('P1 cadence de relances configurable et empreinte stable', () => {
  assert.deepEqual(parseReminderCadence('30,0,7,7,15'), [0, 7, 15, 30])
  assert.throws(() => parseReminderCadence(''), /Cadence/)
  assert.throws(() => parseReminderCadence('0,999'), /Cadence/)
  assert.throws(() => parseReminderCadence([1.5]), /Cadence/)
  const state = reminderState('2026-12-01', '0,7,15,30', '2026-12-09')
  assert.deepEqual(state, { level: 2, due: true, next_at: '2026-12-16', overdue_days: 8 })
  assert.equal(reminderState('2026-12-01', [7], '2026-12-05').due, false)
  assert.equal(reminderState('2026-12-01', [7], '2027-01-01').next_at, null)
  assert.equal(
    stableStringify({ b: 1, a: { d: [2], c: 'x' } }),
    stableStringify({ a: { c: 'x', d: [2] }, b: 1 }),
  )
  assert.notEqual(stableStringify({ a: 1 }), stableStringify({ a: 2 }))
})

test('P1 base : idempotence, row_version, anomalies, audit, relances', async (t) => {
  const pg = await temporaryDatabase()
  t.after(pg.stop)
  Object.assign(process.env, { NODE_ENV: 'development', PS_DEMO: '1', ORO_PERSIST: '1' })
  await ownerTx((tx) => initCompany(tx, 'Atlas', 'ps.admin@gmail.com'))
  const admin = await demoAccount('ps.admin@gmail.com')
  const cmd = async (w: Principal, input: unknown) => scoped(w, (tx, u) => execute(tx, u, input))
  for (const role of ['COMPTABLE', 'JURIDIQUE', 'DAF'])
    await cmd(admin, {
      action: 'user',
      name: role,
      email: 'ps.' + role.toLowerCase() + '@gmail.com',
      role,
      is_active: true,
    })
  const [legal, daf, compta] = await Promise.all(
    ['juridique', 'daf', 'comptable'].map((r) => demoAccount('ps.' + r + '@gmail.com')),
  )
  const pid = (await cmd(admin, { action: 'project', name: 'Alia', city: 'Rabat', tf_mere: '82/01' })).id
  const nid = (
    await cmd(admin, { action: 'notary', name: 'Me Test', city: 'Rabat', email: 'etude@example.com' })
  ).id
  const mkDeal = async (code: string, price: number) => {
    const unit = await cmd(legal, {
      action: 'unit',
      project_id: pid,
      lot_code: code,
      area: 61,
      kind: 'Appartement',
      base_price: price,
    })
    const deal = await cmd(legal, {
      action: 'deal',
      unit_id: unit.id,
      notary_id: nid,
      client: 'Acquéreur ' + code,
      agreed_price: price,
    })
    return { unit_id: unit.id, deal_id: deal.id }
  }
  await cmd(daf, {
    action: 'vefaProfile',
    project_id: null,
    name: 'Profil société',
    prenotation_threshold_pct: 50,
    guarantee_alert_days: 30,
    permit_alert_days: 30,
    fund_call_due_days: 15,
    activate: true,
    lines: [
      { label: 'Signature', milestone_key: 'signature', percent: 10, trigger_type: 'SIGNING' },
      { label: 'Livraison', milestone_key: 'livraison', percent: 90, trigger_type: 'DELIVERY' },
    ],
  })
  const one = await mkDeal('A-1', 1000000)
  const two = await mkDeal('A-2', 500000)
  const count = (w: Principal, table: string) =>
    scoped(w, async (tx) => {
      const rows = await tx.execute(sql.raw(`select count(*)::int as n from ${table}`))
      return (rows.rows[0] as { n: number }).n
    })

  await t.test('génération idempotente : relance même clé = même résultat, 0 doublon', async () => {
    const first = await scoped(compta, (tx, u) => generateSchedule(tx, u, one.deal_id, 'gen-cle-0001'))
    const replay = await scoped(compta, (tx, u) => generateSchedule(tx, u, one.deal_id, 'gen-cle-0001'))
    assert.equal(replay.generation, first.generation)
    assert.equal(replay.idempotent_replay, true)
    assert.equal(await count(admin, 'deal_installments'), 2)
    // Même clé, autre dossier : contenu différent, refus 409.
    await assert.rejects(
      scoped(compta, (tx, u) => generateSchedule(tx, u, two.deal_id, 'gen-cle-0001')),
      /contenu différent/,
    )
    // Sans clé, comportement historique : régénération nouvelle génération.
    const regen = await scoped(daf, (tx, u) => generateSchedule(tx, u, one.deal_id))
    assert.equal(regen.generation, first.generation + 1)
  })

  await t.test('appel idempotent : relance même clé = même référence, 0 doublon', async () => {
    const line = await scoped(admin, async (tx) => {
      const rows = await tx.execute(
        sql`select id from deal_installments where deal_id=${one.deal_id} and status='PLANNED' order by sort_order limit 1`,
      )
      return (rows.rows[0] as { id: string }).id
    })
    const call = await scoped(compta, (tx, u) => issueFundCall(tx, u, line, today(), 'appel-cle-0001'))
    const replay = await scoped(compta, (tx, u) => issueFundCall(tx, u, line, today(), 'appel-cle-0001'))
    assert.equal(replay.reference, call.reference)
    assert.equal(replay.idempotent_replay, true)
    assert.equal(await count(admin, 'fund_calls'), 1)
    const other = await scoped(admin, async (tx) => {
      const rows = await tx.execute(
        sql`select id from deal_installments where deal_id=${one.deal_id} and status='PLANNED' order by sort_order limit 1`,
      )
      return (rows.rows[0] as { id: string }).id
    })
    await assert.rejects(
      scoped(compta, (tx, u) => issueFundCall(tx, u, other, today(), 'appel-cle-0001')),
      /contenu différent/,
    )
    assert.equal(await count(admin, 'fund_calls'), 1)
  })

  await t.test('row_version : incrément base, écriture périmée sans effet', async () => {
    const read = () =>
      scoped(admin, async (tx) => {
        const rows = await tx.execute(sql`select row_version from units where id=${one.unit_id}`)
        return Number((rows.rows[0] as { row_version: string }).row_version)
      })
    const before = await read()
    const touched = await scoped(admin, async (tx) => {
      const rows = await tx.execute(
        sql`update units set base_price=base_price+1 where id=${one.unit_id} and row_version=${before} returning row_version`,
      )
      return rows.rows.length
    })
    assert.equal(touched, 1)
    assert.equal(await read(), before + 1)
    const stale = await scoped(admin, async (tx) => {
      const rows = await tx.execute(
        sql`update units set base_price=base_price+1 where id=${one.unit_id} and row_version=${before} returning row_version`,
      )
      return rows.rows.length
    })
    assert.equal(stale, 0)
  })

  await t.test('relances selon cadence société, désactivables', async () => {
    const due = plus(today(), 15)
    const at = (day: string) => scoped(admin, (tx, u) => fundCallReminders(tx, u.tenant_id, day))
    assert.equal((await at(today())).length, 0)
    const level2 = await at(plus(due, 8))
    assert.equal(level2.length, 1)
    assert.equal(level2[0].reminder.level, 2)
    assert.equal(level2[0].derived.status, 'EN_RETARD')
    await scoped(admin, async (tx, u) => {
      await tx.execute(
        sql`insert into business_settings(tenant_id,reminder_cadence_days) values(${u.tenant_id},'3')
            on conflict(tenant_id) do update set reminder_cadence_days='3'`,
      )
    })
    const custom = await at(plus(due, 8))
    assert.equal(custom[0].reminder.level, 1)
    assert.equal(custom[0].reminder.next_at, null)
    await scoped(admin, async (tx) => {
      await tx.execute(sql`update business_settings set reminder_enabled=false`)
    })
    assert.equal((await at(plus(due, 40))).length, 0)
  })

  await t.test('anomalies : rien en état sain, échéancier incohérent détecté', async () => {
    const healthy = await scoped(admin, (tx) => stockAnomalies(tx))
    assert.deepEqual(
      healthy.filter((a) => a.deal_id === one.deal_id),
      [],
    )
    // Correction de prix directe (maintenance) : l'échéancier ne totalise
    // plus le prix convenu et les appels dépassent le reste non payé.
    await scoped(admin, async (tx) => {
      await tx.execute(sql`update deals set agreed_price=50000 where id=${one.deal_id}`)
    })
    const anomalies = await scoped(admin, (tx) => stockAnomalies(tx))
    const kinds = anomalies.filter((a) => a.deal_id === one.deal_id).map((a) => a.kind)
    assert.ok(kinds.includes('SCHEDULE_MISMATCH'), kinds.join(','))
    assert.ok(kinds.includes('CALLS_EXCEED_UNCOVERED'), kinds.join(','))
  })

  await t.test('audit avant/après sans secret ni bruit technique', async () => {
    const details = await scoped(admin, async (tx) => {
      const rows = await tx.execute(
        sql`select details from audit_logs where entity='deals' and record_id=${one.deal_id}
            and action='UPDATE' order by created_at desc limit 1`,
      )
      return (rows.rows[0] as { details: Record<string, any> }).details
    })
    assert.equal(Number(details.before.agreed_price), 1000000)
    assert.equal(Number(details.after.agreed_price), 50000)
    assert.ok(!('row_version' in details.after))
    assert.ok(Array.isArray(details.fields) && details.fields.includes('agreed_price'))
  })
})
