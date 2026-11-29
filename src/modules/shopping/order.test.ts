import { describe, expect, it } from 'vitest'
import type { Category, Store } from '../../core/types'
import { orderCategories } from './order'

const cat = (id: string, sort_order: number): Category => ({ id, household_id: 'h', name: id, emoji: '', sort_order })
const categories = [cat('dairy', 30), cat('fruit', 10), cat('bread', 20), cat('new', 40)]
const store = (order: string[]): Store => ({
  id: 's',
  household_id: 'h',
  name: 'Rema',
  category_order: order,
  sort_order: 0,
  tjek_dealer_id: null,
})

describe('orderCategories', () => {
  it('uses the default order without a store', () => {
    expect(orderCategories(categories, null).map((c) => c.id)).toEqual(['fruit', 'bread', 'dairy', 'new'])
  })

  it("follows the store's walking order", () => {
    expect(orderCategories(categories, store(['bread', 'dairy', 'fruit', 'new'])).map((c) => c.id)).toEqual([
      'bread',
      'dairy',
      'fruit',
      'new',
    ])
  })

  it('puts categories the store does not know yet at the end', () => {
    expect(orderCategories(categories, store(['dairy', 'fruit', 'bread'])).map((c) => c.id)).toEqual(['dairy', 'fruit', 'bread', 'new'])
  })

  it('does not mutate its input', () => {
    const before = categories.map((c) => c.id)
    orderCategories(categories, store(['new']))
    expect(categories.map((c) => c.id)).toEqual(before)
  })
})
