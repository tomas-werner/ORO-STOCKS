import { post } from '@/lib/server/http'
import { exportGrid, exportAccounting } from '@/lib/server/files'
import { exportFull } from '@/lib/server/full-export'
export const POST = post((tx, user, input) => {
  const kind = input && typeof input === 'object' ? (input as { kind?: string }).kind : undefined
  if (kind === 'full') return exportFull(tx, user)
  return kind === 'accounting' ? exportAccounting(tx, user, input) : exportGrid(tx, user, input)
})
