import { v2 as cloud } from 'cloudinary'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { temporaryDatabase } from '../scripts/local'
import { checkDatabase, checkDocument } from '../scripts/checks'
import { pdfHash } from '../lib/server/documents'

test('Diagnostic PostgreSQL en lecture seule et refus du rôle propriétaire', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  await checkDatabase(process.env.DATABASE_URL!)
  await assert.rejects(checkDatabase(process.env.DIRECT_URL!), /Rôle/)
})

test('Diagnostic PDF simulé : lecture signée, intégrité et refus des deux accès anonymes', async (t) => {
  process.env.CLOUDINARY_CLOUD_NAME = 'recette'
  process.env.CLOUDINARY_API_KEY = 'test'
  process.env.CLOUDINARY_API_SECRET = 'fictif'
  const id = 'immo/recette/temoin.pdf',
    pdf = Buffer.from('%PDF-1.6\nexemple\n%%EOF')
  const hash = pdfHash(pdf)
  const meta = {
    asset_id: 'essai',
    public_id: id,
    resource_type: 'raw',
    type: 'authenticated',
    version: 1,
    bytes: pdf.length,
  }
  t.mock.method(cloud.api, 'resource', async () => meta)
  let publicStatus = 403
  const mock = t.mock.method(globalThis, 'fetch', async (input: string) => {
    const path = new URL(input).pathname
    return path.includes('/raw/authenticated/s--')
      ? new Response(pdf)
      : new Response(null, { status: publicStatus })
  })
  await checkDocument(id, 1, hash)
  assert.equal(mock.mock.callCount(), 3)
  await assert.rejects(checkDocument(id, 2, hash), /Métadonnées/)
  meta.type = 'upload'
  await assert.rejects(checkDocument(id, 1, hash), /Métadonnées/)
  meta.type = 'authenticated'
  meta.bytes++
  await assert.rejects(checkDocument(id, 1, hash), /Taille/)
  meta.bytes--
  await assert.rejects(checkDocument(id, 1, '0'.repeat(64)), /Empreinte/)
  publicStatus = 200
  await assert.rejects(checkDocument(id, 1, hash), /publique/)
})
