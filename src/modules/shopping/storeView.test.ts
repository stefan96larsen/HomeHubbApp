import { describe, expect, it } from 'vitest'
import type { Store } from '../../core/types'
import { ALL_STORES, NO_STORE, inView, resolveView } from './storeView'

const store = (id: string): Store => ({ id, household_id: 'h', name: id, category_order: [], sort_order: 0 })
const stores = [store('netto'), store('meny')]
const known = new Set(stores.map((s) => s.id))
const item = (store_id: string | null | undefined) => ({ store_id })

describe('resolveView', () => {
  it('keeps "all", "none" and a store that still exists', () => {
    expect(resolveView(ALL_STORES, stores)).toBe(ALL_STORES)
    expect(resolveView(NO_STORE, stores)).toBe(NO_STORE)
    expect(resolveView('meny', stores)).toBe('meny')
  })

  it('falls back to the first store, or every item without stores', () => {
    expect(resolveView(null, stores)).toBe('netto')
    expect(resolveView('deleted', stores)).toBe('netto')
    expect(resolveView(null, [])).toBe(ALL_STORES)
  })
})

describe('inView', () => {
  it("shows a store's own items and those without a store, never another store's", () => {
    expect(inView(item('netto'), 'netto', known)).toBe(true)
    expect(inView(item(null), 'netto', known)).toBe(true)
    expect(inView(item('meny'), 'netto', known)).toBe(false)
  })

  it('"Uden butik" shows only items without a store', () => {
    expect(inView(item(null), NO_STORE, known)).toBe(true)
    expect(inView(item('meny'), NO_STORE, known)).toBe(false)
  })

  it('"Alle butikker" shows everything', () => {
    expect(inView(item('meny'), ALL_STORES, known)).toBe(true)
    expect(inView(item(null), ALL_STORES, known)).toBe(true)
  })

  it('treats a deleted store and rows from old caches as "no store"', () => {
    expect(inView(item('deleted'), NO_STORE, known)).toBe(true)
    expect(inView(item('deleted'), 'netto', known)).toBe(true)
    expect(inView(item(undefined), NO_STORE, known)).toBe(true)
  })
})
