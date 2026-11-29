import { describe, expect, it } from 'vitest'
import type { Favorite, HistoryEntry } from '../../core/types'
import { favoriteSuggestions, moveFavorite, nextSortOrder, sortFavorites } from './favorites'

const fav = (id: string, name: string, sort_order: number): Favorite => ({
  id,
  household_id: 'h',
  name,
  name_key: name.toLowerCase(),
  sort_order,
})
const hist = (name: string, use_count: number): HistoryEntry => ({
  household_id: 'h',
  name_key: name.toLowerCase(),
  name,
  category_id: null,
  use_count,
  last_used_at: '2026-11-29T00:00:00Z',
})

describe('favourites', () => {
  const list = [fav('a', 'Mælk', 10), fav('b', 'Rugbrød', 20), fav('c', 'Bananer', 30)]

  it('sorts by the chosen order', () => {
    expect(sortFavorites([list[2], list[0], list[1]]).map((f) => f.id)).toEqual(['a', 'b', 'c'])
  })

  it('moves an item and returns only the rows that changed', () => {
    const changed = moveFavorite(list, 'c', -1)
    expect(changed.map((f) => [f.id, f.sort_order])).toEqual([
      ['c', 20],
      ['b', 30],
    ])
  })

  it('does nothing past the ends', () => {
    expect(moveFavorite(list, 'a', -1)).toEqual([])
    expect(moveFavorite(list, 'c', 1)).toEqual([])
  })

  it('renumbers a list with equal orders so moves still work', () => {
    const flat = [fav('a', 'A', 0), fav('b', 'B', 0)]
    const changed = moveFavorite(flat, 'b', -1)
    expect(sortFavorites(flat.map((f) => changed.find((c) => c.id === f.id) ?? f)).map((f) => f.id)).toEqual(['b', 'a'])
  })

  it('adds new favourites at the end', () => {
    expect(nextSortOrder(list)).toBe(40)
    expect(nextSortOrder([])).toBe(10)
  })

  it('suggests frequently bought items that are not favourites yet', () => {
    const history = [hist('Mælk', 9), hist('Æg', 5), hist('Kaffe', 7), hist('Engangsting', 1)]
    expect(favoriteSuggestions(history, list).map((h) => h.name)).toEqual(['Kaffe', 'Æg'])
  })
})
