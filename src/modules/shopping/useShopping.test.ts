// @vitest-environment happy-dom
// Characterisation tests of Liste's offline queue (docs/REFACTOR-PLAN.md step 2): they pin down how the queue
// behaves today, including where it differs from Opgaver's, so moving it into a shared engine can't change it unnoticed.
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestRefresh } from '../../core/refresh'
import type { ShoppingItem } from '../../core/types'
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
} from '../../test/fakeSupabase'
import { useShopping } from './useShopping'

vi.mock('@supabase/supabase-js', async (original) => ({
  ...(await original<typeof import('@supabase/supabase-js')>()),
  createClient: () => fakeClient,
}))

const HH = 'h1'
const ME = 'u1'
const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const isWrite = (c: Call) => c.action !== 'select'
const TABLES = ['shopping_items', 'categories', 'item_history', 'stores', 'favorites', 'item_defaults']

async function mount() {
  const hook = renderHook(() => useShopping(HH, ME))
  await settle()
  return hook
}

const row = (id: string, name: string, extra: Partial<ShoppingItem> = {}): ShoppingItem => ({
  id,
  household_id: HH,
  name,
  quantity: null,
  note: null,
  category_id: null,
  store_id: null,
  added_by: ME,
  checked: false,
  checked_by: null,
  checked_at: null,
  created_at: '2026-03-01T10:00:00Z',
  updated_at: '2026-03-01T10:00:00Z',
  ...extra,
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

describe('useShopping offline queue', () => {
  it('sends changes in order, one at a time: inserts as upsert-ignore-duplicates, updates without server-owned fields', async () => {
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
    act(() => void result.current.addItem({ name: 'mælk', quantity: '2 l', category_id: null }))
    act(() => void result.current.addItem({ name: 'brød', category_id: null }))
    const milk = result.current.items.find((i) => i.name === 'Mælk')!
    act(() => result.current.toggleItem(milk))
    await wait(10)

    const sent = writes()
    expect(sent.map((c) => `${c.action} ${c.table}`)).toEqual(['upsert shopping_items', 'upsert shopping_items', 'update shopping_items'])
    expect(sent[0].options).toEqual({ onConflict: 'id', ignoreDuplicates: true })
    expect(sent[0].payload).not.toHaveProperty('created_at')
    expect(sent[0].payload).not.toHaveProperty('updated_at')
    expect(sent[0].payload).toMatchObject({ id: milk.id, name: 'Mælk', quantity: '2 l', household_id: HH, added_by: ME })
    const tick = sent[2].payload as Record<string, unknown>
    expect(Object.keys(tick)).toEqual(['checked', 'checked_by', 'checked_at'])
    expect([tick.checked, tick.checked_by, typeof tick.checked_at]).toEqual([true, ME, 'string'])
    expect(sent[2].filters).toEqual([['id', 'eq', milk.id]])
    expect(most).toBe(1)
    expect(result.current.syncState).toBe('synced')
  })

  it('adding an item already on the list never adds it twice: it updates the open row, else puts a bought one back', async () => {
    resetFake((c) =>
      c.table === 'shopping_items' && c.action === 'select'
        ? { data: [row('b1', 'Mælk', { checked: true }), row('o1', 'mælk'), row('o2', 'Mælk'), row('b2', 'Æg', { checked: true })] }
        : {},
    )
    const { result } = await mount()
    act(() => void result.current.addItem({ name: ' MÆLK ', quantity: '2', category_id: null }))
    act(() => void result.current.addItem({ name: 'æg', category_id: null }))
    await wait(10)
    const sent = writes()
    expect(sent.map((c) => [c.action, c.filters])).toEqual([
      ['update', [['id', 'eq', 'o1']]],
      ['update', [['id', 'eq', 'b2']]],
    ])
    expect(sent[0].payload).toEqual({ quantity: '2' })
    expect(sent[1].payload).toMatchObject({ checked: false })
  })

  it('backs off 2 s → 4 s → … → 30 s after a passing error, and starts at 2 s again after a success', async () => {
    let ok = false
    resetFake((c) => (isWrite(c) && !ok ? NETWORK : {}))
    const { result } = await mount()
    act(() => void result.current.addItem({ name: 'a', category_id: null }))
    await settle()
    expect(writes()).toHaveLength(1)

    const tries: number[] = []
    for (const delay of [2000, 4000, 8000, 16000, 30000, 30000]) {
      await wait(delay - 1)
      tries.push(writes().length)
      await wait(1)
    }
    expect(tries).toEqual([1, 2, 3, 4, 5, 6])
    expect(result.current.pendingCount).toBe(1)

    ok = true
    await wait(30000)
    expect(result.current.pendingCount).toBe(0)

    ok = false
    act(() => void result.current.addItem({ name: 'b', category_id: null }))
    await settle()
    const before = writes().length
    await wait(1999)
    expect(writes()).toHaveLength(before)
    await wait(1)
    expect(writes()).toHaveLength(before + 1)
  })

  it('schedules nothing more once the page is gone', async () => {
    resetFake((c) => (isWrite(c) ? NETWORK : {}))
    const { result, unmount } = await mount()
    act(() => void result.current.addItem({ name: 'a', category_id: null }))
    await settle()
    const sessions = getSessionCalls()
    unmount()
    await wait(120_000)
    expect(writes()).toHaveLength(1)
    expect(getSessionCalls()).toBe(sessions) // no retry timer left running
  })

  it('a change made while the list is read again after sending joins the same run', async () => {
    let held: ReturnType<typeof deferred> | null = null
    resetFake((c) => {
      if (isWrite(c)) return {}
      if (held && c.table === 'shopping_items') return held.promise
      return {}
    })
    const { result } = await mount()
    held = deferred()
    act(() => void result.current.addItem({ name: 'a', category_id: null }))
    await settle()
    expect(writes()).toHaveLength(1)
    act(() => void result.current.addItem({ name: 'b', category_id: null }))
    await settle()
    expect(writes()).toHaveLength(1)
    expect(result.current.syncState).toBe('syncing')

    const reading = held
    held = null
    reading.resolve({})
    await settle()
    expect(writes()).toHaveLength(2)
    expect(result.current.syncState).toBe('synced')
  })

  it('pull to refresh with nothing queued still runs a sync: it reads all six tables again and shows "syncing" meanwhile', async () => {
    let held: ReturnType<typeof deferred> | null = null
    resetFake((c) => (held && c.table === 'shopping_items' ? held.promise : {}))
    const { result } = await mount()
    const before = calls().length
    held = deferred()
    let refreshed = false
    void requestRefresh().then(() => (refreshed = true))
    await settle()
    expect(result.current.syncState).toBe('syncing')
    expect(getSessionCalls()).toBe(0) // the login is only renewed when something is queued
    const reading = held
    held = null
    reading.resolve({})
    await settle()
    expect(refreshed).toBe(true)
    expect(result.current.syncState).toBe('synced')
    // One read by the sync run, one by the refresh itself after it.
    const tables = calls()
      .slice(before)
      .map((c) => c.table)
    expect(TABLES.every((t) => tables.filter((x) => x === t).length === 2)).toBe(true)
  })

  it('renews the login before sending queued changes', async () => {
    const { result } = await mount()
    act(() => void result.current.addItem({ name: 'a', category_id: null }))
    await settle()
    expect(getSessionCalls()).toBe(1)
    expect(renewedBeforeFirstWrite()).toBe(true)
  })

  it('keeps the item when its store was deleted on another phone (23503): sent again without the store', async () => {
    let first = true
    resetFake((c) => {
      if (c.action !== 'update') return {}
      if (first) {
        first = false
        return { error: { code: '23503', message: 'violates foreign key constraint "shopping_items_store_fk"' } }
      }
      return {}
    })
    const { result } = await mount()
    act(() => result.current.updateItem('i1', { store_id: 's1', note: 'øko' }))
    await settle()
    expect(writes().map((c) => c.payload)).toEqual([
      { store_id: 's1', note: 'øko' },
      { store_id: null, note: 'øko' },
    ])
    expect(result.current.dropped).toBe(0)
  })

  it('counts a change the server refuses for good, drops it and does not retry it', async () => {
    resetFake((c) => (isWrite(c) ? { error: { code: '42501', message: 'row-level security' } } : {}))
    const { result } = await mount()
    act(() => void result.current.addItem({ name: 'a', category_id: null }))
    await settle()
    expect(result.current.dropped).toBe(1)
    expect(result.current.items).toEqual([])
    expect(result.current.pendingCount).toBe(0)
    await wait(60_000)
    expect(writes()).toHaveLength(1)
  })

  it('keeps changes made offline on the phone, and sends them when the signal returns', async () => {
    setOnline(false, false)
    const first = await mount()
    act(() => void first.result.current.addItem({ name: 'a', category_id: null }))
    await settle()
    expect(writes()).toHaveLength(0)
    expect(first.result.current.syncState).toBe('offline')
    expect(first.result.current.pendingIds.size).toBe(1)
    expect(JSON.parse(localStorage.getItem(`homehubb:queue:${HH}`)!)).toHaveLength(1)
    first.unmount()

    const again = await mount()
    expect(again.result.current.items.map((i) => i.name)).toEqual(['A'])
    act(() => setOnline(true))
    await settle()
    expect(writes()).toHaveLength(1)
    expect(again.result.current.syncState).toBe('synced')
  })

  it('a live change that arrives during a read is put back on top of the (older) answer', async () => {
    let holding = false
    const reads: ReturnType<typeof deferred>[] = []
    resetFake((c) => {
      if (c.table !== 'shopping_items' || !holding) return {}
      const d = deferred()
      reads.push(d)
      return d.promise
    })
    const { result } = await mount()
    holding = true
    void requestRefresh()
    await settle()
    expect(reads).toHaveLength(1)
    // Saved on another phone while this read is on its way: the answer won't have it, the live event does.
    const cheese = row('r1', 'Ost')
    act(() => emit('shopping_items', 'INSERT', { new: cheese }))
    expect(result.current.items.map((i) => i.name)).toEqual(['Ost'])
    reads[0].resolve({ data: [] })
    await settle()
    expect(result.current.items.map((i) => i.name)).toEqual(['Ost']) // not overwritten by the older answer
    reads[1]?.resolve({ data: [cheese] })
    await settle()
    expect(result.current.items.map((i) => i.name)).toEqual(['Ost'])
  })
})

describe('useShopping: edges the shared engine must keep', () => {
  it('a send still on its way when the page closes schedules nothing after it fails', async () => {
    const held = deferred()
    resetFake((c) => (isWrite(c) ? held.promise : {}))
    const { result, unmount } = await mount()
    act(() => void result.current.addItem({ name: 'a', category_id: null }))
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
    resetFake((c) => (c.table === 'shopping_items' && !isWrite(c) && held ? held.promise : {}))
    const { result } = await mount()
    held = deferred()
    act(() => void result.current.addItem({ name: 'a', category_id: null }))
    await settle()
    expect(writes()).toHaveLength(1)
    // Sent and out of the queue, the read after it still on its way: the item must not vanish meanwhile.
    expect(JSON.parse(localStorage.getItem(`homehubb:queue:${HH}`)!)).toEqual([])
    expect(result.current.pendingCount).toBe(0)
    expect(result.current.items.map((i) => i.name)).toEqual(['A'])
  })

  it('coming back to the front sends what is queued first, then reads the list', async () => {
    setOnline(false, false)
    const { result } = await mount()
    act(() => void result.current.addItem({ name: 'a', category_id: null }))
    await settle()
    setOnline(true, false)
    const before = calls().length
    act(() => resume())
    await settle()
    const after = calls().slice(before)
    expect(after[0]).toMatchObject({ action: 'upsert', table: 'shopping_items' })
    expect(after.slice(1).every((c) => c.action === 'select')).toBe(true)
    expect(after.filter((c) => c.table === 'shopping_items')).toHaveLength(3) // write, the run's read, the resume's read
  })

  it('reads everything again when realtime reconnects', async () => {
    await mount()
    const before = calls().length
    act(() => reconnect())
    await settle()
    expect(
      calls()
        .slice(before)
        .map((c) => c.table)
        .sort(),
    ).toEqual([...TABLES].sort())
  })

  it('reads everything again when another phone changes a category, store, favourite or default amount', async () => {
    await mount()
    for (const table of ['categories', 'stores', 'favorites', 'item_defaults']) {
      const before = calls().length
      act(() => emit(table, 'UPDATE', { new: {} }))
      await settle()
      expect(
        calls()
          .slice(before)
          .map((c) => c.table)
          .sort(),
      ).toEqual([...TABLES].sort())
    }
  })
})

describe('useShopping: changed on purpose by the shared queue (docs/REFACTOR-PLAN.md step 3)', () => {
  it('a thrown network error is kept and retried (before: the run failed and nothing retried it until the next trigger)', async () => {
    let fail = true
    resetFake((c) => {
      if (isWrite(c) && fail) throw new TypeError('Load failed')
      return {}
    })
    const { result } = await mount()
    act(() => void result.current.addItem({ name: 'a', category_id: null }))
    await settle()
    expect(result.current.pendingCount).toBe(1)
    expect(result.current.dropped).toBe(0)
    fail = false
    await wait(2000)
    expect(writes()).toHaveLength(2)
    expect(result.current.pendingCount).toBe(0)
  })
})

describe('useShopping: live changes and the kept copy', () => {
  it('listens to the list and its settings, filtered by household, and to every list delete it cannot filter', () => {
    renderHook(() => useShopping(HH, ME))
    expect(subscriptions().sort()).toEqual(
      [
        `* shopping_items household_id=eq.${HH}`,
        'DELETE shopping_items -',
        `* categories household_id=eq.${HH}`,
        `* stores household_id=eq.${HH}`,
        `* favorites household_id=eq.${HH}`,
        `* item_defaults household_id=eq.${HH}`,
      ].sort(),
    )
  })

  it('shows an item added or changed on another phone and drops one deleted there; a delete in another family changes nothing', async () => {
    resetFake((c) => (c.table === 'shopping_items' && c.action === 'select' ? { data: [row('r1', 'Mælk')] } : {}))
    const { result } = await mount()
    act(() => emit('shopping_items', 'INSERT', { new: row('r2', 'Brød') }))
    act(() => emit('shopping_items', 'UPDATE', { new: row('r1', 'Mælk', { checked: true }) }))
    expect(result.current.items.map((i) => [i.name, i.checked])).toEqual([
      ['Mælk', true],
      ['Brød', false],
    ])
    act(() => emit('shopping_items', 'DELETE', { old: { id: 'other-family' } }))
    expect(result.current.items).toHaveLength(2)
    act(() => emit('shopping_items', 'DELETE', { old: { id: 'r2' } }))
    expect(result.current.items.map((i) => i.name)).toEqual(['Mælk'])
  })

  it('a delete that arrives during a read is put back on top of the (older) answer', async () => {
    let holding = false
    const reads: ReturnType<typeof deferred>[] = []
    resetFake((c) => {
      if (c.table !== 'shopping_items' || c.action !== 'select') return {}
      if (!holding) return { data: [row('r1', 'Mælk')] }
      const d = deferred()
      reads.push(d)
      return d.promise
    })
    const { result } = await mount()
    holding = true
    void requestRefresh()
    await settle()
    act(() => emit('shopping_items', 'DELETE', { old: { id: 'r1' } }))
    reads[0].resolve({ data: [row('r1', 'Mælk')] }) // read before the delete: still has the row
    await settle()
    expect(result.current.items).toEqual([])
    reads[1]?.resolve({ data: [] })
    await settle()
    expect(result.current.items).toEqual([])
  })

  it('keeps the list on the phone only once a read has worked; the settings always', async () => {
    let ok = false
    resetFake((c) => {
      if (c.action !== 'select') return {}
      if (c.table === 'shopping_items' && !ok) return NETWORK
      return { data: c.table === 'shopping_items' ? [row('r1', 'Mælk')] : [] }
    })
    const { result } = await mount()
    expect(result.current.loaded).toBe(false)
    expect(localStorage.getItem(`homehubb:items:${HH}`)).toBeNull()
    for (const k of ['categories', 'history', 'stores', 'favorites', 'defaults'])
      expect([k, localStorage.getItem(`homehubb:${k}:${HH}`)]).toEqual([k, '[]'])
    ok = true
    await act(() => requestRefresh())
    expect(result.current.loaded).toBe(true)
    expect((JSON.parse(localStorage.getItem(`homehubb:items:${HH}`)!) as ShoppingItem[]).map((i) => i.name)).toEqual(['Mælk'])
  })

  it('shows the kept copy at once, and counts as loaded', () => {
    localStorage.setItem(`homehubb:items:${HH}`, JSON.stringify([row('r1', 'Mælk')]))
    localStorage.setItem(
      `homehubb:stores:${HH}`,
      JSON.stringify([{ id: 's1', household_id: HH, name: 'Butik', category_order: [], sort_order: 1 }]),
    )
    resetFake(() => NETWORK)
    const { result } = renderHook(() => useShopping(HH, ME))
    expect(result.current.loaded).toBe(true)
    expect(result.current.items.map((i) => i.name)).toEqual(['Mælk'])
    expect(result.current.stores.map((s) => s.name)).toEqual(['Butik'])
  })

  it('without a family: no channel, no reads, never "Gemmer…"', async () => {
    const shown: string[] = []
    renderHook(() => {
      const hook = useShopping(null, ME)
      shown.push(hook.syncState)
      return hook
    })
    await settle()
    act(() => resume())
    await settle()
    await act(() => requestRefresh())
    expect(subscriptions()).toEqual([])
    expect(calls()).toEqual([])
    expect(shown).not.toContain('syncing')
  })

  it('does not read when the app goes to the background, and nothing once the page is gone', async () => {
    const { unmount } = await mount()
    const before = calls().length
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    act(() => resume())
    await settle()
    expect(calls()).toHaveLength(before)
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    unmount()
    expect(subscriptions()).toEqual([])
    act(() => resume())
    await act(() => requestRefresh())
    expect(calls()).toHaveLength(before)
  })
})
