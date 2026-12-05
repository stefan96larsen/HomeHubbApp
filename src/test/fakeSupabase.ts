/**
 * A stand-in for the Supabase client in unit tests of data hooks (never imported by the app). Every query is
 * recorded as a `Call` and answered by the test's `respond` function, which may return a promise to hold the answer
 * back. Realtime channels keep their handlers, so a test can play a live event or a reconnect.
 *
 * Use it by mocking the client factory, so `src/core/supabase.ts` (and its real `isRetryable`) runs unchanged:
 *
 *   vi.mock('@supabase/supabase-js', async (original) => ({
 *     ...(await original<typeof import('@supabase/supabase-js')>()),
 *     createClient: () => fakeClient,
 *   }))
 */
export type Action = 'select' | 'insert' | 'upsert' | 'update' | 'delete'

export interface Call {
  table: string
  action: Action
  /** `[column, operator, value]`, e.g. `['household_id', 'eq', 'h1']`. */
  filters: [string, string, unknown][]
  payload?: unknown
  options?: unknown
}

export type FakeError = { code?: string; message: string }
export interface Reply {
  data?: unknown
  error?: FakeError | null
}

type Respond = (call: Call) => Reply | Promise<Reply>
type Handler = { event: string; table: string; filter?: string; cb: (payload: unknown) => void }
type Channel = { name: string; handlers: Handler[]; status?: (status: string) => void; removed: boolean }

const state = {
  respond: (() => ({})) as Respond,
  calls: [] as Call[],
  channels: [] as Channel[],
  getSessionCalls: 0,
  /** How many queries had been sent at each getSession() call: tells whether the login was renewed before a write. */
  sessionAt: [] as number[],
}

class Query implements PromiseLike<{ data: unknown; error: FakeError | null }> {
  private readonly call: Call
  private result?: Promise<{ data: unknown; error: FakeError | null }>

  constructor(table: string) {
    this.call = { table, action: 'select', filters: [] }
  }
  select() {
    return this // a select after a write only asks for the rows back: the action stays the write
  }
  insert(payload: unknown) {
    return this.write('insert', payload)
  }
  upsert(payload: unknown, options?: unknown) {
    return this.write('upsert', payload, options)
  }
  update(payload: unknown) {
    return this.write('update', payload)
  }
  delete() {
    return this.write('delete', undefined)
  }
  private write(action: Action, payload: unknown, options?: unknown) {
    Object.assign(this.call, { action, payload, options })
    return this
  }
  private filter(column: string, op: string, value: unknown) {
    this.call.filters.push([column, op, value])
    return this
  }
  eq(column: string, value: unknown) {
    return this.filter(column, 'eq', value)
  }
  in(column: string, value: unknown) {
    return this.filter(column, 'in', value)
  }
  not(column: string, op: string, value: unknown) {
    return this.filter(column, `not.${op}`, value)
  }
  order() {
    return this
  }
  limit() {
    return this
  }
  single() {
    return this
  }
  maybeSingle() {
    return this
  }
  then<A = { data: unknown; error: FakeError | null }, B = never>(
    onFulfilled?: ((value: { data: unknown; error: FakeError | null }) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    // Sent once, when first awaited (like the real client).
    this.result ??= (async () => {
      state.calls.push(this.call)
      const reply = await state.respond(this.call)
      const error = reply.error ?? null
      return { data: error ? null : (reply.data ?? (this.call.action === 'select' ? [] : null)), error }
    })()
    return this.result.then(onFulfilled, onRejected)
  }
}

function channel(name: string) {
  const ch: Channel = { name, handlers: [], removed: false }
  state.channels.push(ch)
  const api = {
    on(_type: string, filter: { event: string; table: string; filter?: string }, cb: (payload: unknown) => void) {
      ch.handlers.push({ event: filter.event, table: filter.table, filter: filter.filter, cb })
      return api
    },
    subscribe(status?: (status: string) => void) {
      ch.status = status
      return api
    },
    ch,
  }
  return api
}

/** A storage request, recorded and answered like a query (table `storage:<bucket>`, the path as an `eq` filter). */
async function storageCall(call: Call) {
  state.calls.push(call)
  const reply = await state.respond(call)
  const error = reply.error ?? null
  return { data: error ? null : (reply.data ?? (call.action === 'select' ? [] : null)), error }
}

const storage = {
  from: (bucket: string) => {
    const table = `storage:${bucket}`
    return {
      list: (path: string) => storageCall({ table, action: 'select', filters: [['path', 'eq', path]] }),
      remove: (paths: string[]) => storageCall({ table, action: 'delete', filters: [], payload: paths }),
      upload: (path: string, body: unknown) => storageCall({ table, action: 'insert', filters: [['path', 'eq', path]], payload: body }),
    }
  },
}

/** The client `createClient` returns in tests. */
export const fakeClient = {
  from: (table: string) => new Query(table),
  storage,
  channel,
  removeChannel: (api: { ch: Channel }) => {
    api.ch.removed = true
    return Promise.resolve('ok')
  },
  auth: {
    getSession: () => {
      state.getSessionCalls += 1
      state.sessionAt.push(state.calls.length)
      return Promise.resolve({ data: { session: null }, error: null })
    },
  },
}

/** Starts a test: forgets earlier calls and channels, and answers every query with `respond`. */
export function resetFake(respond: Respond = () => ({})) {
  state.respond = respond
  state.calls = []
  state.channels = []
  state.getSessionCalls = 0
  state.sessionAt = []
}

/** Every query sent so far, in order. */
export const calls = () => state.calls
/** Only the writes (insert, upsert, update, delete), in the order they were sent. */
export const writes = () => state.calls.filter((c) => c.action !== 'select')
export const getSessionCalls = () => state.getSessionCalls
/** Whether the login was renewed before the first write was sent. */
export const renewedBeforeFirstWrite = () => {
  const first = state.calls.findIndex((c) => c.action !== 'select')
  return first !== -1 && state.sessionAt.some((at) => at <= first)
}

/**
 * Plays a realtime event on every live channel that listens to it. As on the server (tables without replica identity
 * full), a delete reaches only listeners without a filter: the deleted row carries no household to filter on.
 */
export function emit(
  table: string,
  event: 'INSERT' | 'UPDATE' | 'DELETE',
  payload: { new?: unknown; old?: unknown },
  /** Also to filtered listeners, as the server would with replica identity full (for testing a guard). */
  { toFiltered = false } = {},
) {
  for (const ch of state.channels.filter((c) => !c.removed))
    for (const h of ch.handlers)
      if (h.table === table && (h.event === '*' || h.event === event) && !(event === 'DELETE' && h.filter && !toFiltered))
        h.cb({ eventType: event, new: {}, old: {}, ...payload })
}

/** What the live channels listen to, as `event table filter` (filter `-` when there is none). */
export const subscriptions = () =>
  state.channels.filter((c) => !c.removed).flatMap((c) => c.handlers.map((h) => `${h.event} ${h.table} ${h.filter ?? '-'}`))

/** Tells every live channel it has (re)connected, as Realtime does after a reconnect. */
export function reconnect() {
  for (const ch of state.channels.filter((c) => !c.removed)) ch.status?.('SUBSCRIBED')
}

/** A reply the test releases later: `const d = deferred(); respond = () => d.promise; … d.resolve({})`. */
export function deferred() {
  let resolve!: (reply: Reply) => void
  const promise = new Promise<Reply>((r) => (resolve = r))
  return { promise, resolve }
}

/** The phone's signal: sets navigator.onLine and fires the event the app listens to. */
export function setOnline(online: boolean, fire = true) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
  if (fire) window.dispatchEvent(new Event(online ? 'online' : 'offline'))
}

/** A network failure as supabase-js reports it (retried later by isRetryable). */
export const NETWORK: Reply = { error: { message: 'TypeError: Failed to fetch' } }

/** The app comes back to the front (iOS froze it in the background). */
export function resume() {
  document.dispatchEvent(new Event('visibilitychange'))
}
