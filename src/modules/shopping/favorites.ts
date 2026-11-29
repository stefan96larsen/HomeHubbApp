import type { Favorite, HistoryEntry } from '../../core/types'
import { nameKey } from '../../core/amount'

/** The favourites list, pure helpers (unit-tested). */

export function sortFavorites(list: Favorite[]): Favorite[] {
  return list.slice().sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'da'))
}

/** After a drag: give the list in its new order sort_orders 10, 20, 30…; returns only the rows that changed. */
export function renumber(ordered: Favorite[]): Favorite[] {
  return ordered.map((f, i) => ({ ...f, sort_order: (i + 1) * 10 })).filter((f, i) => ordered[i].sort_order !== f.sort_order)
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
