import test from 'node:test'
import assert from 'node:assert/strict'
import {
  pageBounds,
  paginate,
  pdfActiveContent,
  orphanReport,
  totpCode,
  verifyTotp,
} from '../lib/production'
import { pdfHash } from '../lib/server/documents'

test('Lot 6 pagination bornée et métadonnées', () => {
  assert.deepEqual(pageBounds(10000, -5), { limit: 500, offset: 0 })
  const page = paginate([1, 2, 3, 4, 5], 2, 2)
  assert.deepEqual(page.rows, [3, 4])
  assert.equal(page.pagination.hasMore, true)
  assert.equal(page.pagination.total, 5)
})

test('Lot 6 PDF actif refusé, PDF simple accepté', () => {
  const clean = Buffer.from('%PDF-1.6\nexemple\n%%EOF')
  assert.deepEqual(pdfActiveContent(clean), [])
  assert.equal(pdfHash(clean).length, 64)
  const active = Buffer.from('%PDF-1.6\n/OpenAction << /S /JavaScript >>\n%%EOF')
  assert.ok(pdfActiveContent(active).includes('/JavaScript'))
  assert.throws(() => pdfHash(active))
})

test('Lot 6 rapport orphelins sans suppression', () => {
  const report = orphanReport(['a.pdf', 'b.pdf'], ['b.pdf', 'c.pdf'])
  assert.deepEqual(report.orphanFiles, ['c.pdf'])
  assert.deepEqual(report.missingFiles, ['a.pdf'])
})

test('Lot 6 TOTP RFC 6238 vérifié avec fenêtre', () => {
  const secret = 'JBSWY3DPEHPK3PXP'
  const at = 1_700_000_000_000
  const code = totpCode(secret, at)
  assert.match(code, /^\d{6}$/)
  assert.equal(verifyTotp(secret, code, at), true)
  assert.equal(verifyTotp(secret, '000000', at), code === '000000')
  assert.equal(verifyTotp(secret, 'abc', at), false)
})
