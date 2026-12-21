import pg from 'pg'
import { check } from '../shared'
import type { Principal } from './db'
import { scoped } from './db'
// Un seul LISTEN par processus. Le signal est diffusé uniquement aux abonnés de la société.
type Listener = {
  client: pg.Client
  subscribers: Map<string, Set<() => void>>
  ready: Promise<void>
  idle?: ReturnType<typeof setTimeout>
}
const pool = globalThis as typeof globalThis & { promoListener?: Listener }
export async function shutdownEvents() {
  const entry = pool.promoListener
  if (!entry) return
  delete pool.promoListener
  clearTimeout(entry.idle)
  await entry.client.end().catch(() => {})
}
async function listen() {
  if (pool.promoListener) return pool.promoListener
  const url = process.env.REALTIME_URL
  check(url, 'Notifications non configurées', 503)
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 6000, keepAlive: true })
  const entry: Listener = { client, subscribers: new Map(), ready: Promise.resolve() }
  function lost() {
    if (pool.promoListener === entry) delete pool.promoListener
    for (const set of entry.subscribers.values()) for (const signal of set) signal()
  }
  client.on('error', lost)
  client.on('end', lost)
  client.on('notification', (m) => {
    if (m.channel === 'oro_stocks_changes' && m.payload)
      for (const signal of entry.subscribers.get(m.payload) || []) signal()
  })
  entry.ready = client
    .connect()
    .then(async () => {
      await client.query('listen oro_stocks_changes')
    })
    .catch(() => {
      lost()
      void client.end()
      throw Error('LISTEN indisponible')
    })
  pool.promoListener = entry
  return entry
}
export async function changes(who: Principal, signal: AbortSignal) {
  if (!process.env.REALTIME_URL) return new Response(null, { status: 204 })
  const id = await scoped(who, async (_, a) => a.tenant_id)
  const entry = await listen()
  await entry.ready
  clearTimeout(entry.idle)
  const bytes = new TextEncoder()
  let cancel: () => void = () => {}
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      const set = entry.subscribers.get(id) || new Set<() => void>()
      entry.subscribers.set(id, set)
      let ended = false
      const emit = () => {
        if (!ended) ctrl.enqueue(bytes.encode('data: changed\n\n'))
      }
      const timer = setTimeout(() => end(), 50000)
      function end() {
        if (ended) return
        ended = true
        clearTimeout(timer)
        signal.removeEventListener('abort', end)
        set.delete(emit)
        if (!set.size) entry.subscribers.delete(id)
        if (!entry.subscribers.size && pool.promoListener === entry) {
          entry.idle = setTimeout(() => {
            if (pool.promoListener === entry) void shutdownEvents()
          }, 30000)
          entry.idle.unref()
        }
        try {
          ctrl.close()
        } catch {}
      }
      cancel = end
      set.add(emit)
      ctrl.enqueue(bytes.encode(': ready\n\n'))
      signal.addEventListener('abort', end, { once: true })
      if (signal.aborted) end()
    },
    cancel() {
      cancel()
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
