import type { NextRequest } from 'next/server'
import { post } from '@/lib/server/http'
import { execute } from '@/lib/server/actions'
import { withIdempotencyKeyContext } from '@/lib/server/vefa'

// En-tête Idempotency-Key optionnel (lot A P1) : transmis aux opérations qui
// le consomment (génération d'échéancier, émission d'appel de fonds) via le
// contexte de requête ; ignoré par les autres actions. Même clé + même
// contenu = résultat rejoué sans doublon, contenu différent = 409.
export const POST = (req: NextRequest) =>
  withIdempotencyKeyContext(req.headers.get('idempotency-key') ?? undefined, () => post(execute)(req))
