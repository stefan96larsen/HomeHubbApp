import { load, save } from './storage'
import { supabase } from './supabase'

/**
 * The shopping list's offline copy, shared so other modules that change the
 * list (Madplan) can refresh it. Only the server copy is written here; the
 * queue of changes not yet saved is stored under its own key and untouched.
 */
export const ITEM_COLUMNS =
  'id, household_id, name, quantity, note, category_id, added_by, checked, checked_by, checked_at, created_at, updated_at'

export const itemsCacheKey = (householdId: string) => `items:${householdId}`
export const queueCacheKey = (householdId: string) => `queue:${householdId}`

/** Changes made on this phone that the shopping list hasn't saved yet (e.g. made offline). */
export const hasUnsavedListChanges = (householdId: string) => load<unknown[]>(queueCacheKey(householdId), []).length > 0

/** Re-read the shopping list into the offline copy, e.g. after planning a meal. */
export async function refreshListCache(householdId: string): Promise<void> {
  const { data, error } = await supabase.from('shopping_items').select(ITEM_COLUMNS).eq('household_id', householdId).order('created_at')
  if (error) console.warn('Could not refresh the offline shopping list', error)
  else save(itemsCacheKey(householdId), data)
}
