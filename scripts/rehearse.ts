import { isDeepStrictEqual } from 'node:util'
import { temporaryDatabase } from './local'
import { withOwner } from './database'
import { privatePath, openCopy, listDocs, contextForCopy, readRows } from './archive'
import { tables } from './guards'
import { pdfHash } from '../lib/server/documents'
import { join } from 'node:path'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'

// Aucune URL de destination fournie par l’opérateur. La copie de travail est éphémère.
export async function rehearse(dir: string, tenant: string, key: Buffer, output?: string) {
  const { m, get } = await openCopy(dir, tenant, key)
  const parent = output ? await privatePath(output, true) : undefined
  if (parent && (parent === dir || parent.startsWith(dir + '/')))
    throw Error('Destination de reprise incorrecte')
  const db = await temporaryDatabase()
  let extracted: string | undefined
  try {
    if (!db.empty || new URL(process.env.DIRECT_URL!).hostname !== '127.0.0.1')
      throw Error('Base locale vide requise')
    if (parent) extracted = await mkdtemp(join(parent, 'reprise-'))
    await withOwner(async (c) => {
      await c.query('BEGIN')
      await contextForCopy(c, tenant)
      for (const t of tables) {
        const data = (await get(t)).toString()
        const cols = await c.query(
          `select string_agg(quote_ident(attname),',' order by attnum) as cols from pg_attribute
      where attrelid=$1::regclass and attnum>0 and not attisdropped and attgenerated='' and attidentity=''`,
          ['public.' + t],
        )
        const fields = cols.rows[0].cols
        // Ne pas rejouer le cycle métier et les écritures d’audit. Les FK et contraintes restent actives.
        await c.query(`alter table public.${t} disable trigger user`)
        const result = await c.query(
          `insert into public.${t} (${fields}) select ${fields} from jsonb_populate_recordset(null::public.${t},$1::jsonb)`,
          [data],
        )
        await c.query(`alter table public.${t} enable trigger user`)
        const lines = await readRows(c, t, tenant)
        // queue_seq (identité EOI) est régénéré : comparer sans lui, l'ordre
        // des lignes porte le rang de file.
        const normalize = (rows: string[]) =>
          t === 'eoi_entries'
            ? JSON.stringify(
                rows.map((line) => {
                  const row = JSON.parse(line)
                  delete row.queue_seq
                  return row
                }),
              )
            : '[' + rows.join(',') + ']'
        const expected =
          t === 'eoi_entries'
            ? normalize(JSON.parse(data).map((row: unknown) => JSON.stringify(row)))
            : data
        if (result.rowCount !== m.counts[t] || normalize(lines) !== expected)
          throw Error('Écart de restauration')
        if (extracted)
          await writeFile(join(extracted, t + '.json'), data, { mode: 0o600, flag: 'wx', flush: true })
      }
      if (!isDeepStrictEqual(await listDocs(c, tenant), m.docs))
        throw Error('Liste des pièces incohérente')
      await c.query('COMMIT')
    })
    for (const doc of m.docs) {
      const file = join(extracted || db.directory, doc.id + '.pdf')
      await writeFile(file, await get(doc.id), { flag: 'wx', mode: 0o600 })
      if (pdfHash(await readFile(file)) !== doc.hash) throw Error('Pièce incorrecte')
    }
    if (extracted)
      await writeFile(join(extracted, 'manifest.json'), JSON.stringify(m, null, 2), {
        mode: 0o600,
        flag: 'wx',
        flush: true,
      })
    return {
      extracted,
      tables: tables.length,
      rows: Object.values(m.counts).reduce<number>((a, b) => a + (b ?? 0), 0),
      documents: m.docs.length,
    }
  } catch (e) {
    if (extracted) await rm(extracted, { recursive: true, force: true })
    throw e
  } finally {
    await db.stop()
  }
}
