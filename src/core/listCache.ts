import { nameKey } from './amount'
import { load, save } from './storage'
import { supabase } from './supabase'

/**
 * The shopping list's offline copy, shared so other modules that change the
 * list (Madplan) can refresh it. Only the server copy is written here; the
 * queue of changes not yet saved is stored under its own key and untouched.
 */
export const ITEM_COLUMNS =
  'id, household_id, name, quantity, note, category_id, store_id, added_by, checked, checked_by, checked_at, created_at, updated_at'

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

/** Names (nameKey) on the list and not bought, from the offline copy: enough to say "På listen". */
export function openListKeys(householdId: string): Set<string> {
  const items = load<{ name: string; checked: boolean }[]>(itemsCacheKey(householdId), [])
  return new Set(items.filter((i) => !i.checked).map((i) => nameKey(i.name)))
}

/**
 * Put one item on the shopping list from another module (Forbrug's "Jeres rytme"). Needs signal and a
 * list with no unsaved changes on this phone (like Madplan); never adds a duplicate of an item not bought yet.
 */
export async function addToList(
  householdId: string,
  userId: string,
  name: string,
  categoryId: string | null,
): Promise<'added' | 'on-list' | { error: string }> {
  if (hasUnsavedListChanges(householdId))
    return { error: 'Indkøbslisten har ændringer, der ikke er gemt endnu. Åbn Indkøb, når der er signal.' }
  const offline = { error: 'Ingen forbindelse. Prøv igen, når der er signal.' }
  if (!navigator.onLine) return offline
  const trimmed = name.trim()
  const k = nameKey(trimmed)
  const unreachable = () => (navigator.onLine ? { error: 'Kunne ikke nå listen. Prøv igen.' } : offline)
  const [rows, history] = await Promise.all([
    supabase.from('shopping_items').select('id, name, checked').eq('household_id', householdId),
    // The family's own category for this item wins over the receipt's (the list learns it, like in Indkøb).
    supabase.from('item_history').select('category_id').eq('household_id', householdId).eq('name_key', k).maybeSingle(),
  ])
  if (rows.error || history.error) return unreachable()
  const same = (rows.data as { id: string; name: string; checked: boolean }[]).filter((i) => nameKey(i.name) === k)
  if (same.some((i) => !i.checked)) {
    await refreshListCache(householdId)
    return 'on-list'
  }
  // Bought earlier and still under "Købt": put that row back, like Indkøb does (an update, never an upsert),
  // without the old amount (the suggestion has only a name).
  const bought = same[0]
  const { error } = bought
    ? await supabase
        .from('shopping_items')
        .update({ checked: false, checked_by: null, checked_at: null, quantity: null })
        .eq('id', bought.id)
    : await supabase.from('shopping_items').insert({
        id: crypto.randomUUID(),
        household_id: householdId,
        name: trimmed.charAt(0).toLocaleUpperCase('da') + trimmed.slice(1),
        category_id: history.data ? history.data.category_id : categoryId,
        added_by: userId,
      })
  if (error) return navigator.onLine ? { error: 'Kunne ikke tilføje til listen. Prøv igen.' } : offline
  await refreshListCache(householdId)
  return 'added'
}
