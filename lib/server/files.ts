import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import Papa from 'papaparse'
import yauzl from 'yauzl'
import { z } from 'zod'
import { units, logs, deals, payments, projects, clients, tenants, fiscalYears } from '../../db/schema'
import { and, eq } from 'drizzle-orm'
import { ACCOUNTING_NOTICE, accountingHeader, accountingJournals, accountingLine, validPeriod, JOURNAL_KINDS } from '../accounting'
import { getSettings } from './reservations'
import { allow, check, Fault, norm, can, label } from '../shared'
import { chequeStatusLabel } from '../cheques'
import { documentKindLabel, documentLanguageLabel } from '../bilingual'
import { dataRows, columns, display } from '../model'
import { snapshot } from './read'
import type { Tx, Actor } from './db'
import { unitInput } from './actions'
import { mode } from './mode'
import { noStore } from './http'
async function sizeCheck(b: Buffer) {
  return new Promise<void>((ok, fail) => {
    const reject = () => fail(new Fault('Archive Excel trop volumineuse ou invalide'))
    yauzl.fromBuffer(b, { lazyEntries: true }, (err, zip) => {
      if (err || !zip) return reject()
      let total = 0,
        count = 0
      zip.on('error', reject)
      zip.on('end', ok)
      zip.on('entry', (e) => {
        total += e.uncompressedSize
        if (total > 30e6 || ++count > 400 || e.isEncrypted()) {
          zip.close()
          reject()
          return
        }
        zip.readEntry()
      })
      zip.readEntry()
    })
  })
}
// ExcelJS lit le namespace principal par défaut. Certains outils OOXML l’écrivent avec le préfixe x.
async function workbookBytes(b: Buffer) {
  const archive = await JSZip.loadAsync(b)
  const ns = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  const root = await archive.file('xl/workbook.xml')?.async('string')
  if (!root?.includes('<x:workbook ') || !root.includes(ns)) return new Uint8Array(b).buffer
  for (const name of Object.keys(archive.files)) {
    if (!/^xl\/(workbook|styles|sharedStrings|worksheets\/sheet\d+)\.xml$/.test(name)) continue
    const xml = await archive.file(name)!.async('string')
    if (xml.includes(ns))
      archive.file(name, xml.replace(ns, ns.replace(':x', '')).replace(/<(\/?)x:/g, '<$1'))
  }
  return archive.generateAsync({ type: 'arraybuffer' })
}
export async function parseImportMatrix(file: File, strict = mode() === 'device') {
  check(
    file instanceof File && file.size > 0 && file.size <= 5000000,
    'Sélectionnez un fichier CSV ou XLSX de 5 Mo au maximum',
  )
  let rows: string[][] = []
  const numericIds: { index: number; col: number }[] = []
  if (file.name.toLowerCase().endsWith('.csv')) {
    const result = Papa.parse<string[]>(await file.text(), {
      skipEmptyLines: 'greedy',
      delimitersToGuess: [';', ',', '\t'],
      preview: 2002,
    })
    check(!result.errors.length, 'Format CSV invalide. Vérifiez le séparateur et les lignes.')
    rows = result.data
  } else {
    check(file.name.toLowerCase().endsWith('.xlsx'), 'Format attendu .csv ou .xlsx')
    const b = Buffer.from(await file.arrayBuffer())
    await sizeCheck(b)
    const book = new ExcelJS.Workbook()
    await workbookBytes(b)
      .then((data) => book.xlsx.load(data))
      .catch(() => {
        throw new Fault('Classeur Excel illisible')
      })
    const sheet = book.worksheets[0]
    check(sheet && sheet.rowCount <= 2001, 'Première feuille vide ou supérieure à 2 000 lots')
    check(
      sheet.state !== 'hidden' && sheet.state !== 'veryHidden',
      'La première feuille doit être visible.',
    )
    sheet.eachRow((row) => {
      check(!row.hidden, 'Ligne masquée dans Excel. Retirez les filtres et les lignes exclues.')

      const line: string[] = []
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        check(
          col <= 50 && !sheet.getColumn(col).hidden,
          'Au maximum 50 colonnes visibles. Retirez les colonnes masquées.',
        )
        check(
          !cell.formula &&
            [ExcelJS.ValueType.Null, ExcelJS.ValueType.String, ExcelJS.ValueType.Number].includes(
              cell.type,
            ),
          'Ligne ' +
            row.number +
            ' : saisissez des valeurs simples, sans date, fusion, lien ni formule.',
        )
        if (strict && cell.type === ExcelJS.ValueType.Number)
          numericIds.push({ index: row.number, col: col - 1 })
        line.push(cell.text.trim())
      })
      if (line.some((s) => s)) rows.push(line)
    })
  }
  check(rows.length >= 2 && rows.length <= 2001, 'Entre 1 et 2 000 lots par import')
  return { rows, numericIds, strict }
}
export async function parseUnits(file: File, project: string, strict = mode() === 'device') {
  const { rows, numericIds } = await parseImportMatrix(file, strict)
  const alias: Record<string, string> = {
    lot: 'lot_code',
    type: 'kind',
    'titre foncier': 'tf_individuel',
    'tf individuel': 'tf_individuel',
    'tf mere': 'tf_mere',
    'titre foncier mere': 'tf_mere',
    surface: 'area',
    'surface (m²)': 'area',
    'prix de base': 'base_price',
    disponibilite: 'availability',
    statut: 'availability',
    status: 'availability',
  }
  const keys = rows.shift()!.map((h) => alias[norm(h)] || norm(h))
  check(
    new Set(keys).size === keys.length &&
      ['lot_code', 'kind', 'area', 'base_price'].every((k) => keys.includes(k)) &&
      keys.every((k) =>
        ['lot_code', 'tf_individuel', 'kind', 'area', 'base_price', 'availability', 'tf_mere'].includes(
          k,
        ),
      ),
    'En-têtes du modèle : lot_code, tf_individuel, kind, area, base_price, availability, tf_mere',
  )
  if (strict) {
    for (const { index, col } of numericIds)
      check(
        !['lot_code', 'tf_individuel', 'tf_mere'].includes(keys[col]),
        'Ligne ' +
          index +
          ' : enregistrez le lot et les titres au format texte pour préserver les zéros.',
        422,
      )

    check(
      ['tf_mere', 'tf_individuel', 'availability'].every((k) => keys.includes(k)),
      'Le fichier du site partagé doit préciser le TF mère, le TF individuel et la disponibilité.',
      422,
    )
  }
  return rows.map((row, i) => {
    check(row.length <= keys.length, 'Cellule sans en-tête à la ligne ' + (i + 2))
    const values = Object.fromEntries(keys.map((k, j) => [k, row[j]?.trim()]))
    if (keys.includes('tf_mere'))
      check(
        values.tf_mere && values.tf_mere.length <= 140,
        'TF mère absent ou invalide à la ligne ' + (i + 2),
        422,
      )
    if (keys.includes('availability'))
      check(
        ['disponible', 'available'].includes(norm(values.availability || '')),
        'Ligne ' + (i + 2) + ' : disponibilité non confirmée. Aucun lot ajouté.',
      )
    for (const k of ['area', 'base_price']) {
      const n = values[k] || ''
      check(
        /^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?$/.test(n),
        'Ligne ' +
          (i + 2) +
          ' : ' +
          (k === 'area' ? 'surface' : 'prix') +
          ' incorrect. Deux décimales au maximum.',
      )
      values[k] = n.replace(/\s/g, '')
    }
    const u = unitInput.safeParse({ ...values, project_id: project })
    check(
      u.success,
      'Ligne ' +
        (i + 2) +
        ' incorrecte, champ ' +
        (u.error?.issues[0]?.path[0]?.toString() || 'inconnu'),
    )
    return { ...u.data, sourceTitle: values.tf_mere }
  })
}
export async function importUnits(tx: Tx, user: Actor, rows: Awaited<ReturnType<typeof parseUnits>>) {
  allow(user.role, 'JURIDIQUE')
  await tx
    .insert(units)
    .values(rows.map(({ sourceTitle, ...r }) => ({ ...r, tenant_id: user.tenant_id })))
  return { count: rows.length }
}
export function csv(rows: (number | string)[][]) {
  return (
    '\uFEFF' +
    Papa.unparse(
      rows.map((r) =>
        r.map((v) => (typeof v === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(v) ? "'" + v : v)),
      ),
      { delimiter: ';', newline: '\r\n' },
    )
  )
}
export async function exportGrid(tx: Tx, user: Actor, input: unknown) {
  const x = z
    .object({
      grid: z.enum(['units', 'deals', 'vault', 'finance']),
      format: z.enum(['csv', 'xlsx']),
      hidden: z.array(z.string()).max(500),
      ids: z.array(z.uuid()).max(20000),
    })
    .parse(input)
  allow(user.role, 'DAF', x.grid === 'finance' ? 'COMPTABLE' : 'JURIDIQUE')
  const data = await snapshot(tx, user, [])
  const cols = columns(data, x.grid).filter((c) => !x.hidden.includes(c.id))
  check(cols.length, 'Aucune colonne visible')
  const pool = new Map(dataRows(data)[x.grid].map((r) => [r.id, r]))
  const selected = Array.from(new Set(x.ids)).map((id) => {
    const r = pool.get(id)
    check(r, 'Ligne inaccessible', 403)
    return r
  })
  const list = [cols.map((c) => c.title), ...selected.map((r) => cols.map((c) => display(c, r)))]
  const headers = {
    ...noStore,
    'Content-Disposition': 'attachment; filename="ORO-STOCKS-' + x.grid + '.' + x.format + '"',
  }
  await tx.insert(logs).values({
    tenant_id: user.tenant_id,
    actor_id: user.id,
    entity: x.grid,
    action: 'EXPORT',
    details: { format: x.format, rows: selected.length },
  })
  if (x.format === 'csv')
    return new Response(csv(list), {
      headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' },
    })
  const book = new ExcelJS.Workbook()
  function add(name: string, rows: (number | string)[][]) {
    const sh = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })
    sh.addRows(rows)
    sh.columns.forEach((c, i) => {
      c.width = Math.min(48, Math.max(14, ...rows.slice(0, 200).map((r) => String(r[i]).length + 4)))
    })
    sh.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length, column: rows[0].length } }
    sh.getRow(1).height = 23
    sh.getRow(1).eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF104C32' } }
      c.alignment = { vertical: 'middle' }
    })
    return sh
  }
  const sh = add('ORO STOCKS', list)
  cols.forEach((c, i) => {
    if (c.format === 'money' || c.format === 'area') sh.getColumn(i + 1).numFmt = '#,##0.00'
  })
  if (x.grid === 'finance' && can(user.role, 'COMPTABLE', 'DAF')) {
    const map = new Map(selected.map((r) => [r.id, r]))
    add('Paiements', [
      [
        'Projet',
        'Lot',
        'Acquéreur',
        'Référence',
        'Date',
        'Mode',
        'TTC',
        'Taux TVA (%)',
        'TVA',
        'Séquestre initial',
        'Débloqué le',
      ],
      ...data.payments
        .filter((m) => map.has(m.deal_id))
        .map((m) => {
          const r = map.get(m.deal_id)!
          return [
            r.p.name,
            r.u.lot_code,
            r.client,
            m.reference,
            m.paid_at,
            m.method,
            +m.amount,
            +m.vat_rate,
            +m.vat_amount,
            m.is_escrow ? 'Oui' : 'Non',
            m.released_at || '',
          ]
        }),
    ])
  }
  if (x.grid === 'finance' && can(user.role, 'COMPTABLE', 'DAF')) {
    const map = new Map(selected.map((r) => [r.id, r]))
    add('Chèques & effets', [
      [
        'Projet',
        'Lot',
        'Acquéreur',
        'Type',
        'Numéro',
        'Banque tirée',
        'Tireur',
        'Montant',
        'Taux TVA (%)',
        'Reçu le',
        'Échéance',
        'Statut',
        'Remise',
        'Remis le',
        'Encaissé le',
        'Impayé le',
        'Motif impayé/annulation',
      ],
      ...data.cheques
        .filter((c) => map.has(c.deal_id))
        .map((c) => {
          const r = map.get(c.deal_id)!
          return [
            r.p.name,
            r.u.lot_code,
            r.client,
            label(c.instrument_kind),
            c.cheque_number,
            c.bank,
            c.drawer_name || '',
            +c.amount,
            +c.vat_rate,
            c.received_at,
            c.due_at,
            chequeStatusLabel(c.status),
            data.remittances.find((b) => b.id === c.remittance_id)?.reference || '',
            c.remitted_at || '',
            c.cleared_at || '',
            c.unpaid_at || '',
            c.unpaid_reason || c.cancel_reason || '',
          ]
        }),
    ])
    add('Remises en banque', [
      ['Référence', 'Banque', 'Déposée le', 'Nombre', 'Total', 'Statut', 'Note', 'Motif annulation'],
      ...data.remittances.map((b) => [
        b.reference,
        b.bank,
        b.deposited_at,
        b.cheque_count,
        +b.total_amount,
        chequeStatusLabel(b.status),
        b.note || '',
        b.cancel_reason || '',
      ]),
    ])
    add('Reste à recouvrer', [
      [
        'Projet',
        'Lot',
        'Acquéreur',
        'Prix convenu',
        'Payé',
        'Reste',
        'Portefeuille',
        'Remis',
        'Impayés',
        'Couvert',
        'Reste net',
        'Dont échu',
      ],
      ...data.recovery
        .filter((rec) => map.has(rec.deal_id))
        .map((rec) => {
          const r = map.get(rec.deal_id)!
          const dh = (cents: number) => cents / 100
          return [
            r.p.name,
            r.u.lot_code,
            r.client,
            dh(rec.price_cents),
            dh(rec.paid_cents),
            dh(rec.remaining_cents),
            dh(rec.portfolio_cents),
            dh(rec.remitted_cents),
            dh(rec.unpaid_cents),
            dh(rec.covered_cents),
            dh(rec.net_cents),
            dh(rec.overdue_cents),
          ]
        }),
    ])
    add('Documents générés', [
      ['Projet', 'Lot', 'Acquéreur', 'Référence', 'Type', 'Langue', 'Titre', 'Statut', 'Partagé portail', 'SHA-256', 'Émis le'],
      ...data.generatedDocuments
        .filter((d) => map.has(d.deal_id))
        .map((d) => {
          const r = map.get(d.deal_id)!
          return [
            r.p.name,
            r.u.lot_code,
            r.client,
            d.reference,
            documentKindLabel(d.kind),
            documentLanguageLabel(d.language),
            d.title,
            label(d.status),
            d.shared_with_buyer ? 'Oui' : 'Non',
            d.sha256_hash,
            d.created_at.slice(0, 10),
          ]
        }),
    ])
    add('Demandes portail', [
      ['Projet', 'Lot', 'Acquéreur', 'Type', 'Objet', 'Statut', 'Créée le', 'Réponse'],
      ...data.portalRequests
        .filter((q) => map.has(q.deal_id))
        .map((q) => {
          const r = map.get(q.deal_id)!
          return [
            r.p.name,
            r.u.lot_code,
            r.client,
            label(q.kind),
            q.subject,
            label(q.status),
            q.created_at.slice(0, 10),
            q.response || '',
          ]
        }),
    ])
  }
  return new Response(new Uint8Array(await book.xlsx.writeBuffer()), {
    headers: {
      ...headers,
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  })
}

// Lot 8 — exports comptables par période (ventes, encaissements, TVA,
// séquestres), CSV ou XLSX multi-feuilles. Préparation pour
// l'expert-comptable, jamais un substitut (voir ACCOUNTING_NOTICE).
export async function exportAccounting(tx: Tx, user: Actor, input: unknown) {
  const x = z.object({
    kind: z.literal('accounting'),
    from: z.string(), to: z.string(),
    format: z.enum(['csv', 'xlsx']),
    journals: z.array(z.enum(JOURNAL_KINDS)).min(1).max(4),
    fiscal_year_id: z.uuid().nullish().transform((v) => v || null),
  }).parse(input)
  allow(user.role, 'DAF', 'COMPTABLE')
  let from = x.from, to = x.to, fiscalLabel = ''
  if (x.fiscal_year_id) {
    const [year] = await tx.select().from(fiscalYears)
      .where(and(eq(fiscalYears.tenant_id, user.tenant_id), eq(fiscalYears.id, x.fiscal_year_id)))
    check(year, 'Exercice introuvable', 404)
    from = year.starts_at; to = year.ends_at
    fiscalLabel = ' — exercice ' + year.label + (year.close_reference ? ' (' + year.close_reference + ')' : '')
  }
  const periodError = validPeriod(from, to)
  check(!periodError, periodError || 'Période invalide')
  const t = user.tenant_id
  const [company] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, t))
  const settings = await getSettings(tx, t)
  const dealRows = await tx.select({
    id: deals.id, created_at: deals.created_at, agreed_price: deals.agreed_price, status: deals.status,
    project: projects.name, lot: units.lot_code, client: clients.name,
  }).from(deals)
    .innerJoin(units, and(eq(units.id, deals.unit_id), eq(units.tenant_id, t)))
    .innerJoin(projects, and(eq(projects.id, units.project_id), eq(projects.tenant_id, t)))
    .innerJoin(clients, and(eq(clients.id, deals.client_id), eq(clients.tenant_id, t)))
    .where(eq(deals.tenant_id, t)).limit(20000)
  const paymentRows = await tx.select({
    id: payments.id, deal_id: payments.deal_id, paid_at: payments.paid_at, amount: payments.amount,
    vat_amount: payments.vat_amount, vat_rate: payments.vat_rate, method: payments.method,
    reference: payments.reference, is_escrow: payments.is_escrow, is_released: payments.is_released,
    released_at: payments.released_at, project: projects.name, lot: units.lot_code, client: clients.name,
  }).from(payments)
    .innerJoin(deals, and(eq(deals.id, payments.deal_id), eq(deals.tenant_id, t)))
    .innerJoin(units, and(eq(units.id, deals.unit_id), eq(units.tenant_id, t)))
    .innerJoin(projects, and(eq(projects.id, units.project_id), eq(projects.tenant_id, t)))
    .innerJoin(clients, and(eq(clients.id, deals.client_id), eq(clients.tenant_id, t)))
    .where(eq(payments.tenant_id, t)).limit(50000)
  const { rows, totals } = accountingJournals({
    from, to, kinds: [...new Set(x.journals)],
    deals: dealRows.map((d) => ({ ...d, created_at: String(d.created_at) })),
    payments: paymentRows,
  })
  const title = settings.accounting_export_label + ' — ' + (company?.name || '') + ' — ' + from + ' au ' + to + fiscalLabel
  await tx.insert(logs).values({
    tenant_id: t, actor_id: user.id, entity: 'accounting', action: 'EXPORT_ACCOUNTING',
    details: { from, to, fiscal_year_id: x.fiscal_year_id, format: x.format, journals: x.journals, rows: rows.length },
  })
  const headers = { ...noStore, 'Content-Disposition': 'attachment; filename="ORO-STOCKS-comptabilite-' + from + '_' + to + '.' + x.format + '"' }
  if (x.format === 'csv')
    return new Response(csv([[title], [ACCOUNTING_NOTICE], accountingHeader, ...rows.map(accountingLine)]),
      { headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' } })
  const book = new ExcelJS.Workbook()
  const notice = book.addWorksheet('Notice')
  notice.addRows([[title], [ACCOUNTING_NOTICE], [], ['Journal', 'Lignes', 'TTC (DH)', 'TVA (DH)', 'Séquestre (DH)'],
    ...Object.entries(totals).map(([k, v]) => [k, v.count, v.ttc_cents / 100, v.vat_cents / 100, v.escrow_cents / 100])])
  notice.getColumn(1).width = 60
  for (const kind of [...new Set(x.journals)]) {
    const lines = rows.filter((r) => r.journal === kind)
    const sh = book.addWorksheet(kind, { views: [{ state: 'frozen', ySplit: 1 }] })
    sh.addRows([accountingHeader, ...lines.map(accountingLine)])
    sh.columns.forEach((c, i) => { c.width = Math.min(42, Math.max(13, accountingHeader[i].length + 6)) })
    sh.getRow(1).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF104C32' } } })
    for (const col of [8, 9, 10, 11]) sh.getColumn(col).numFmt = '#,##0.00'
  }
  const buffer = await book.xlsx.writeBuffer()
  return new Response(buffer as ArrayBuffer, { headers: { ...headers, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } })
}
