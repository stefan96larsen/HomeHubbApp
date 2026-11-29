import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../core/supabase'
import type { Category, Store } from '../../core/types'
import { orderCategories } from './order'

const CATEGORY_COLUMNS = 'id, household_id, name, emoji, sort_order'
const STORE_COLUMNS = 'id, household_id, name, category_order, sort_order, tjek_dealer_id'

/** Data for the "Store layouts" and "Stores" settings (online only). */
export function useStoreSettings(householdId: string) {
  const [categories, setCategories] = useState<Category[]>([])
  const [stores, setStores] = useState<Store[]>([])
  const [storeId, setStoreId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [cats, shops] = await Promise.all([
      supabase.from('categories').select(CATEGORY_COLUMNS).eq('household_id', householdId).order('sort_order'),
      supabase.from('stores').select(STORE_COLUMNS).eq('household_id', householdId).order('sort_order'),
    ])
    if (cats.error || shops.error) {
      setError('Stores and categories can only be edited when you are online.')
      return
    }
    setError(null)
    setCategories(cats.data)
    setStores(shops.data)
  }, [householdId])

  useEffect(() => {
    // Async fetch: state is only set after the network call resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const store = stores.find((s) => s.id === storeId) ?? stores[0] ?? null
  const ordered = orderCategories(categories, store)

  const report = (e: { message: string } | null) => {
    if (e) setError(e.message)
  }

  const move = async (index: number, dir: -1 | 1) => {
    const other = index + dir
    if (!store || other < 0 || other >= ordered.length) return
    const ids = ordered.map((c) => c.id)
    ;[ids[index], ids[other]] = [ids[other], ids[index]]
    setStores((list) => list.map((s) => (s.id === store.id ? { ...s, category_order: ids } : s)))
    const { error: e } = await supabase.from('stores').update({ category_order: ids }).eq('id', store.id)
    if (e) {
      report(e)
      await load()
    }
  }

  const renameCategory = async (cat: Category, field: 'name' | 'emoji', value: string) => {
    const v = value.trim()
    if (!v || v === cat[field]) return
    const { error: e } = await supabase
      .from('categories')
      .update({ [field]: v })
      .eq('id', cat.id)
    report(e)
    await load()
  }

  const removeCategory = async (cat: Category) => {
    const { error: e } = await supabase.from('categories').delete().eq('id', cat.id)
    report(e)
    await load()
  }

  const addCategory = async (name: string) => {
    const v = name.trim()
    if (!v) return false
    const max = categories.reduce((m, c) => Math.max(m, c.sort_order), 0)
    const { error: e } = await supabase.from('categories').insert({ household_id: householdId, name: v, emoji: '🛒', sort_order: max + 10 })
    report(e)
    await load()
    return !e
  }

  const addStore = async (name: string) => {
    const v = name.trim()
    if (!v) return false
    const max = stores.reduce((m, s) => Math.max(m, s.sort_order), 0)
    // A new store starts with the layout of the store currently shown.
    const { data, error: e } = await supabase
      .from('stores')
      .insert({ household_id: householdId, name: v, sort_order: max + 10, category_order: ordered.map((c) => c.id) })
      .select('id')
      .single<{ id: string }>()
    report(e)
    if (data) setStoreId(data.id)
    await load()
    return !e
  }

  const removeStore = async (s: Store) => {
    const { error: e } = await supabase.from('stores').delete().eq('id', s.id)
    report(e)
    setStoreId(null)
    await load()
  }

  return { stores, store, ordered, error, setStoreId, move, renameCategory, removeCategory, addCategory, addStore, removeStore }
}
