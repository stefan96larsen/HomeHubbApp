// @vitest-environment happy-dom
// Characterisation tests of Opgaver's offline queue (docs/REFACTOR-PLAN.md step 2): they pin down how the queue
// behaves today, so moving it into a shared engine can't change it unnoticed.
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestRefresh } from '../../core/refresh'
import {
  NETWORK,
  calls,
  deferred,
  emit,
  fakeClient,
  getSessionCalls,
  reconnect,
  renewedBeforeFirstWrite,
  resetFake,
  resume,
  setOnline,
  subscriptions,
  writes,
  type Call,
  type Reply,
} from '../../test/fakeSupabase'
import type { TodoItem } from './todo'
import { useTodo } from './useTodo'

vi.mock('@supabase/supabase-js', async (original) => ({
  ...(await original<typeof import('@supabase/supabase-js')>()),
  createClient: () => fakeClient,
}))

const HH = 'h1'
const ME = 'u1'
/** Lets every pending promise and zero-delay timer run. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const isWrite = (c: Call) => c.action !== 'select'

async function mount() {
  const hook = renderHook(() => useTodo(HH, ME))
  await settle()
  return hook
}

const row = (id: string, name: string): TodoItem => ({
  id,
  household_id: HH,
  name,
  note: null,
  due_on: null,
  assignee_id: null,
  done: false,
  done_at: null,
  created_by: ME,
  created_at: '2026-03-01T10:00:00Z',
  updated_at: '2026-03-01T10:00:00Z',
})

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  setOnline(true, false)
  resetFake()
})
afterEach(() => {
  cleanup()
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  vi.useRealTimers()
})

describe('useTodo offline queue', () => {
  it('sends changes in the order they were made, one at a time', async () => {
    let inFlight = 0
    let most = 0
    resetFake(async (c) => {
      if (!isWrite(c)) return {}
      most = Math.max(most, ++inFlight)
      await Promise.resolve()
      inFlight--
      return {}
    })
    const { result } = await mount()
    act(() => {
      result.current.add('vask op')
      result.current.add('gå tur')
    })
    const first = result.current.items.find((i) => i.name === 'Vask op')!
    act(() => result.current.setDone(first.id, true))
    await wait(10)

    expect(writes().map((c) => `${c.action} ${(c.payload as { name?: string }).name ?? Object.keys(c.payload as object).join()}`)).toEqual([
      'insert Vask op',
      'insert Gå tur',
      'update done,done_at',
    ])
    const done = writes()[2].payload as Record<string, unknown>
    expect([done.done, typeof done.done_at]).toEqual([true, 'string'])
    expect(writes()[2].filters).toEqual([['id', 'eq', first.id]])
    expect(most).toBe(1)
    expect(result.current.pending).toBe(false)
  })

  it('backs off 2 s → 4 s → … → 30 s after a passing error, and starts at 2 s again after a success', async () => {
    let ok = false
    resetFake((c) => (isWrite(c) && !ok ? NETWORK : {}))
    const { result } = await mount()
    act(() => void result.current.add('a'))
    await settle()
    expect(writes()).toHaveLength(1)

    const tries: number[] = []
    for (const delay of [2000, 4000, 8000, 16000, 30000, 30000]) {
      await wait(delay - 1)
      tries.push(writes().length)
      await wait(1)
    }
    expect(tries).toEqual([1, 2, 3, 4, 5, 6])
    expect(writes()).toHaveLength(7)
    expect(result.current.pending).toBe(true)

    ok = true
    await wait(30000)
    expect(result.current.pending).toBe(false)

    ok = false
    act(() => void result.current.add('b'))
    await settle() // first try fails at once
    const before = writes().length
    await wait(1999)
    expect(writes()).toHaveLength(before)
    await wait(1)
    expect(writes()).toHaveLength(before + 1)
  })

  it('schedules nothing more once the page is gone', async () => {
    resetFake((c) => (isWrite(c) ? NETWORK : {}))
    const { result, unmount } = await mount()
    act(() => void result.current.add('a'))
    await settle()
    const sessions = getSessionCalls()
    unmount()
    await wait(120_000)
    expect(writes()).toHaveLength(1)
    expect(getSessionCalls()).toBe(sessions) // no retry timer left running
  })

  it('waits for the change being sent: a second change is sent after it, and pull to refresh waits for both', async () => {
    const held = deferred()
    let first = true
    resetFake((c) => {
      if (!isWrite(c)) return {}
      if (first) {
        first = false
        return held.promise
      }
      return {}
    })
    const { result } = await mount()
    act(() => void result.current.add('a'))
    act(() => void result.current.add('b'))
    let refreshed = false
    void requestRefresh().then(() => (refreshed = true))
    await settle()
    expect(writes()).toHaveLength(1)
    expect(refreshed).toBe(false)

    held.resolve({})
    await settle()
    expect(writes()).toHaveLength(2)
    expect(refreshed).toBe(true)
  })

  it('a change made while the list is read again after sending joins the same run', async () => {
    let held: ReturnType<typeof deferred> | null = null
    resetFake((c) => {
      if (isWrite(c)) return {}
      if (held) return held.promise
      return {}
    })
    const { result } = await mount()
    held = deferred()
    act(() => void result.current.add('a'))
    await settle()
    expect(writes()).toHaveLength(1) // sent; now reading the list again
    act(() => void result.current.add('b'))
    await settle()
    expect(writes()).toHaveLength(1)
    expect(result.current.pending).toBe(true)

    const reading = held
    held = null
    reading.resolve({})
    await settle()
    expect(writes()).toHaveLength(2) // sent by the same run: no timer, no new trigger
    expect(result.current.pending).toBe(false)
  })

  it('counts a change the server refuses for good, drops it and does not retry it', async () => {
    resetFake((c) => (isWrite(c) ? { error: { code: '42501', message: 'row-level security' } } : {}))
    const { result } = await mount()
    act(() => void result.current.add('a'))
    await settle()
    expect(result.current.dropped).toBe(1)
    expect(result.current.items).toEqual([])
    expect(result.current.pending).toBe(false)
    await wait(60_000)
    expect(writes()).toHaveLength(1)
  })

  it('counts an insert answered 23505 (sent before, answer lost) as saved', async () => {
    // The server already has the task (saved the first time): the read after sending finds it there.
    let saved: unknown[] = []
    resetFake((c) => {
      if (c.action !== 'insert') return { data: saved }
      saved = [{ ...row('x', 'A'), ...(c.payload as object) }]
      return { error: { code: '23505', message: 'duplicate key' } }
    })
    const { result } = await mount()
    act(() => void result.current.add('a'))
    await settle()
    expect(result.current.dropped).toBe(0)
    expect(result.current.items.map((i) => i.name)).toEqual(['A'])
    expect(result.current.pending).toBe(false)
  })

  it('renews the login before sending', async () => {
    const { result } = await mount()
    expect(getSessionCalls()).toBe(0) // nothing queued: no run at all
    act(() => void result.current.add('a'))
    await settle()
    expect(getSessionCalls()).toBe(1)
    expect(renewedBeforeFirstWrite()).toBe(true)
  })

  it('keeps changes made offline on the phone, and sends them when the signal returns', async () => {
    setOnline(false, false)
    const first = await mount()
    act(() => void first.result.current.add('a'))
    await settle()
    expect(writes()).toHaveLength(0)
    expect(first.result.current.pending).toBe(true)
    expect(first.result.current.offline).toBe(true)
    expect(JSON.parse(localStorage.getItem(`homehubb:todo-queue:${HH}`)!)).toHaveLength(1)
    first.unmount()

    const again = await mount()
    expect(again.result.current.items.map((i) => i.name)).toEqual(['A'])
    act(() => setOnline(true))
    await settle()
    expect(writes()).toHaveLength(1)
    expect(again.result.current.pending).toBe(false)
  })

  it('reads again when a live change arrives during a read, so an older answer is never shown', async () => {
    const reads: ReturnType<typeof deferred>[] = []
    resetFake((c) => {
      if (isWrite(c)) return {}
      const d = deferred()
      reads.push(d)
      return d.promise
    })
    const { result } = renderHook(() => useTodo(HH, ME))
    await settle()
    expect(reads).toHaveLength(1)
    act(() => emit('todo_items', 'INSERT', { new: row('t1', 'Ny') }))
    reads[0].resolve({ data: [] } satisfies Reply)
    await settle()
    expect(reads).toHaveLength(2) // the first answer may be older than the event: read again
    reads[1].resolve({ data: [row('t1', 'Ny')] })
    await settle()
    expect(result.current.items.map((i) => i.name)).toEqual(['Ny'])
    expect(calls().filter((c) => c.table === 'todo_items' && c.action === 'select')).toHaveLength(2)
  })
})

describe('useTodo: edges the shared engine must keep', () => {
  it('a send still on its way when the page closes schedules nothing after it fails', async () => {
    const held = deferred()
    resetFake((c) => (isWrite(c) ? held.promise : {}))
    const { result, unmount } = await mount()
    act(() => void result.current.add('a'))
    await settle()
    expect(writes()).toHaveLength(1)
    const before = calls().length
    const sessions = getSessionCalls()
    unmount()
    held.resolve(NETWORK)
    await wait(120_000)
    expect(calls()).toHaveLength(before)
    expect(getSessionCalls()).toBe(sessions) // no retry scheduled for the closed page
  })

  it('a saved change goes into the shown list at once, before the list is read again', async () => {
    let held: ReturnType<typeof deferred> | null = null
    resetFake((c) => (!isWrite(c) && held ? held.promise : {}))
    const { result } = await mount()
    held = deferred()
    act(() => void result.current.add('a'))
    await settle()
    expect(writes()).toHaveLength(1)
    // Sent and out of the queue, the read after it still on its way: the task must not vanish meanwhile.
    expect(JSON.parse(localStorage.getItem(`homehubb:todo-queue:${HH}`)!)).toEqual([])
    expect(result.current.items.map((i) => i.name)).toEqual(['A'])
  })

  it('coming back to the front sends what is queued first, then reads the list', async () => {
    setOnline(false, false)
    const { result } = await mount()
    act(() => void result.current.add('a'))
    await settle()
    setOnline(true, false)
    const before = calls().length
    act(() => resume())
    await settle()
    expect(
      calls()
        .slice(before)
        .map((c) => c.action),
    ).toEqual(['insert', 'select', 'select'])
  })

  it('reads the list again when realtime reconnects', async () => {
    await mount()
    const before = calls().length
    act(() => reconnect())
    await settle()
    expect(calls().slice(before)).toMatchObject([{ table: 'todo_items', action: 'select' }])
  })

  it('reads at most three times while live changes keep arriving, then keeps what is shown', async () => {
    const reads: ReturnType<typeof deferred>[] = []
    resetFake((c) => {
      if (isWrite(c)) return {}
      const d = deferred()
      reads.push(d)
      return d.promise
    })
    const { result } = renderHook(() => useTodo(HH, ME))
    await settle()
    for (let n = 0; n < 3; n++) {
      act(() => emit('todo_items', 'INSERT', { new: row(`t${n}`, `Ny ${n}`) }))
      reads[n].resolve({ data: [] })
      await settle()
    }
    expect(reads).toHaveLength(3)
    expect(result.current.items.map((i) => i.name)).toEqual(['Ny 0', 'Ny 1', 'Ny 2'])
  })

  it('a thrown network error is retried like a returned one', async () => {
    let ok = false
    resetFake((c) => {
      if (isWrite(c) && !ok) throw new TypeError('Load failed')
      return {}
    })
    const { result } = await mount()
    act(() => void result.current.add('a'))
    await settle()
    expect(result.current.pending).toBe(true)
    expect(result.current.dropped).toBe(0)
    ok = true
    await wait(2000)
    expect(writes()).toHaveLength(2)
    expect(result.current.pending).toBe(false)
  })
})

describe('useTodo: live changes and the kept copy', () => {
  it('listens to new and changed tasks of the family, and to every delete it cannot filter', () => {
    renderHook(() => useTodo(HH, ME))
    // One listener for every change of the family's tasks: a filtered listener never gets a delete, so it hears the
    // same new and changed tasks as the separate INSERT and UPDATE listeners before core/realtime.ts.
    expect(subscriptions().sort()).toEqual([`* todo_items household_id=eq.${HH}`, 'DELETE todo_items -'].sort())
  })

  it('shows a task added or changed on another phone, and drops one deleted there; a delete in another family changes nothing', async () => {
    resetFake((c) => (c.action === 'select' ? { data: [row('t1', 'Vask op')] } : {}))
    const { result } = await mount()
    act(() => emit('todo_items', 'INSERT', { new: row('t2', 'Gå tur') }))
    act(() => emit('todo_items', 'UPDATE', { new: { ...row('t1', 'Vask op'), done: true } }))
    expect(result.current.items.map((i) => [i.name, i.done])).toEqual([
      ['Vask op', true],
      ['Gå tur', false],
    ])
    act(() => emit('todo_items', 'DELETE', { old: { id: 'other-family' } }))
    expect(result.current.items).toHaveLength(2)
    act(() => emit('todo_items', 'DELETE', { old: { id: 't2' } }))
    expect(result.current.items.map((i) => i.name)).toEqual(['Vask op'])
  })

  it('keeps nothing on the phone before a read has worked, then keeps what was read', async () => {
    let ok = false
    resetFake((c) => (ok ? { data: [row('t1', 'Vask op')] } : c.action === 'select' ? NETWORK : {}))
    const { result } = await mount()
    expect(result.current.loaded).toBe(false)
    expect(localStorage.getItem(`homehubb:todo:${HH}`)).toBeNull()
    ok = true
    await act(() => requestRefresh())
    expect(result.current.loaded).toBe(true)
    expect((JSON.parse(localStorage.getItem(`homehubb:todo:${HH}`)!) as TodoItem[]).map((i) => i.name)).toEqual(['Vask op'])
  })

  it('shows the kept copy at once, and counts as loaded', () => {
    localStorage.setItem(`homehubb:todo:${HH}`, JSON.stringify([row('t1', 'Vask op')]))
    resetFake(() => NETWORK)
    const { result } = renderHook(() => useTodo(HH, ME))
    expect(result.current.loaded).toBe(true)
    expect(result.current.items.map((i) => i.name)).toEqual(['Vask op'])
  })

  it('does not read when the app goes to the background, and nothing once the page is gone', async () => {
    const { unmount } = await mount()
    const before = calls().length
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    act(() => resume())
    await settle()
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    expect(calls()).toHaveLength(before)
    unmount()
    expect(subscriptions()).toEqual([])
    act(() => resume())
    await act(() => requestRefresh())
    expect(calls()).toHaveLength(before)
  })
})
