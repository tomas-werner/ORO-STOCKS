import { createHash, randomUUID } from 'node:crypto'
import { readFile, lstat } from 'node:fs/promises'
import { extname } from 'node:path'
import { parseUnits } from '../lib/server/files'
import { summarizeStock } from '../lib/server/stock-check'
import { check, Fault } from '../lib/shared'

try {
  const [file, expected, ...extra] = process.argv.slice(2)
  check(file && !extra.length, 'Usage : npm run stock:check -- fichier.xlsx [TF_mère]')
  const st = await lstat(file)
  check(st.isFile() && st.size > 0 && st.size <= 5000000, 'Sélectionnez un fichier de 5 Mo au maximum.')
  const bytes = await readFile(file)
  const rows = await parseUnits(
    new File([new Uint8Array(bytes)], 'stock' + extname(file)),
    randomUUID(),
    true,
  )
  const { summary } = summarizeStock(rows, expected ?? rows[0].sourceTitle!)
  console.log(
    JSON.stringify({
      ...summary,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      tfCompare: expected !== undefined,
    }),
  )
  console.log(
    'Contrôle du fichier seul. Aucune connexion au stock, aucune écriture. Disponibilité à confirmer par la société.',
  )
} catch (e) {
  console.error(
    e instanceof Fault ? e.message : 'Lecture impossible. Vérifiez le chemin et le format du fichier.',
  )
  process.exitCode = 1
}
