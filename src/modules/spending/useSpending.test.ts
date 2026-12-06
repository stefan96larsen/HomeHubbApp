// @vitest-environment happy-dom
// Characterisation tests of Forbrug's data hooks (docs/REFACTOR-PLAN.md step 4): when they read, what they keep on
// the phone and when, so moving their parts into core can't change them unnoticed.
import { act, cleanup, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestRefresh } from '../../core/refresh'
import type { Category, Store } from '../../core/types'
import { NETWORK, calls, fakeClient, resetFake, resume, setOnline, type Call, type Reply } from '../../test/fakeSupabase'
import { PageActive } from '../../ui'
import type { PaymentCard, SpendingLine, SpendingReceipt } from './types'
import { useListKeys } from './useListKeys'
import { useSpending } from './useSpending'

vi.mock('@supabase/supabase-js', async (original) => ({
  ...(await original<typeof import('@supabase/supabase-js')>()),
  createClient: () => fakeClient,
}))

const HH = 'h1'
const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
const TABLES = ['spending_receipts', 'categories', 'stores', 'payment_cards']
const reads = (table = 'spending_receipts') => calls().filter((c) => c.table === table && c.action === 'select')
const kept = <T>(key: string) => JSON.parse(localStorage.getItem(`homehubb:${key}:${HH}`) ?? 'null') as T

const line = (id: string, position: number): SpendingLine => ({
  id,
  receipt_id: 'r1',
  position,
  name: `Vare ${position}`,
  raw_text: `VARE ${position} 10,00`,
  quantity: null,
  unit: null,
  amount_ore: 1000,
  category_id: null,
})

const receipt = (id: string, bought_on: string, lines: SpendingLine[] = []): SpendingReceipt => ({
  id,
  household_id: HH,
  store_id: null,
  store_name: 'Butik',
  bought_on,
  total_ore: 1000,
  created_at: `${bought_on}T10:00:00Z`,
  photo_paths: [],
  card_id: null,
  lines,
})

const category: Category = { id: 'c1', household_id: HH, name: 'Frugt', emoji: '', sort_order: 1 }
const store: Store = { id: 's1', household_id: HH, name: 'Butik', category_order: [], sort_order: 1 }
const card: PaymentCard = { id: 'k1', household_id: HH, name: 'Fælles', is_default: true, sort_order: 1 }

/** Answers each table's read with its rows (photo storage: empty). */
function server(rows: Partial<Record<string, unknown[]>>, fail: string[] = []) {
  return (c: Call): Reply => {
    if (fail.includes(c.table)) return NETWORK
    if (c.action !== 'select') return {}
    return { data: rows[c.table] ?? [] }
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-03-11T12:00:00Z'))
  localStorage.clear()
  setOnline(true, false)
  resetFake()
})
afterEach(() => {
  cleanup()
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  vi.useRealTimers()
})

describe('useSpending', () => {
  it('reads receipts, categories, stores and cards on mount, and keeps them on the phone', async () => {
    resetFake(
      server({
        spending_receipts: [
          receipt('r1', '2026-03-01', [line('l2', 2), line('l1', 1)]),
          receipt('r2', '2025-02-10'), // 394 days back: kept
          receipt('r0', '2025-01-30'), // 405 days back: past the 400 the copy keeps
        ],
        categories: [category],
        stores: [store],
        payment_cards: [card],
      }),
    )
    const { result } = renderHook(() => useSpending(HH))
    expect(result.current.loaded).toBe(false)
    await settle()
    expect(TABLES.map((t) => reads(t).length)).toEqual([1, 1, 1, 1])
    expect(result.current.loaded).toBe(true)
    expect(result.current.receipts.map((r) => r.id)).toEqual(['r1', 'r2', 'r0'])
    expect(result.current.receipts[0].lines.map((l) => l.position)).toEqual([1, 2])
    expect([result.current.categories, result.current.stores, result.current.cards]).toEqual([[category], [store], [card]])
    // The kept copy: about 13 months, without the raw printed text.
    const copy = kept<SpendingReceipt[]>('receipts')
    expect(copy.map((r) => r.id)).toEqual(['r1', 'r2'])
    expect(copy[0].lines.map((l) => l.raw_text)).toEqual([null, null])
    expect(result.current.receipts[0].lines[0].raw_text).toBe('VARE 1 10,00') // only the copy loses it
    // Categories and stores in the copy Liste shares (core/catalog).
    expect([kept('categories'), kept('stores'), kept('spending-cards')]).toEqual([[category], [store], [card]])
  })

  it("shows the categories and stores Liste kept, or else Forbrug's own copy from an older app, moved to the shared one", async () => {
    const other: Category = { ...category, id: 'c2', name: 'Brød' }
    localStorage.setItem(`homehubb:categories:${HH}`, JSON.stringify([category]))
    localStorage.setItem(`homehubb:spending-categories:${HH}`, JSON.stringify([other]))
    localStorage.setItem(`homehubb:spending-stores:${HH}`, JSON.stringify([store]))
    resetFake(() => NETWORK)
    const { result } = renderHook(() => useSpending(HH))
    expect([result.current.categories, result.current.stores]).toEqual([[category], [store]])
    await settle()
    expect([kept('categories'), kept('stores')]).toEqual([[category], [store]])
    expect([kept('spending-categories'), kept('spending-stores')]).toEqual([null, null])
  })

  it("keeps Forbrug's old copy if the phone refuses to save the shared one", async () => {
    localStorage.setItem(`homehubb:spending-stores:${HH}`, JSON.stringify([store]))
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    resetFake(() => NETWORK)
    const { result } = renderHook(() => useSpending(HH))
    await settle()
    setItem.mockRestore()
    expect(result.current.stores).toEqual([store])
    expect(kept('spending-stores')).toEqual([store])
  })

  it('shows the kept copy at once, filling in what receipts kept by an older app lack', () => {
    const old = { ...receipt('r1', '2026-03-01') } as Partial<SpendingReceipt>
    delete old.photo_paths
    delete old.card_id
    localStorage.setItem(`homehubb:receipts:${HH}`, JSON.stringify([old]))
    localStorage.setItem(`homehubb:spending-cards:${HH}`, JSON.stringify([card]))
    resetFake(() => NETWORK)
    const { result } = renderHook(() => useSpending(HH))
    expect(result.current.loaded).toBe(true)
    expect(result.current.receipts.map((r) => [r.id, r.photo_paths, r.card_id])).toEqual([['r1', [], null]])
    expect(result.current.cards).toEqual([card])
  })

  it('today: a first start without signal keeps an empty list of receipts (known bug, see REFACTOR-PLAN)', async () => {
    resetFake(() => NETWORK)
    const { result } = renderHook(() => useSpending(HH))
    await settle()
    expect(result.current.loaded).toBe(false)
    expect(kept('receipts')).toEqual([])
  })

  it('a table that fails to load keeps what is shown for it; the others still update', async () => {
    localStorage.setItem(`homehubb:categories:${HH}`, JSON.stringify([category]))
    resetFake(server({ spending_receipts: [receipt('r1', '2026-03-01')], categories: [] }, ['categories']))
    const { result } = renderHook(() => useSpending(HH))
    await settle()
    expect(result.current.categories).toEqual([category])
    expect(result.current.receipts.map((r) => r.id)).toEqual(['r1'])
    expect(kept('categories')).toEqual([category])
  })

  it('reads again on resume, on pull to refresh and when swiped back to; not in the background or once gone', async () => {
    let active = true
    const wrapper = ({ children }: { children: ReactNode }) => createElement(PageActive.Provider, { value: active }, children)
    const { rerender, unmount } = renderHook(() => useSpending(HH), { wrapper })
    await settle()
    act(() => resume())
    await settle()
    expect(reads()).toHaveLength(2)
    await act(() => requestRefresh())
    expect(reads()).toHaveLength(3)
    active = false
    rerender()
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    act(() => resume())
    await settle()
    expect(reads()).toHaveLength(3)
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    active = true
    rerender()
    await settle()
    expect(reads()).toHaveLength(4)
    unmount()
    act(() => resume())
    await act(() => requestRefresh())
    expect(reads()).toHaveLength(4)
  })

  it('sweeps the photo folder once, after the first good read', async () => {
    resetFake(server({}, ['spending_receipts']))
    renderHook(() => useSpending(HH))
    await settle()
    expect(reads('storage:receipt-photos')).toHaveLength(0)
    resetFake(server({}))
    await act(() => requestRefresh())
    await act(() => requestRefresh())
    expect(reads('storage:receipt-photos')).toHaveLength(1)
  })

  it('moves an item to another category in one update, shown at once; a refused one is read again', async () => {
    const r2 = { ...receipt('r2', '2026-03-02', [{ ...line('l3', 1), receipt_id: 'r2' }]) }
    resetFake(server({ spending_receipts: [receipt('r1', '2026-03-01', [line('l1', 1), line('l2', 2)]), r2] }))
    const { result } = renderHook(() => useSpending(HH))
    await settle()
    const [l1] = result.current.receipts[0].lines
    const l3 = result.current.receipts[1].lines[0]
    let err: string | null = 'not run'
    await act(async () => {
      err = await result.current.moveLines([l1, l3], 'c1')
    })
    expect(err).toBeNull()
    const updates = calls().filter((c) => c.action === 'update')
    expect(updates).toEqual([
      {
        table: 'spending_lines',
        action: 'update',
        payload: { category_id: 'c1' },
        filters: [['id', 'in', ['l1', 'l3']]],
        options: undefined,
      },
    ])
    expect(result.current.receipts.flatMap((r) => r.lines.map((l) => [l.id, l.category_id]))).toEqual([
      ['l1', 'c1'],
      ['l2', null],
      ['l3', 'c1'],
    ])

    resetFake((c) => (c.action === 'update' ? { error: { message: 'nej' } } : server({ spending_receipts: [] })(c)))
    await act(async () => {
      err = await result.current.moveLines([l1], null)
    })
    expect(err).toBe('nej')
    expect(reads()).toHaveLength(1) // read again, so the phone shows what was saved
  })
})

describe('useListKeys', () => {
  const items = (rows: { name: string; checked: boolean }[]) => server({ shopping_items: rows })

  it('reads the shopping list on mount and says what is on it and not bought', async () => {
    resetFake(
      items([
        { name: 'Mælk', checked: false },
        { name: 'Brød', checked: true },
      ]),
    )
    const { result } = renderHook(() => useListKeys(HH))
    await settle()
    expect(reads('shopping_items')).toHaveLength(1)
    expect([...result.current.keys]).toEqual(['mælk'])
  })

  it('reads nothing without signal and shows the kept copy', async () => {
    setOnline(false, false)
    localStorage.setItem(`homehubb:items:${HH}`, JSON.stringify([{ name: 'Mælk', checked: false }]))
    const { result } = renderHook(() => useListKeys(HH))
    await settle()
    expect(reads('shopping_items')).toHaveLength(0)
    expect([...result.current.keys]).toEqual(['mælk'])
  })

  it('reads again on resume, on pull to refresh and when swiped back to; not in the background or once gone', async () => {
    let active = true
    const wrapper = ({ children }: { children: ReactNode }) => createElement(PageActive.Provider, { value: active }, children)
    const { rerender, unmount } = renderHook(() => useListKeys(HH), { wrapper })
    await settle()
    act(() => resume())
    await settle()
    await act(() => requestRefresh())
    active = false
    rerender()
    active = true
    rerender()
    await settle()
    expect(reads('shopping_items')).toHaveLength(4)
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    act(() => resume())
    await settle()
    expect(reads('shopping_items')).toHaveLength(4)
    unmount()
    act(() => resume())
    await act(() => requestRefresh())
    expect(reads('shopping_items')).toHaveLength(4)
  })

  it('reload() shows a change the kept copy got from elsewhere', async () => {
    const { result } = renderHook(() => useListKeys(HH))
    await settle()
    localStorage.setItem(`homehubb:items:${HH}`, JSON.stringify([{ name: 'Æg', checked: false }]))
    act(() => result.current.reload())
    expect([...result.current.keys]).toEqual(['æg'])
  })
})
