import type { ShoppingItem, Store } from '../../core/types'

/** What the list shows: one store's items (an id), every item, or only items without a store. */
export type StoreView = string
export const ALL_STORES = 'all'
export const NO_STORE = 'none'

/** The saved choice as it stands today: a store deleted since falls back to the first store. */
export function resolveView(saved: string | null, stores: Store[]): StoreView {
  if (saved === ALL_STORES || saved === NO_STORE) return saved
  if (saved && stores.some((s) => s.id === saved)) return saved
  return stores[0]?.id ?? ALL_STORES
}

/** The item's store, or null when it has none (or its store is gone: the server clears it soon). */
export function storeOf(item: Pick<ShoppingItem, 'store_id'>, known: ReadonlySet<string>): string | null {
  return item.store_id && known.has(item.store_id) ? item.store_id : null
}

/** Is the item on the list in this view? A store's view also shows items without a store (buy them anywhere). */
export function inView(item: Pick<ShoppingItem, 'store_id'>, view: StoreView, known: ReadonlySet<string>): boolean {
  if (view === ALL_STORES) return true
  const store = storeOf(item, known)
  if (view === NO_STORE) return store === null
  return store === null || store === view
}
