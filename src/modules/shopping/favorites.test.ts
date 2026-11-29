import { describe, expect, it } from 'vitest'
import type { Favorite, HistoryEntry } from '../../core/types'
import { favoriteSuggestions, nextSortOrder, renumber, sortFavorites } from './favorites'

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

  it('renumbers after a drag and reports only the rows that moved', () => {
    const dragged = [list[2], list[0], list[1]] // Bananer dragged to the top
    expect(renumber(dragged).map((f) => [f.id, f.sort_order])).toEqual([
      ['c', 10],
      ['a', 20],
      ['b', 30],
    ])
    expect(renumber(list)).toEqual([])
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
