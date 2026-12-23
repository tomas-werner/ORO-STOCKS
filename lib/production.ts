import { createHmac, timingSafeEqual } from 'node:crypto'

// Lot 6 production : bornes de pagination, contrôle PDF, rapport
// d'orphelins et second facteur TOTP. Fonctions pures et testables,
// aucun secret ici.

export const SNAPSHOT_LIMITS = {
  units: 5000,
  deals: 5000,
  acts: 5000,
  payments: 10000,
  clients: 5000,
  cheques: 5000,
  installments: 5000,
  titles: 5000,
  audit: 500,
} as const

export function pageBounds(limit?: number, offset?: number) {
  const safeLimit = Math.min(500, Math.max(1, Math.floor(limit || 100)))
  const safeOffset = Math.max(0, Math.floor(offset || 0))
  return { limit: safeLimit, offset: safeOffset }
}

export function paginate<T>(rows: T[], limit?: number, offset?: number) {
  const bounds = pageBounds(limit, offset)
  const page = rows.slice(bounds.offset, bounds.offset + bounds.limit)
  return {
    rows: page,
    pagination: {
      ...bounds,
      total: rows.length,
      returned: page.length,
      hasMore: bounds.offset + page.length < rows.length,
    },
  }
}

export function snapshotPagination(counts: Record<string, number>) {
  return Object.fromEntries(
    Object.entries(SNAPSHOT_LIMITS).map(([key, limit]) => [
      key,
      { limit, returned: counts[key] || 0, truncated: (counts[key] || 0) >= limit },
    ]),
  )
}

const ACTIVE_PDF_MARKERS = [
  '/JavaScript',
  '/JS',
  '/Launch',
  '/EmbeddedFile',
  '/EmbeddedFiles',
  '/RichMedia',
  '/OpenAction',
  '/AA',
]

export function pdfActiveContent(bytes: Buffer) {
  const text = bytes.toString('latin1')
  return ACTIVE_PDF_MARKERS.filter((marker) => {
    const pattern = new RegExp(marker.replace('/', '\\/') + '(?![A-Za-z0-9])')
    return pattern.test(text)
  })
}

export function orphanReport(referenced: string[], stored: string[]) {
  const refs = new Set(referenced.filter(Boolean))
  const files = new Set(stored.filter(Boolean))
  return {
    referenced: refs.size,
    stored: files.size,
    orphanFiles: [...files].filter((id) => !refs.has(id)).sort(),
    missingFiles: [...refs].filter((id) => !files.has(id)).sort(),
  }
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export function base32Decode(value: string) {
  const clean = value.toUpperCase().replace(/[\s=-]/g, '')
  let bits = 0
  let buffer = 0
  const bytes: number[] = []
  for (const char of clean) {
    const index = BASE32.indexOf(char)
    if (index < 0) throw new Error('Secret TOTP invalide')
    buffer = (buffer << 5) | index
    bits += 5
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

export function totpCode(secretBase32: string, atMs = Date.now(), stepSeconds = 30) {
  const counter = Math.floor(atMs / 1000 / stepSeconds)
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac('sha1', base32Decode(secretBase32)).update(message).digest()
  const offset = digest[digest.length - 1] & 15
  const binary =
    ((digest[offset] & 127) << 24) |
    ((digest[offset + 1] & 255) << 16) |
    ((digest[offset + 2] & 255) << 8) |
    (digest[offset + 3] & 255)
  return String(binary % 1_000_000).padStart(6, '0')
}

export function verifyTotp(secretBase32: string, code: string, atMs = Date.now()) {
  if (!/^\d{6}$/.test(code)) return false
  return [-30_000, 0, 30_000].some((shift) => {
    const expected = Buffer.from(totpCode(secretBase32, atMs + shift))
    const given = Buffer.from(code)
    return expected.length === given.length && timingSafeEqual(expected, given)
  })
}
