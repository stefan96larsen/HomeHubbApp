import { useCachedState } from './storage'
import { supabase } from './supabase'
import type { Category, Store } from './types'

const CATEGORY_COLUMNS = 'id, household_id, name, emoji, sort_order'
const STORE_COLUMNS = 'id, household_id, name, category_order, sort_order'

/** The family's categories, in their order. */
export const readCategories = (householdId: string) =>
  supabase.from('categories').select(CATEGORY_COLUMNS).eq('household_id', householdId).order('sort_order')

/** The family's stores, in their order. */
export const readStores = (householdId: string) =>
  supabase.from('stores').select(STORE_COLUMNS).eq('household_id', householdId).order('sort_order')

/**
 * The family's categories and stores as last read, kept on the phone in one copy that Liste and Forbrug share.
 * Forbrug kept its own copy before (`spending-categories:` / `spending-stores:`): read once if there is no shared
 * copy yet, then removed.
 */
export function useKeptCatalog(householdKey: string) {
  const [categories, setCategories] = useCachedState<Category[]>(`categories:${householdKey}`, [], {
    formerKey: `spending-categories:${householdKey}`,
  })
  const [stores, setStores] = useCachedState<Store[]>(`stores:${householdKey}`, [], { formerKey: `spending-stores:${householdKey}` })
  return { categories, setCategories, stores, setStores }
}
