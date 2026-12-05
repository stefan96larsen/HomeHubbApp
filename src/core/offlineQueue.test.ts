// @vitest-environment happy-dom
// The queue engine on its own; how Liste and Opgaver use it is pinned by useShopping.test.ts and useTodo.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeClient, getSessionCalls, resetFake, setOnline } from '../test/fakeSupabase'
import { createOfflineQueue, type QueueOptions, type SendError } from './offlineQueue'

vi.mock('@supabase/supabase-js', async (original) => ({
  ...(await original<typeof import('@supabase/supabase-js')>()),
  createClient: () => fakeClient,
}))

type Op = { n: number; fixed?: number }

function make(options: Partial<QueueOptions<Op>>, initial: Op[] = []) {
  const saved: Op[] = []
  const seen = { queue: initial, flushing: [] as boolean[], dropped: 0 }
  const queue = createOfflineQueue<Op>(
    initial,
    {
      send: () => Promise.resolve(null),
      onSaved: (op) => saved.push(op),
      reread: () => Promise.resolve(),
      renewLogin: 'when-queued',
      ...options,
    },
    { queue: (q) => (seen.queue = q), flushing: (on) => seen.flushing.push(on), dropped: () => (seen.dropped += 1) },
  )
  return { queue, saved, seen }
}

beforeEach(() => {
  vi.useFakeTimers()
  setOnline(true, false)
  resetFake()
})
afterEach(() => vi.useRealTimers())

describe('createOfflineQueue', () => {
  it('repairs a refused change at most twice, then drops it', async () => {
    const sent: Op[] = []
    const { queue, saved, seen } = make({
      send: (op) => {
        sent.push(op)
        return Promise.resolve({ code: '23503', message: 'foreign key' })
      },
      repair: (op) => ({ ...op, fixed: (op.fixed ?? 0) + 1 }),
    })
    queue.enqueue({ n: 1 })
    await vi.advanceTimersByTimeAsync(0)
    expect(sent.map((op) => op.fixed ?? 0)).toEqual([0, 1, 2])
    expect(saved).toEqual([])
    expect(seen.dropped).toBe(1)
    expect(seen.queue).toEqual([])
  })

  it('saves the repaired form of a change', async () => {
    const { queue, saved } = make({
      send: (op): Promise<SendError> => Promise.resolve(op.fixed ? null : { code: '23503', message: 'foreign key' }),
      repair: (op) => ({ ...op, fixed: 1 }),
    })
    queue.enqueue({ n: 1 })
    await vi.advanceTimersByTimeAsync(0)
    expect(saved).toEqual([{ n: 1, fixed: 1 }])
  })

  it('never repairs a change that failed for a passing reason: it waits and is sent unchanged', async () => {
    let online = false
    const sent: Op[] = []
    const { queue, saved } = make({
      send: (op) => {
        sent.push(op)
        return Promise.resolve(online ? null : { message: 'TypeError: Load failed' })
      },
      repair: (op) => ({ ...op, fixed: 1 }),
    })
    queue.enqueue({ n: 1 })
    await vi.advanceTimersByTimeAsync(0)
    online = true
    await vi.advanceTimersByTimeAsync(2000)
    expect(sent).toEqual([{ n: 1 }, { n: 1 }])
    expect(saved).toEqual([{ n: 1 }])
  })

  it('treats a thrown error as a passing network error: kept and tried again', async () => {
    let fail = true
    const { queue, saved, seen } = make({
      send: () => {
        if (fail) return Promise.reject(new TypeError('Load failed'))
        return Promise.resolve(null)
      },
    })
    queue.enqueue({ n: 1 })
    await vi.advanceTimersByTimeAsync(0)
    expect(seen.queue).toEqual([{ n: 1 }])
    fail = false
    await vi.advanceTimersByTimeAsync(2000)
    expect(saved).toEqual([{ n: 1 }])
    expect(seen.dropped).toBe(0)
  })

  it('waits and tries again when renewing the login throws', async () => {
    const renew = vi.spyOn(fakeClient.auth, 'getSession').mockRejectedValueOnce(new TypeError('Load failed'))
    const sent: Op[] = []
    const { queue, saved, seen } = make({ send: (op) => Promise.resolve(void sent.push(op)).then(() => null) })
    queue.enqueue({ n: 1 })
    await vi.advanceTimersByTimeAsync(0)
    expect([sent, seen.queue]).toEqual([[], [{ n: 1 }]])
    await vi.advanceTimersByTimeAsync(2000)
    expect(saved).toEqual([{ n: 1 }])
    renew.mockRestore()
  })

  it('runs with an empty queue only when asked to, and renews the login as configured', async () => {
    const reads = { n: 0 }
    const quiet = make({ reread: () => Promise.resolve(void reads.n++) })
    await quiet.queue.flush()
    expect([reads.n, quiet.seen.flushing.length]).toEqual([0, 0])

    const eager = make({ reread: () => Promise.resolve(void reads.n++), runWhenEmpty: true })
    await eager.queue.flush()
    expect([reads.n, eager.seen.flushing]).toEqual([1, [true, false]])
    expect(getSessionCalls()).toBe(0)

    const always = make({ runWhenEmpty: true, renewLogin: 'always' })
    await always.queue.flush()
    expect(getSessionCalls()).toBe(1)
  })

  it('sends nothing while offline', async () => {
    setOnline(false, false)
    const sent: Op[] = []
    const { queue } = make({ send: (op) => Promise.resolve(void sent.push(op)).then(() => null) })
    queue.enqueue({ n: 1 })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(sent).toEqual([])
    expect(queue.current()).toEqual([{ n: 1 }])
  })
})
