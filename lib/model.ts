import type { Data } from './server/read'
import { label, receipt, asCents, dateFR } from './shared'
import { quotePartText, titleStatusLabel } from './titles'
export type Grid = 'units' | 'deals' | 'vault' | 'finance'
export type Page = Grid | 'home' | 'settings'
export type Unit = Data['units'][number]
export type Deal = Data['deals'][number]
export type Act = Data['acts'][number]
export type Option = Data['options'][number]
export type WaitlistEntry = Data['waitlist'][number]
export type Field = Data['fields'][number]
export type Scalar = string | number | boolean | null
export type Row = {
  id: string
  u: Unit
  p: Data['projects'][number]
  d?: Deal
  a?: Act
  client: string
  notary: string
  state: string
  age: number
  late: boolean
  received: number
  escrow: number
  balance: number
  vat: number
  escrowVat: number
  option?: Option
  waiting: number
  paidPct: number | null
  overdueCalls: number
  prenotation: string
  portfolio: number
  unpaid: number
  recoveryNet: number
  recoveryOverdue: number
  titleStatus: string
  quotePart: string
  portalActive: boolean
  openRequests: number
  cinMasked: string
}
export type Column = {
  id: string
  title: string
  get: (row: Row) => Scalar | undefined
  format?: 'money' | 'date' | 'status' | 'area' | 'pdf' | 'age' | 'hash'
}
export const stat = (u: Unit) => (u.reserved ? 'reserved' : u.status)
export function dataRows(data: Data): Record<Grid, Row[]> {
  const projects = new Map(data.projects.map((p) => [p.id, p])),
    clients = new Map(data.clients.map((c) => [c.id, c.name])),
    notaries = new Map(data.notaries.map((n) => [n.id, n.name]))
  const activeOptions = new Map(
    data.options.filter((o) => o.status === 'ACTIVE').map((o) => [o.unit_id, o]),
  )
  const waitingCounts = new Map<string, number>()
  for (const w of data.waitlist)
    if (w.status === 'WAITING' || w.status === 'OFFERED')
      waitingCounts.set(w.unit_id, (waitingCounts.get(w.unit_id) || 0) + 1)
  const titleByUnit = new Map(data.titles.map((t) => [t.unit_id, t]))
  const clientById = new Map(data.clients.map((c) => [c.id, c]))
  const portalByDeal = new Set(
    data.portalAccess.filter((a) => a.status === 'ACTIVE').map((a) => a.deal_id),
  )
  const openByDeal = new Map<string, number>()
  for (const r of data.portalRequests)
    if (r.status === 'OPEN' || r.status === 'IN_PROGRESS')
      openByDeal.set(r.deal_id, (openByDeal.get(r.deal_id) || 0) + 1)
  const units: Row[] = data.units.map((u) => ({
    id: u.id,
    u,
    p: projects.get(u.project_id)!,
    client: '',
    notary: '',
    state: '',
    age: 0,
    late: false,
    received: 0,
    escrow: 0,
    balance: 0,
    vat: 0,
    escrowVat: 0,
    option: activeOptions.get(u.id),
    waiting: waitingCounts.get(u.id) || 0,
    paidPct: null,
    overdueCalls: 0,
    prenotation: '',
    portfolio: 0,
    unpaid: 0,
    recoveryNet: 0,
    recoveryOverdue: 0,
    titleStatus: titleByUnit.get(u.id)?.status || 'MOTHER_ONLY',
    quotePart:
      titleByUnit.get(u.id)?.quote_part_numerator && titleByUnit.get(u.id)?.quote_part_denominator
        ? quotePartText({
            numerator: titleByUnit.get(u.id)!.quote_part_numerator!,
            denominator: titleByUnit.get(u.id)!.quote_part_denominator!,
          })?.text || ''
        : '',
    portalActive: false,
    openRequests: 0,
    cinMasked: '',
  }))
  const byId = new Map(units.map((r) => [r.id, r]))
  const payments = Map.groupBy(data.payments, (p) => p.deal_id)
  const latest = new Map(
    data.acts
      .filter((a) => !a.superseded_at)
      .reverse()
      .map((a) => [a.deal_id, a]),
  )
  const deals = data.deals.map((d) => {
    const r = byId.get(d.unit_id)!,
      a = latest.get(d.id)
    let received = 0,
      escrow = 0,
      vat = 0,
      escrowVat = 0
    for (const m of payments.get(d.id) || []) {
      if (m.is_released) {
        received += asCents(m.amount)
        vat += asCents(m.vat_amount)
      } else {
        escrow += asCents(m.amount)
        escrowVat += asCents(m.vat_amount)
      }
    }
    const rec = data.recovery.find((v) => v.deal_id === d.id)
    const paidInfo = data.vefaPaid.find((v) => v.deal_id === d.id)
    const pre = data.prenotations.find((v) => v.deal_id === d.id)
    return {
      ...r,
      paidPct: paidInfo ? paidInfo.paid_pct : null,
      overdueCalls: data.installments.filter((i) => i.deal_id === d.id && i.overdue).length,
      prenotation: pre
        ? pre.status
        : paidInfo && paidInfo.paid_pct >= paidInfo.threshold_pct
          ? 'TO_REQUEST'
          : '',
      portfolio: rec ? (rec.portfolio_cents + rec.remitted_cents) / 100 : 0,
      unpaid: rec ? rec.unpaid_cents / 100 : 0,
      recoveryNet: rec ? rec.net_cents / 100 : 0,
      recoveryOverdue: rec ? rec.overdue_cents / 100 : 0,
      portalActive: portalByDeal.has(d.id),
      openRequests: openByDeal.get(d.id) || 0,
      cinMasked: clientById.get(d.client_id)?.cin_masked || '',
      id: d.id,
      d,
      a,
      client: clients.get(d.client_id)!,
      notary: notaries.get(d.notary_id)!,
      ...(a
        ? receipt(a, data.day, data.settings.notary_reminder_days)
        : { state: 'DRAFT', age: 0, late: false }),
      received: received / 100,
      escrow: escrow / 100,
      balance: d.status === 'CANCELLED' ? 0 : (asCents(d.agreed_price) - received - escrow) / 100,
      vat: vat / 100,
      escrowVat: escrowVat / 100,
    }
  })
  const byDeal = new Map(deals.map((d) => [d.id, d]))
  const vault = data.acts
    .filter((a) => a.sha256_hash)
    .map((a) => ({
      ...byDeal.get(a.deal_id)!,
      a,
      id: a.id,
      ...receipt(a, data.day, data.settings.notary_reminder_days),
    }))
  return { units, deals, vault, finance: deals }
}
export function columns(data: Data, g: Grid): Column[] {
  const c: Column[] = [
    { id: 'lot', title: 'Lot', get: (r) => r.u.lot_code },
    { id: 'project', title: 'Projet', get: (r) => r.p.name },
  ]
  if (g === 'units')
    c.push(
      { id: 'kind', title: 'Type', get: (r) => r.u.kind },
      { id: 'tf', title: 'Titre foncier', get: (r) => r.u.tf_individuel },
      { id: 'area', title: 'Surface (m²)', get: (r) => +r.u.area, format: 'area' },
      { id: 'base', title: 'Prix de base', get: (r) => +r.u.base_price, format: 'money' },
      { id: 'stat', title: 'Statut', get: (r) => stat(r.u), format: 'status' },
      { id: 'optionClient', title: 'Option · acquéreur', get: (r) => r.option?.client_name },
      {
        id: 'optionExpiry',
        title: 'Option · expiration',
        get: (r) => r.option?.expires_at,
        format: 'date',
      },
      { id: 'waiting', title: 'Liste d’attente', get: (r) => r.waiting || null },
      { id: 'mortgage', title: 'Hypothèque', get: (r) => r.u.mortgage_status, format: 'status' },
      { id: 'titleStatus', title: 'Suivi TF', get: (r) => titleStatusLabel(r.titleStatus) },
      { id: 'quotePart', title: 'Quote-part', get: (r) => r.quotePart || null },
    )
  else {
    c.push({ id: 'client', title: 'Acquéreur', get: (r) => r.client })
    if (g !== 'finance')
      c.push(
        { id: 'notary', title: 'Notaire', get: (r) => r.notary },
        { id: 'type', title: 'Étape', get: (r) => r.a?.act_type || 'DRAFT', format: 'status' },
      )
    if (g === 'deals')
      c.push(
        {
          id: 'state',
          title: 'Statut notaire',
          get: (r) => (r.d?.status === 'CANCELLED' ? 'CANCELLED' : r.state),
          format: 'status',
        },
        { id: 'sent', title: 'Envoi', get: (r) => r.a?.sent_at, format: 'date' },
        { id: 'reminder', title: 'Relance', get: (r) => r.a?.reminded_at, format: 'date' },
        {
          id: 'age',
          title: 'Attente (j)',
          get: (r) => (r.a && !r.a.received_at ? r.age : null),
          format: 'age',
        },
        { id: 'cin', title: 'CIN (masquée)', get: (r) => r.cinMasked || null },
        {
          id: 'portal',
          title: 'Portail acquéreur',
          get: (r) => (r.portalActive ? 'Actif' : null),
        },
        { id: 'openRequests', title: 'Demandes portail', get: (r) => r.openRequests || null },
      )
    if (g === 'vault')
      c.push(
        { id: 'ref', title: 'Référence', get: (r) => r.a?.ref_number },
        { id: 'date', title: 'Réception', get: (r) => r.a?.received_at, format: 'date' },
        { id: 'hash', title: 'Intégrité', get: (r) => r.a?.sha256_hash, format: 'hash' },
      )
    if (g !== 'finance')
      c.push({ id: 'pdf', title: 'PDF', get: (r) => (r.a?.sha256_hash ? 'Vérifié' : ''), format: 'pdf' })
    if (g === 'finance')
      c.push(
        { id: 'status', title: 'Dossier', get: (r) => r.d?.status, format: 'status' },
        { id: 'price', title: 'Prix convenu', get: (r) => Number(r.d?.agreed_price), format: 'money' },
        { id: 'cash', title: 'Encaissé', get: (r) => r.received, format: 'money' },
        { id: 'escrow', title: 'Séquestre', get: (r) => r.escrow, format: 'money' },
        { id: 'balance', title: 'Solde dû', get: (r) => r.balance, format: 'money' },
        { id: 'vat', title: 'TVA encaissée', get: (r) => r.vat, format: 'money' },
        { id: 'vatLocked', title: 'TVA sur séquestre', get: (r) => r.escrowVat, format: 'money' },
        {
          id: 'paidPct',
          title: '% payé (VEFA)',
          get: (r) => (r.paidPct === null ? null : r.paidPct.toLocaleString('fr-FR') + ' %'),
        },
        { id: 'overdueCalls', title: 'Appels en retard', get: (r) => r.overdueCalls || null },
        {
          id: 'portfolio',
          title: 'Chèques en portefeuille/remis',
          get: (r) => r.portfolio || null,
          format: 'money',
        },
        { id: 'unpaid', title: 'Impayés', get: (r) => r.unpaid || null, format: 'money' },
        {
          id: 'recoveryNet',
          title: 'Reste net à recouvrer',
          get: (r) => r.recoveryNet,
          format: 'money',
        },
        {
          id: 'recoveryOverdue',
          title: 'Dont échu',
          get: (r) => r.recoveryOverdue || null,
          format: 'money',
        },
        {
          id: 'prenotation',
          title: 'Prénotation',
          get: (r) =>
            r.prenotation === 'REQUESTED' ? 'Demandée' : r.prenotation ? label(r.prenotation) : null,
        },
      )
  }
  for (const f of data.fields.filter((f) => !f.is_archived)) {
    const type = f.entity_type
    if (
      g === 'units'
        ? type !== 'units'
        : g === 'finance'
          ? type !== 'deals'
          : g === 'vault'
            ? type !== 'notary_acts'
            : type === 'units'
    )
      continue
    c.push({
      id: f.field_key,
      title: (g === 'deals' && type === 'notary_acts' ? 'Acte · ' : '') + f.label,
      get: (r) => (type === 'units' ? r.u : type === 'deals' ? r.d : r.a)?.custom_data[f.field_key],
      format: f.field_type === 'DATE' ? 'date' : undefined,
    })
  }
  return c
}
export function display(c: Column, r: Row) {
  const v = c.get(r)
  if (v === null || v === undefined) return ''
  if (c.format === 'status') return label(String(v))
  if (c.format === 'date') return dateFR(String(v))
  return typeof v === 'boolean' ? (v ? 'Oui' : 'Non') : v
}
export function totals(rows: Row[]) {
  const sum = (key: 'balance' | 'received' | 'vat' | 'escrow') =>
    rows.reduce((s, r) => s + asCents(r[key]), 0) / 100
  return { balance: sum('balance'), received: sum('received'), vat: sum('vat'), escrow: sum('escrow') }
}
