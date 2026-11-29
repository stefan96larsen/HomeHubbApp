import type { Category, Store } from '../../core/types'

/** Categories in the walking order of the given store (unknown ones last). */
export function orderCategories(categories: Category[], store: Store | null | undefined): Category[] {
  const byDefault = categories.slice().sort((a, b) => a.sort_order - b.sort_order)
  if (!store) return byDefault
  const pos = new Map(store.category_order.map((id, i) => [id, i]))
  return byDefault.sort((a, b) => (pos.get(a.id) ?? 10_000 + a.sort_order) - (pos.get(b.id) ?? 10_000 + b.sort_order))
}
