import { post } from '@/lib/server/http'
import { execute } from '@/lib/server/actions'
export const POST = post(execute)
