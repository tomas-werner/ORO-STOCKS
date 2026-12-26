import { createHmac, timingSafeEqual } from 'node:crypto'
import { and, eq, inArray, or } from 'drizzle-orm'
import { projects, units, logs } from '../../db/schema'
import { allow, check, asCents } from '../shared'
import type { Tx, Actor } from './db'
import { parseUnits, importUnits } from './files'
import { withIdempotency } from './vefa'
type Batch = Awaited<ReturnType<typeof parseUnits>>
export async function inspectStock(
  tx: Tx,
  user: Actor,
  rows: Batch,
  confirmation: string | null,
  digest: string,
) {
  allow(user.role, 'JURIDIQUE')
  const project = rows[0]?.project_id
  check(project && rows.every((r) => r.project_id === project), 'Projet manquant ou incohérent')
  const [p] = await tx
    .select()
    .from(projects)
    .where(and(eq(projects.tenant_id, user.tenant_id), eq(projects.id, project)))
    .for('share')
  check(p, 'Projet inconnu pour cette société', 404)
  check(/^[0-9a-f]{64}$/.test(digest), 'Empreinte de fichier invalide')
  const { codes, titles, summary } = summarizeStock(rows, p.tf_mere)
  const [conflict] = await tx
    .select({ lot: units.lot_code, tf: units.tf_individuel, project: units.project_id })
    .from(units)
    .where(
      and(
        eq(units.tenant_id, user.tenant_id),
        or(
          and(eq(units.project_id, project), inArray(units.lot_code, [...codes.keys()])),
          inArray(units.tf_individuel, [...titles.keys()]),
        ),
      ),
    )
    .limit(1)
  if (conflict) {
    const line = (conflict.tf && titles.get(conflict.tf)) || codes.get(conflict.lot)
    check(false, 'Ligne ' + line + ' : lot ou titre déjà enregistré. Aucun lot ajouté.', 409)
  }
  const secret = process.env.AUTH_SECRET
  check(secret, 'Secret de session manquant', 503)
  const now = Math.floor(Date.now() / 1000)
  const sign = (end: number) =>
    createHmac('sha256', secret)
      .update(
        JSON.stringify(['stock', user.id, user.tenant_id, p.id, p.name, p.tf_mere, digest, end, rows]),
      )
      .digest('hex')
  if (confirmation === null) {
    const end = now + 600
    return {
      project: p.name,
      tf: p.tf_mere,
      ...summary,
      sha256: digest,
      confirmation: end + '.' + sign(end),
    }
  }
  const [stamp, proof] = confirmation.split('.')
  const end = Number(stamp)
  check(
    /^[0-9]{10}\.[a-f0-9]{64}$/.test(confirmation) &&
      Number.isSafeInteger(end) &&
      end > now &&
      end <= now + 600 &&
      timingSafeEqual(Buffer.from(proof, 'hex'), Buffer.from(sign(end), 'hex')),
    'Contrôle expiré ou données modifiées. Recommencez le contrôle.',
    409,
  )
  // Idempotence import (correctif audit 1.14.0) : la clé d'en-tête client
  // rejoue le résultat sans réimporter ; même clé + autre fichier/projet =
  // 409. Sans clé, le contrôle signé et l'anti-doublon lots restent seuls.
  return withIdempotency(
    tx,
    user,
    'units.import',
    undefined,
    { project_id: p.id, sha256: digest, count: rows.length },
    async () => {
      const result = await importUnits(tx, user, rows)
      await tx.insert(logs).values({
        tenant_id: user.tenant_id,
        actor_id: user.id,
        entity: 'units',
        record_id: p.id,
        action: 'IMPORT',
        details: { ...summary, sha256: digest, label: p.name },
      })
      return result
    },
  )
}

export function summarizeStock(rows: Batch, mother: string) {
  const mix = { Appartement: 0, Commerce: 0, Parking: 0 }
  const canonical = (s: string) =>
    s
      .trim()
      .replace(/\s*\/\s*/g, '/')
      .toUpperCase()
  const codes = new Map<string, number>(),
    titles = new Map<string, number>()
  let cents = 0n,
    area = 0n
  for (const [index, u] of rows.entries()) {
    mix[u.kind]++
    const line = index + 2
    if (u.sourceTitle !== undefined)
      check(
        canonical(u.sourceTitle) === canonical(mother),
        'Ligne ' + line + ' : le TF mère ne correspond pas au projet sélectionné. Aucun lot ajouté.',
        409,
      )
    check(!codes.has(u.lot_code), 'Lot répété aux lignes ' + codes.get(u.lot_code) + ' et ' + line, 409)
    codes.set(u.lot_code, line)
    check(u.tf_individuel, 'Titre foncier manquant à la ligne ' + line)
    check(
      !titles.has(u.tf_individuel),
      'Titre répété aux lignes ' + titles.get(u.tf_individuel) + ' et ' + line,
      409,
    )
    titles.set(u.tf_individuel, line)
    check(Number(u.base_price) > 0, 'Prix manquant ou nul à la ligne ' + line)
    cents += BigInt(asCents(u.base_price))
    area += BigInt(asCents(u.area))
  }
  const decimal = (n: bigint) =>
    String(n / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + String(n % 100n).padStart(2, '0')
  return {
    codes,
    titles,
    summary: { count: rows.length, total: decimal(cents), area: decimal(area), mix },
  }
}
