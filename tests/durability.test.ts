import { demoAccount } from '../lib/server/db'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { temporaryDatabase } from '../scripts/local'
import { migrate, withOwner } from '../scripts/database'
import { demoEmail, seed } from '../scripts/fixtures'
import { scoped } from '../lib/server/db'
import { snapshot } from '../lib/server/read'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pdfHash } from '../lib/server/documents'

test('Restauration physique locale et rapprochement des pièces fictives', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  await seed(db.directory)
  const before = await scoped(await demoAccount(demoEmail), snapshot)
  await db.restoreCopy()
  await migrate()
  const after = await scoped(await demoAccount(demoEmail), snapshot)
  for (const name of [
    'projects',
    'units',
    'deals',
    'acts',
    'payments',
    'mortgages',
    'team',
    'clients',
    'notaries',
    'fields',
  ] as const) {
    const sort = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id)
    assert.deepEqual([...after[name]].sort(sort), [...before[name]].sort(sort))
  }
  const docs = after.acts.filter((a) => a.sha256_hash)
  assert.ok(docs.length > 0)
  for (const a of docs)
    assert.equal(
      pdfHash(await readFile(join(db.directory, a.cloudinary_asset_id + '.pdf'))),
      a.sha256_hash,
    )
})

test('Migration refusée pour une autre base, une autre branche Neon ou un rôle trop privilégié', async (t) => {
  const db = await temporaryDatabase()
  t.after(db.stop)
  const { DIRECT_URL, DATABASE_URL } = process.env
  try {
    process.env.DATABASE_URL = DATABASE_URL + '/autre'
    await assert.rejects(migrate(), /même base/)
    process.env.DIRECT_URL = 'postgresql://owner@ep-one.eu.neon.tech/recette'
    process.env.DATABASE_URL = 'postgresql://user@ep-two-pooler.eu.neon.tech/recette'
    await assert.rejects(migrate(), /connexion Neon/)
    process.env.DIRECT_URL = DIRECT_URL
    process.env.DATABASE_URL = DATABASE_URL
    await withOwner((c) => c.query('alter role ps_runtime createrole'))
    await assert.rejects(migrate(), /rôle applicatif/)
    await withOwner((c) => c.query('alter role ps_runtime nocreaterole'))
    await migrate()
  } finally {
    Object.assign(process.env, { DIRECT_URL, DATABASE_URL })
  }
})
