import type { Favorite, HistoryEntry } from '../../core/types'
import { nameKey } from './amount'

/** The favourites list, pure helpers (unit-tested). */

export function sortFavorites(list: Favorite[]): Favorite[] {
  return list.slice().sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'da'))
}

/**
 * Move one favourite up or down. Returns only the rows whose sort_order changed
 * (so the hook writes as little as possible), with orders spaced by 10.
 */
export function moveFavorite(list: Favorite[], id: string, dir: -1 | 1): Favorite[] {
  const sorted = sortFavorites(list)
  const i = sorted.findIndex((f) => f.id === id)
  const j = i + dir
  if (i === -1 || j < 0 || j >= sorted.length) return []
  ;[sorted[i], sorted[j]] = [sorted[j], sorted[i]]
  return sorted
    .map((f, idx) => ({ ...f, sort_order: (idx + 1) * 10 }))
    .filter((f) => list.find((o) => o.id === f.id)?.sort_order !== f.sort_order)
}

/** sort_order for a favourite added at the end of the list. */
export function nextSortOrder(list: Favorite[]): number {
  return list.reduce((m, f) => Math.max(m, f.sort_order), 0) + 10
}

/** Most-bought items that are not favourites yet: one tap to add them to the list. */
export function favoriteSuggestions(history: HistoryEntry[], favorites: Favorite[], limit = 12): HistoryEntry[] {
  const taken = new Set(favorites.map((f) => f.name_key))
  return history
    .filter((h) => h.use_count >= 2 && !taken.has(nameKey(h.name_key)))
    .sort((a, b) => b.use_count - a.use_count || a.name.localeCompare(b.name, 'da'))
    .slice(0, limit)
}
