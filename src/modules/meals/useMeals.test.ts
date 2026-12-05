// @vitest-environment happy-dom
// Characterisation tests of Madplan's data hook (docs/REFACTOR-PLAN.md step 4): what it listens to, when it reads,
// what it keeps on the phone, so moving its parts into core can't change them unnoticed.
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestRefresh } from '../../core/refresh'
import {
  NETWORK,
  calls,
  emit,
  fakeClient,
  reconnect,
  resetFake,
  resume,
  setOnline,
  subscriptions,
  type Call,
  type Reply,
} from '../../test/fakeSupabase'
import type { Dish, PlanRow } from './types'
import { useMeals } from './useMeals'

vi.mock('@supabase/supabase-js', async (original) => ({
  ...(await original<typeof import('@supabase/supabase-js')>()),
  createClient: () => fakeClient,
}))

const HH = 'h1'
const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const reads = (table: string) => calls().filter((c) => c.table === table && c.action === 'select')
const READ_ALL = ['meals_dishes', 'meals_plan', 'meals_staples', 'shopping_items']
const counts = () => READ_ALL.map((t) => reads(t).length)
const kept = <T>(key: string) => JSON.parse(localStorage.getItem(`homehubb:${key}:${HH}`) ?? 'null') as T

const dish = (id: string, name: string): Dish => ({
  id,
  household_id: HH,
  name,
  use_count: 1,
  servings: 4,
  source_url: null,
  steps: [],
  ingredients: [
    { id: `${id}-2`, position: 2, name: 'Løg', quantity: null, note: null },
    { id: `${id}-1`, position: 1, name: 'Pasta', quantity: null, note: null },
  ],
})
const planRow = (id: string, dish_id: string): PlanRow => ({ id, household_id: HH, day: '2026-03-12', dish_id, contributions: [] })

function server(rows: Partial<Record<string, unknown[]>>, fail: string[] = []) {
  return (c: Call): Reply => {
    if (fail.includes(c.table)) return NETWORK
    if (c.action !== 'select') return {}
    return { data: rows[c.table] ?? [] }
  }
}

/** Mounts the hook and lets it connect, as Realtime does at once (the first read comes from SUBSCRIBED). */
async function mount() {
  const hook = renderHook(() => useMeals(HH, 'u1'))
  act(() => reconnect())
  await settle()
  return hook
}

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

describe('useMeals', () => {
  it('listens to its tables, filtered by household, and to every delete it cannot filter', () => {
    renderHook(() => useMeals(HH, 'u1'))
    // The order they are registered in doesn't matter (each event belongs to one table).
    expect(subscriptions().sort()).toEqual(
      [
        `* meals_plan household_id=eq.${HH}`,
        `* meals_dishes household_id=eq.${HH}`,
        'DELETE meals_dishes -',
        'DELETE meals_plan -',
        `* shopping_items household_id=eq.${HH}`,
        'DELETE shopping_items -',
      ].sort(),
    )
  })

  it('reads when realtime connects (not before), and keeps what it read on the phone', async () => {
    resetFake(
      server({
        meals_dishes: [{ ...dish('d1', 'Lasagne'), servings: undefined, steps: undefined }],
        meals_plan: [planRow('p1', 'd1')],
        meals_staples: [{ name_key: 'salt', at_home: true }],
        shopping_items: [{ id: 's1', name: 'Pasta', meal_tag: 'd1' }],
      }),
    )
    const { result } = renderHook(() => useMeals(HH, 'u1'))
    await settle()
    expect(counts()).toEqual([0, 0, 0, 0])
    expect(result.current.loaded).toBe(false)
    act(() => reconnect())
    await settle()
    expect(counts()).toEqual([1, 1, 1, 1])
    expect(result.current.loaded).toBe(true)
    expect(result.current.dishes[0].ingredients.map((i) => i.position)).toEqual([1, 2])
    expect([result.current.dishes[0].servings, result.current.dishes[0].steps]).toEqual([null, []])
    expect(result.current.plan.map((p) => p.id)).toEqual(['p1'])
    expect(result.current.staples).toEqual({ salt: true })
    expect(kept<Dish[]>('dishes').map((d) => d.id)).toEqual(['d1'])
    expect(kept<PlanRow[]>('plan').map((p) => p.id)).toEqual(['p1'])
    expect(kept('staples')).toEqual({ salt: true })
    expect(kept('meal-rows')).toEqual([{ id: 's1', name: 'Pasta', meal_tag: 'd1' }])
  })

  it('shows the kept copy at once, filling in what dishes kept by an older app lack; loaded when dishes were kept', () => {
    const old = { ...dish('d1', 'Lasagne') } as Partial<Dish>
    delete old.servings
    delete old.source_url
    delete old.steps
    localStorage.setItem(`homehubb:dishes:${HH}`, JSON.stringify([old]))
    localStorage.setItem(`homehubb:plan:${HH}`, JSON.stringify([planRow('p1', 'd1')]))
    const { result } = renderHook(() => useMeals(HH, 'u1'))
    expect(result.current.loaded).toBe(true)
    expect(result.current.dishes.map((d) => [d.servings, d.source_url, d.steps])).toEqual([[null, null, []]])
    expect(result.current.plan.map((p) => p.id)).toEqual(['p1'])
  })

  it('without a kept copy it is not loaded, and keeps the empty start on the phone', async () => {
    resetFake(() => NETWORK)
    const { result } = await mount()
    expect(result.current.loaded).toBe(false)
    expect([kept('dishes'), kept('plan'), kept('staples'), kept('meal-rows')]).toEqual([[], [], {}, []])
  })

  it('a table that fails to load keeps what is shown for it; the others still update', async () => {
    localStorage.setItem(`homehubb:plan:${HH}`, JSON.stringify([planRow('p1', 'd1')]))
    resetFake(server({ meals_dishes: [dish('d2', 'Suppe')] }, ['meals_plan']))
    const { result } = await mount()
    expect(result.current.plan.map((p) => p.id)).toEqual(['p1'])
    expect(result.current.dishes.map((d) => d.id)).toEqual(['d2'])
  })

  it('reads everything again on a plan or dish change, and on a delete of a plan or dish it shows', async () => {
    resetFake(server({ meals_dishes: [dish('d1', 'Lasagne')], meals_plan: [planRow('p1', 'd1')] }))
    await mount()
    act(() => emit('meals_plan', 'INSERT', { new: planRow('p2', 'd1') }))
    await settle()
    act(() => emit('meals_dishes', 'UPDATE', { new: dish('d1', 'Lasagne') }))
    await settle()
    expect(reads('meals_dishes')).toHaveLength(3)
    act(() => emit('meals_dishes', 'DELETE', { old: { id: 'other-family' } }))
    act(() => emit('meals_plan', 'DELETE', { old: { id: 'other-family' } }))
    await settle()
    expect(reads('meals_dishes')).toHaveLength(3)
    act(() => emit('meals_plan', 'DELETE', { old: { id: 'p1' } }))
    await settle()
    act(() => emit('meals_dishes', 'DELETE', { old: { id: 'd1' } }))
    await settle()
    expect(reads('meals_dishes')).toHaveLength(5)
  })

  it('reads what the plans have on the list 0.8 s after the list changes, once for a burst', async () => {
    resetFake(server({ shopping_items: [{ id: 's1', name: 'Pasta', meal_tag: 'd1' }] }))
    await mount()
    const before = reads('shopping_items').length
    act(() => emit('shopping_items', 'UPDATE', { new: {} }))
    await wait(500)
    act(() => emit('shopping_items', 'INSERT', { new: {} }))
    await wait(799)
    expect(reads('shopping_items')).toHaveLength(before)
    await wait(1)
    expect(reads('shopping_items')).toHaveLength(before + 1)
    expect(reads('meals_dishes')).toHaveLength(1) // only the list rows, not everything
    act(() => emit('shopping_items', 'DELETE', { old: { id: 'not-ours' } }))
    await wait(1000)
    expect(reads('shopping_items')).toHaveLength(before + 1)
    act(() => emit('shopping_items', 'DELETE', { old: { id: 's1' } }))
    await wait(800)
    expect(reads('shopping_items')).toHaveLength(before + 2)
  })

  it('reads again on resume and on pull to refresh, not in the background', async () => {
    await mount()
    act(() => resume())
    await settle()
    await act(() => requestRefresh())
    expect(counts()).toEqual([3, 3, 3, 3])
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    act(() => resume())
    await settle()
    expect(counts()).toEqual([3, 3, 3, 3])
  })

  it('once the page is gone: the channel is closed, and nothing reads, not even a list read already waiting', async () => {
    const { unmount } = await mount()
    act(() => emit('shopping_items', 'UPDATE', { new: {} }))
    unmount()
    expect(subscriptions()).toEqual([])
    act(() => resume())
    await act(() => requestRefresh())
    await wait(2000)
    expect(counts()).toEqual([1, 1, 1, 1])
  })
})
