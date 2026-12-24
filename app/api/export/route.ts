import { post } from '@/lib/server/http'
import { exportGrid, exportAccounting } from '@/lib/server/files'
export const POST = post((tx, user, input) =>
  input && typeof input === 'object' && (input as { kind?: string }).kind === 'accounting'
    ? exportAccounting(tx, user, input)
    : exportGrid(tx, user, input),
)
