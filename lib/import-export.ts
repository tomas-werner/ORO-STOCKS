// P2-A — Import/export autonomie, bibliothèque pure (aucune écriture, aucun
// accès base, aucun secret). Deux outils reconstructeurs :
//
// 1. Simulation d'import de lots : mêmes règles que l'import réel
//    (lib/server/files.ts parseUnits + lib/server/stock-check.ts
//    summarizeStock), mais elle collecte TOUTES les erreurs ligne par ligne
//    en langage simple au lieu de s'arrêter à la première, détecte les
//    doublons (dans le fichier et par rapport à l'existant fourni) et rend
//    l'aperçu de ce qui serait créé. Simulation = zéro écriture, toujours.
//
// 2. Export complet anti-lock-in : à partir des entités fournies par
//    l'appelant, un manifeste JSON + un CSV par entité, lisibles sans
//    ORO-STOCKS (Excel, autre logiciel, script). Les clés sensibles
//    (secrets, jetons, chiffrés CIN/TOTP…) sont retirées et listées dans le
//    manifeste. La complétude dépend des données fournies : le manifeste
//    dit explicitement quelles entités connues manquent ou sont tronquées,
//    il ne prétend jamais « complet » à la place de l'appelant.
//
// Aucune validation métier externe : les paramètres et les données restent
// sous la responsabilité de la société.
import { kinds, norm } from './shared'

// ---------------------------------------------------------------------------
// Simulation d'import de lots
// ---------------------------------------------------------------------------

export const IMPORT_FIELDS = [
  'lot_code',
  'tf_individuel',
  'kind',
  'area',
  'base_price',
  'availability',
  'tf_mere',
] as const
export type ImportField = (typeof IMPORT_FIELDS)[number]

const FIELD_LABEL: Record<ImportField, string> = {
  lot_code: 'numéro du lot',
  tf_individuel: 'titre foncier individuel',
  kind: 'type de lot',
  area: 'surface',
  base_price: 'prix de base',
  availability: 'disponibilité',
  tf_mere: 'titre foncier mère',
}

// Mêmes alias d'en-têtes que parseUnits (lib/server/files.ts).
const HEADER_ALIAS: Record<string, ImportField> = {
  lot: 'lot_code',
  lot_code: 'lot_code',
  type: 'kind',
  kind: 'kind',
  'titre foncier': 'tf_individuel',
  'tf individuel': 'tf_individuel',
  tf_individuel: 'tf_individuel',
  'tf mere': 'tf_mere',
  'titre foncier mere': 'tf_mere',
  tf_mere: 'tf_mere',
  surface: 'area',
  'surface (m²)': 'area',
  area: 'area',
  'prix de base': 'base_price',
  base_price: 'base_price',
  disponibilite: 'availability',
  statut: 'availability',
  status: 'availability',
  availability: 'availability',
}

export type ImportIssue = {
  line: number
  field: ImportField | 'header' | 'row'
  code: string
  /** Message en langage simple, avec le geste pour corriger. */
  message: string
  value?: string
}
export type ImportDuplicate = {
  field: 'lot_code' | 'tf_individuel'
  value: string
  /** Lignes du fichier concernées (≥ 1 ; 1 si doublon avec l'existant seul). */
  lines: number[]
  /** Vrai si la valeur existe déjà dans les données fournies en référence. */
  existing: boolean
  message: string
}
export type SimulatedUnit = {
  line: number
  lot_code: string
  tf_individuel: string
  kind: (typeof kinds)[number]
  /** Surface et prix normalisés, deux décimales, point décimal. */
  area: string
  base_price: string
  tf_mere?: string
}
export type ImportSimulation = {
  simulation: true
  /** Garantie explicite : la simulation n'écrit rien, jamais. */
  writes: 0
  ok: boolean
  notice: string
  headers: { recognized: ImportField[]; unknown: string[]; missing: ImportField[] }
  /** Aperçu : lots qui seraient créés (lignes valides, sans doublon). */
  preview: SimulatedUnit[]
  lines: {
    line: number
    status: 'ok' | 'error' | 'duplicate'
    data?: SimulatedUnit
    errors: ImportIssue[]
    warnings: ImportIssue[]
  }[]
  errors: ImportIssue[]
  warnings: ImportIssue[]
  duplicates: ImportDuplicate[]
  summary: {
    total: number
    valid: number
    invalid: number
    duplicateLines: number
    mix: Record<(typeof kinds)[number], number>
    /** Totaux de l'aperçu uniquement, formatés FR (espace, virgule). */
    totalPrice: string
    totalArea: string
  }
}
export type ImportSimulationOptions = {
  /** Mode site partagé : TF mère, TF individuel et disponibilité obligatoires,
   *  numéros de lot/titre en nombre refusés (zéros perdus). */
  strict?: boolean
  /** TF mère du programme sélectionné : chaque ligne doit correspondre. */
  projectTfMere?: string
  /** Valeurs déjà enregistrées, pour détecter les doublons avec l'existant. */
  existingLotCodes?: readonly string[]
  existingTfIndividuels?: readonly string[]
  maxRows?: number
}

const canonicalTitle = (s: string) => s.trim().replace(/\s*\/\s*/g, '/').toUpperCase()
const DECIMAL_RE = /^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?$/

function decimalToCents(raw: string): bigint | null {
  const clean = raw.replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  const [whole, frac = ''] = clean.split('.')
  return BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'))
}
const centsToDecimal = (cents: bigint) =>
  `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
const centsToFR = (cents: bigint) =>
  String(cents / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') +
  ',' +
  String(cents % 100n).padStart(2, '0')

type Cell = string | number | boolean | null | undefined
const cellText = (v: Cell) => (v === null || v === undefined ? '' : String(v).trim())

/**
 * Simule un import de lots sans rien écrire. `headers` = première ligne du
 * fichier, `rows` = lignes de données (la première vaut ligne 2, comme dans
 * Excel). Toutes les erreurs sont collectées, ligne par ligne.
 */
export function simulateUnitImport(
  headers: readonly Cell[],
  rows: readonly (readonly Cell[])[],
  options: ImportSimulationOptions = {},
): ImportSimulation {
  const strict = options.strict ?? false
  const maxRows = options.maxRows ?? 2000
  const errors: ImportIssue[] = []
  const warnings: ImportIssue[] = []

  // --- En-têtes ------------------------------------------------------------
  const columns: (ImportField | null)[] = []
  const unknown: string[] = []
  const seenHeaders = new Map<ImportField, number>()
  headers.forEach((h, i) => {
    const raw = cellText(h)
    const field = HEADER_ALIAS[norm(raw)] ?? null
    columns.push(field)
    if (!field) {
      unknown.push(raw)
      errors.push({
        line: 1,
        field: 'header',
        code: 'unknown_header',
        value: raw,
        message: `Ligne 1 : la colonne « ${raw || '(vide)'} » n'est pas reconnue. Gardez les titres du modèle : ${IMPORT_FIELDS.join(', ')}.`,
      })
    } else if (seenHeaders.has(field)) {
      errors.push({
        line: 1,
        field: 'header',
        code: 'duplicate_header',
        value: raw,
        message: `Ligne 1 : la colonne « ${FIELD_LABEL[field]} » apparaît deux fois. Gardez-en une seule.`,
      })
    } else seenHeaders.set(field, i)
  })
  const recognized = [...seenHeaders.keys()]
  const required: ImportField[] = strict
    ? [...IMPORT_FIELDS]
    : ['lot_code', 'tf_individuel', 'kind', 'area', 'base_price']
  const missing = required.filter((f) => !seenHeaders.has(f))
  for (const f of missing)
    errors.push({
      line: 1,
      field: 'header',
      code: 'missing_header',
      message: `Ligne 1 : il manque la colonne « ${FIELD_LABEL[f]} » (${f}). Téléchargez le modèle et gardez sa première ligne telle quelle.`,
    })

  const dataRows = rows
    .map((row, i) => ({ row, line: i + 2 }))
    .filter(({ row }) => row.some((c) => cellText(c) !== ''))
  if (!dataRows.length)
    errors.push({
      line: 1,
      field: 'row',
      code: 'empty',
      message: 'Le fichier ne contient aucun lot. Ajoutez une ligne par lot sous les titres de colonnes.',
    })
  if (dataRows.length > maxRows)
    errors.push({
      line: 1,
      field: 'row',
      code: 'too_many_rows',
      message: `Le fichier contient ${dataRows.length} lots, le maximum est ${maxRows} par import. Découpez-le en plusieurs fichiers.`,
    })

  // --- Lignes --------------------------------------------------------------
  const existingLots = new Set((options.existingLotCodes ?? []).map((s) => s.trim().toUpperCase()))
  const existingTitles = new Set((options.existingTfIndividuels ?? []).map(canonicalTitle))
  const lotLines = new Map<string, number[]>()
  const titleLines = new Map<string, number[]>()
  const lines: ImportSimulation['lines'] = []

  for (const { row, line } of dataRows) {
    const lineErrors: ImportIssue[] = []
    const lineWarnings: ImportIssue[] = []
    const fail = (field: ImportIssue['field'], code: string, message: string, value?: string) =>
      lineErrors.push({ line, field, code, message, ...(value !== undefined ? { value } : {}) })

    if (row.length > headers.length && row.slice(headers.length).some((c) => cellText(c) !== ''))
      fail(
        'row',
        'extra_cells',
        `Ligne ${line} : il y a des valeurs sans titre de colonne. Supprimez-les ou ajoutez le titre manquant en ligne 1.`,
      )

    const values = new Map<ImportField, Cell>()
    columns.forEach((field, i) => {
      if (field && !values.has(field)) values.set(field, row[i])
    })
    const text = (f: ImportField) => cellText(values.get(f))

    // Numéro du lot
    const lotRaw = text('lot_code')
    const lot = lotRaw.toUpperCase()
    if (seenHeaders.has('lot_code')) {
      if (!lotRaw)
        fail('lot_code', 'required', `Ligne ${line} : le numéro du lot est vide. Écrivez le numéro du lot, par exemple A12.`)
      else if (lotRaw.length > 140)
        fail('lot_code', 'too_long', `Ligne ${line} : le numéro du lot est trop long (140 caractères maximum).`, lotRaw)
      else if (strict && typeof values.get('lot_code') === 'number')
        fail('lot_code', 'numeric_id', `Ligne ${line} : Excel a transformé le numéro du lot en nombre et a pu perdre les zéros. Mettez la colonne au format Texte avant de saisir.`, lotRaw)
      else if (lot !== lotRaw)
        lineWarnings.push({
          line, field: 'lot_code', code: 'normalized', value: lotRaw,
          message: `Ligne ${line} : le numéro du lot « ${lotRaw} » sera enregistré en majuscules : « ${lot} ».`,
        })
    }

    // Titre foncier individuel (obligatoire à l'import réel)
    const tfRaw = text('tf_individuel')
    const tf = canonicalTitle(tfRaw)
    if (seenHeaders.has('tf_individuel')) {
      if (!tfRaw)
        fail('tf_individuel', 'required', `Ligne ${line} : le titre foncier individuel est vide. Recopiez le numéro du titre du lot, par exemple 12345/61.`)
      else if (tfRaw.length > 180)
        fail('tf_individuel', 'too_long', `Ligne ${line} : le titre foncier individuel est trop long (180 caractères maximum).`, tfRaw)
      else if (strict && typeof values.get('tf_individuel') === 'number')
        fail('tf_individuel', 'numeric_id', `Ligne ${line} : Excel a transformé le titre foncier en nombre et a pu perdre les zéros. Mettez la colonne au format Texte avant de saisir.`, tfRaw)
      else if (tf !== tfRaw)
        lineWarnings.push({
          line, field: 'tf_individuel', code: 'normalized', value: tfRaw,
          message: `Ligne ${line} : le titre « ${tfRaw} » sera enregistré sous la forme « ${tf} ».`,
        })
    }

    // Type
    const kindRaw = text('kind')
    const kind = kinds.find((k) => k === kindRaw)
    if (seenHeaders.has('kind') && !kind)
      fail('kind', 'invalid_kind', `Ligne ${line} : le type « ${kindRaw || '(vide)'} » n'est pas reconnu. Écrivez exactement : ${kinds.join(', ')}.`, kindRaw)

    // Surface et prix : même écriture acceptée que l'import réel.
    const decimal = (f: 'area' | 'base_price') => {
      if (!seenHeaders.has(f)) return null
      const raw = text(f)
      const label = FIELD_LABEL[f]
      const example = f === 'area' ? '85,50, sans unité' : '950000, sans « MAD »'
      if (!raw) {
        fail(f, 'required', `Ligne ${line} : la ${label} est vide. Écrivez un nombre simple, par exemple ${example}.`)
        return null
      }
      if (!DECIMAL_RE.test(raw)) {
        fail(f, 'invalid_decimal', `Ligne ${line} : la ${label} « ${raw} » est mal écrite. Écrivez un nombre simple, par exemple ${example}, avec deux décimales au maximum.`, raw)
        return null
      }
      const cents = decimalToCents(raw)
      if (cents === null || cents <= 0n) {
        fail(f, 'not_positive', `Ligne ${line} : la ${label} doit être supérieure à zéro.`, raw)
        return null
      }
      if (f === 'area' && cents >= 100_000_000n * 100n) {
        fail(f, 'too_large', `Ligne ${line} : la surface est invraisemblablement grande. Vérifiez l'unité (m²).`, raw)
        return null
      }
      return cents
    }
    const areaCents = decimal('area')
    const priceCents = decimal('base_price')

    // Disponibilité : seuls les lots libres s'importent.
    if (seenHeaders.has('availability')) {
      const raw = text('availability')
      if (!['disponible', 'available'].includes(norm(raw)))
        fail('availability', 'not_available', `Ligne ${line} : le lot n'est pas marqué « Disponible ». N'importez que des lots libres, sans vente ni compromis en cours.`, raw)
    }

    // TF mère
    const motherRaw = text('tf_mere')
    if (seenHeaders.has('tf_mere')) {
      if (!motherRaw)
        fail('tf_mere', 'required', `Ligne ${line} : il manque le numéro du titre foncier mère du programme. Recopiez le même numéro sur toutes les lignes du programme.`)
      else if (motherRaw.length > 140)
        fail('tf_mere', 'too_long', `Ligne ${line} : le titre foncier mère est trop long (140 caractères maximum).`, motherRaw)
      else if (strict && typeof values.get('tf_mere') === 'number')
        fail('tf_mere', 'numeric_id', `Ligne ${line} : Excel a transformé le titre foncier mère en nombre et a pu perdre les zéros. Mettez la colonne au format Texte avant de saisir.`, motherRaw)
      else if (options.projectTfMere && canonicalTitle(motherRaw) !== canonicalTitle(options.projectTfMere))
        fail('tf_mere', 'mother_mismatch', `Ligne ${line} : le titre foncier mère « ${motherRaw} » ne correspond pas au programme sélectionné (${options.projectTfMere}). Choisissez le bon programme ou corrigez le numéro.`, motherRaw)
    }

    if (lot) lotLines.set(lot, [...(lotLines.get(lot) ?? []), line])
    if (tf) titleLines.set(tf, [...(titleLines.get(tf) ?? []), line])

    const data: SimulatedUnit | undefined =
      !lineErrors.length && kind && areaCents !== null && priceCents !== null
        ? {
            line,
            lot_code: lot,
            tf_individuel: tf,
            kind,
            area: centsToDecimal(areaCents),
            base_price: centsToDecimal(priceCents),
            ...(motherRaw ? { tf_mere: canonicalTitle(motherRaw) } : {}),
          }
        : undefined
    lines.push({ line, status: lineErrors.length ? 'error' : 'ok', data, errors: lineErrors, warnings: lineWarnings })
    errors.push(...lineErrors)
    warnings.push(...lineWarnings)
  }

  // --- Doublons ------------------------------------------------------------
  const duplicates: ImportDuplicate[] = []
  const duplicateLineSet = new Set<number>()
  const collect = (
    field: 'lot_code' | 'tf_individuel',
    byValue: Map<string, number[]>,
    existing: Set<string>,
  ) => {
    for (const [value, at] of byValue) {
      const isExisting = existing.has(value)
      if (at.length < 2 && !isExisting) continue
      at.forEach((l) => duplicateLineSet.add(l))
      const label = FIELD_LABEL[field]
      duplicates.push({
        field,
        value,
        lines: at,
        existing: isExisting,
        message:
          at.length > 1
            ? `Le ${label} « ${value} » apparaît aux lignes ${at.join(', ')}${isExisting ? ' et il est déjà enregistré' : ''}. Gardez une seule ligne par ${label}.`
            : `Ligne ${at[0]} : le ${label} « ${value} » est déjà enregistré. Retirez cette ligne ou corrigez le numéro.`,
      })
    }
  }
  collect('lot_code', lotLines, existingLots)
  collect('tf_individuel', titleLines, existingTitles)
  duplicates.sort((a, b) => a.lines[0] - b.lines[0] || a.field.localeCompare(b.field))

  for (const entry of lines)
    if (entry.status === 'ok' && duplicateLineSet.has(entry.line)) entry.status = 'duplicate'

  const preview = lines.filter((l) => l.status === 'ok' && l.data).map((l) => l.data!)
  const mix = { Appartement: 0, Commerce: 0, Parking: 0 } as Record<(typeof kinds)[number], number>
  let priceTotal = 0n
  let areaTotal = 0n
  for (const u of preview) {
    mix[u.kind]++
    priceTotal += decimalToCents(u.base_price) ?? 0n
    areaTotal += decimalToCents(u.area) ?? 0n
  }

  return {
    simulation: true,
    writes: 0,
    ok: errors.length === 0 && duplicates.length === 0,
    notice:
      'Simulation uniquement : rien n’a été enregistré. Corrigez les lignes signalées, puis lancez l’import réel ; aucun lot n’est ajouté tant que tout n’est pas correct.',
    headers: { recognized, unknown, missing },
    preview,
    lines,
    errors,
    warnings,
    duplicates,
    summary: {
      total: dataRows.length,
      valid: preview.length,
      invalid: lines.filter((l) => l.status === 'error').length,
      duplicateLines: lines.filter((l) => l.status === 'duplicate').length,
      mix,
      totalPrice: centsToFR(priceTotal),
      totalArea: centsToFR(areaTotal),
    },
  }
}

/** Découpe un texte CSV (séparateur ; , ou tabulation détecté sur la 1ʳᵉ
 *  ligne, guillemets gérés). Pur : ne lit aucun fichier. */
export function parseCsvText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '')
  const firstLine = clean.split(/\r\n|\r|\n/, 1)[0] ?? ''
  const delimiter = [';', '\t', ',']
    .map((d) => ({ d, n: firstLine.split(d).length }))
    .sort((a, b) => b.n - a.n)[0].d
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]
    if (quoted) {
      if (c === '"') {
        if (clean[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += c
    } else if (c === '"' && cell === '') quoted = true
    else if (c === delimiter) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') i++
      row.push(cell); cell = ''
      rows.push(row); row = []
    } else cell += c
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

/** Simulation directe depuis le texte d'un CSV (modèle d'import). */
export function simulateUnitImportCsv(
  text: string,
  options: ImportSimulationOptions = {},
): ImportSimulation {
  const [headers = [], ...rows] = parseCsvText(text)
  return simulateUnitImport(headers, rows, options)
}

// ---------------------------------------------------------------------------
// Export complet anti-lock-in
// ---------------------------------------------------------------------------

/** Entités métier connues (tables de la société). `users` est inclus sans
 *  aucun secret ; appareils, clés d'idempotence et jetons ne s'exportent pas. */
export const EXPORT_ENTITIES = [
  'projects', 'units', 'clients', 'notaries', 'deals', 'notary_acts',
  'payments', 'encumbrances', 'custom_field_definitions', 'saved_views',
  'audit_logs', 'business_settings', 'reservation_options',
  'waitlist_entries', 'prepared_notifications', 'vefa_profiles',
  'vefa_profile_lines', 'project_compliance', 'construction_milestones',
  'deal_installments', 'fund_calls', 'prenotations', 'bank_remittances',
  'cheques', 'unit_titles', 'title_events', 'document_templates',
  'generated_documents', 'portal_access', 'portal_requests',
  'privacy_consents', 'delivery_checklists', 'delivery_checklist_items',
  'sav_cases', 'fiscal_years', 'users',
  'agencies', 'agency_allocations', 'deal_agency_attributions',
  'agency_commission_settlements', 'launch_campaigns', 'eoi_entries',
  'showcase_units', 'whatsapp_drafts',
] as const

// Jamais exportés, même si l'appelant les fournit, à quelque profondeur que
// ce soit (correctif audit 1.14.0 : purge récursive des objets imbriqués,
// ex. details.before/after du journal, custom_data) : secrets, jetons,
// chiffrés, identifiants d'accès/appareil (access_id, fingerprint,
// google_sub) et empreintes d'authentification. Les empreintes SHA-256 de
// documents/PV/clôture sont conservées : preuves d'intégrité, pas secrets.
// La CIN ne sort que masquée (cin_masked), jamais cin_last2.
const SENSITIVE_KEY =
  /(password|passwd|secret|token|cipher|credential|private_key|api[_-]?key|authorization|cookie|session|totp|cin_last2|cin_iv|cin_tag|cin_key|payload_hash|access_id|fingerprint|google_sub|challenge|public_key|contact_hash|cloudinary_public_id|cloudinary_asset_id|_hash$)/i
const KEPT_HASH_KEYS = new Set(['sha256_hash', 'pv_sha256_hash', 'close_sha256_hash'])
const isSensitiveKey = (key: string) => !KEPT_HASH_KEYS.has(key) && SENSITIVE_KEY.test(key)

// Purge récursive : objets et tableaux imbriqués traversés, clés sensibles
// retirées à chaque niveau et listées dans `excluded` pour le manifeste.
export function sanitizeExportValue(value: unknown, excluded?: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => sanitizeExportValue(item, excluded))
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const clean: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(key)) {
        excluded?.add(key)
        continue
      }
      clean[key] = sanitizeExportValue(item, excluded)
    }
    return clean
  }
  return value
}

export type ExportFile = { name: string; contentType: string; content: string }
export type ExportManifest = {
  format: 'oro-stocks-export'
  formatVersion: 1
  exportedAt: string
  company?: string
  sourceVersion?: string
  notice: string
  /** Vrai seulement si toutes les entités connues sont fournies et
   *  qu'aucune n'est déclarée tronquée par l'appelant. */
  complete: boolean
  missingEntities: string[]
  truncatedEntities: string[]
  totalRows: number
  excludedSensitiveKeys: string[]
  entities: { name: string; file: string; rows: number; columns: string[] }[]
}
export type FullExport = { manifest: ExportManifest; files: ExportFile[] }

const csvCell = (value: unknown): string => {
  if (value === null || value === undefined) return ''
  let text: string
  if (value instanceof Date) text = value.toISOString()
  else if (typeof value === 'object') text = JSON.stringify(value)
  else text = String(value)
  // Anti-injection de formule à l'ouverture dans un tableur (comme l'export grille).
  if (/^[\s]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text
  return /[";\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
}

/** CSV d'une entité : BOM UTF-8, séparateur ;, CRLF, colonnes = union des
 *  clés dans l'ordre d'apparition, clés sensibles retirées. */
export function entityCsv(
  rows: readonly Record<string, unknown>[],
  excluded?: Set<string>,
): { csv: string; columns: string[] } {
  const columns: string[] = []
  for (const row of rows)
    for (const key of Object.keys(row)) {
      if (isSensitiveKey(key)) { excluded?.add(key); continue }
      if (!columns.includes(key)) columns.push(key)
    }
  const lines = [
    columns.map(csvCell).join(';'),
    ...rows.map((row) => columns.map((c) => csvCell(sanitizeExportValue(row[c], excluded))).join(';')),
  ]
  return { csv: '\uFEFF' + lines.join('\r\n') + '\r\n', columns }
}

const fileSlug = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'entite'

/**
 * Construit l'export anti-lock-in : manifeste JSON + un CSV par entité.
 * Pur : l'appelant fournit les lignes (déjà limitées à sa société et à ses
 * droits) et déclare les entités tronquées le cas échéant.
 */
export function buildFullExport(
  entities: Record<string, readonly Record<string, unknown>[]>,
  options: {
    exportedAt?: string
    company?: string
    sourceVersion?: string
    truncatedEntities?: readonly string[]
  } = {},
): FullExport {
  const excluded = new Set<string>()
  const knownOrder = new Map<string, number>(EXPORT_ENTITIES.map((n, i) => [n, i]))
  const names = Object.keys(entities).sort(
    (a, b) =>
      (knownOrder.get(a) ?? Number.MAX_SAFE_INTEGER) -
        (knownOrder.get(b) ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b),
  )
  const usedFiles = new Set<string>()
  const files: ExportFile[] = []
  const manifestEntities: ExportManifest['entities'] = []
  let totalRows = 0
  for (const name of names) {
    const rows = entities[name] ?? []
    const { csv, columns } = entityCsv(rows, excluded)
    let file = fileSlug(name) + '.csv'
    for (let n = 2; usedFiles.has(file); n++) file = `${fileSlug(name)}-${n}.csv`
    usedFiles.add(file)
    files.push({ name: file, contentType: 'text/csv; charset=utf-8', content: csv })
    manifestEntities.push({ name, file, rows: rows.length, columns })
    totalRows += rows.length
  }
  const missingEntities = EXPORT_ENTITIES.filter((n) => !(n in entities))
  const truncatedEntities = [...(options.truncatedEntities ?? [])]
  const manifest: ExportManifest = {
    format: 'oro-stocks-export',
    formatVersion: 1,
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    ...(options.company ? { company: options.company } : {}),
    ...(options.sourceVersion ? { sourceVersion: options.sourceVersion } : {}),
    notice:
      'Export anti-lock-in ORO-STOCKS : vos données vous appartiennent. Manifeste JSON + un CSV par entité, lisibles dans Excel ou tout autre logiciel sans ORO-STOCKS. Aucun secret, jeton ni CIN en clair n’est inclus. Les paramètres VEFA, TVA et séquestres exportés restent sous la responsabilité de la société ; ils ne remplacent pas un notaire, un expert-comptable ni un conseil juridique.',
    complete: missingEntities.length === 0 && truncatedEntities.length === 0,
    missingEntities: [...missingEntities],
    truncatedEntities,
    totalRows,
    excludedSensitiveKeys: [...excluded].sort(),
    entities: manifestEntities,
  }
  files.unshift({
    name: 'manifeste.json',
    contentType: 'application/json; charset=utf-8',
    content: JSON.stringify(manifest, null, 2) + '\n',
  })
  return { manifest, files }
}

export const IMPORT_EXPORT_NOTICE =
  'Autonomie import/export : simulation d’import ligne par ligne sans aucune écriture, et export complet anti-lock-in (manifeste JSON + CSV par entité) pour repartir avec vos données à tout moment.'
