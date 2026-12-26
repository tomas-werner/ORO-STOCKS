import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { projects, units } from '@/db/schema'
import { route } from '@/lib/server/http'
import { allow, check, norm } from '@/lib/shared'
import { scoped } from '@/lib/server/db'
import { parseImportMatrix, parseUnits } from '@/lib/server/files'
import { inspectStock } from '@/lib/server/stock-check'
import { simulateUnitImport } from '@/lib/import-export'
import { mode } from '@/lib/server/mode'
import { withIdempotencyKeyContext } from '@/lib/server/vefa'

// En-tête Idempotency-Key du client transmis à l'import confirmé
// (correctif audit 1.14.0) : relance identique rejouée sans doublon.
export async function POST(req: NextRequest) {
  return withIdempotencyKeyContext(req.headers.get('idempotency-key') ?? undefined, () =>
    route(req, async (p) => {
    await scoped(p, async (_, u) => allow(u.role, 'JURIDIQUE'))
    const form = await req.formData()
    const file = form.get('file') as File
    const digest = createHash('sha256')
      .update(new Uint8Array(await file.arrayBuffer()))
      .digest('hex')
    if (form.get('simulate') === '1') {
      const { rows, numericIds, strict } = await parseImportMatrix(file)
      const [headers, ...data] = rows
      return scoped(p, async (tx, a) => {
        const projectId = String(form.get('project') || '')
        const [project] = await tx
          .select()
          .from(projects)
          .where(and(eq(projects.tenant_id, a.tenant_id), eq(projects.id, projectId)))
        check(project, 'Projet inconnu pour cette société', 404)
        const existing = await tx
          .select({ lot_code: units.lot_code, tf_individuel: units.tf_individuel, project_id: units.project_id })
          .from(units)
          .where(eq(units.tenant_id, a.tenant_id))
        const simulation = simulateUnitImport(headers, data, {
          strict,
          projectTfMere: project.tf_mere,
          existingLotCodes: existing.filter((u) => u.project_id === projectId).map((u) => u.lot_code),
          existingTfIndividuels: existing.map((u) => u.tf_individuel || '').filter(Boolean),
        })
        if (strict) {
          const alias: Record<string, string> = {
            lot: 'lot_code', type: 'kind', 'titre foncier': 'tf_individuel',
            'tf individuel': 'tf_individuel', 'tf mere': 'tf_mere',
            'titre foncier mere': 'tf_mere', surface: 'area', 'surface (m²)': 'area',
            'prix de base': 'base_price', disponibilite: 'availability',
            statut: 'availability', status: 'availability',
          }
          const keys = headers.map((h) => alias[norm(h)] || norm(h))
          for (const { index, col } of numericIds)
            if (['lot_code', 'tf_individuel', 'tf_mere'].includes(keys[col]))
              simulation.errors.push({
                line: index,
                field: keys[col] as never,
                code: 'numeric_identifier',
                message: `Ligne ${index} : enregistrez le lot et les titres au format texte pour préserver les zéros.`,
              })
          simulation.ok = simulation.errors.length === 0 && simulation.duplicates.length === 0
        }
        return { ...simulation, sha256: digest, accessMode: mode() }
      })
    }
    const rows = await parseUnits(file, String(form.get('project')))
    const confirmation = form.get('confirmation')
    if (confirmation !== null)
      check(form.get('availableConfirmed') === 'on', 'Confirmez la disponibilité des lots.', 422)
    return scoped(p, (tx, a) =>
      inspectStock(tx, a, rows, confirmation === null ? null : String(confirmation), digest),
    )
    }),
  )
}
