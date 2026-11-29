import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js'
import { isRetryable, supabase } from '../../core/supabase'
import { load, save } from '../../core/storage'
import type { Category, HistoryEntry, ShoppingItem, Store } from '../../core/types'
import { applyOps, upsertById, type Op } from './queue'

/**
 * Offline-first shopping list.
 *
 * serverItems = last known state from the database (cached in localStorage)
 * queue       = local changes not yet saved (also cached)
 * items       = serverItems with the queue applied on top -> what the UI shows
 *
 * Realtime events and refetches update serverItems; the queue is flushed
 * whenever we are online, so changes made in the store without signal are
 * saved as soon as the phone reconnects.
 */

export type SyncState = 'synced' | 'syncing' | 'offline'

const ITEM_COLUMNS =
  'id, household_id, name, quantity, note, category_id, added_by, checked, checked_by, checked_at, created_at, updated_at'

export function useShopping(householdId: string | null, userId: string | null) {
  const key = householdId ?? 'none'
  const [serverItems, setServerItems] = useState<ShoppingItem[]>(() => load(`items:${key}`, []))
  const [queue, setQueue] = useState<Op[]>(() => load(`queue:${key}`, []))
  const [categories, setCategories] = useState<Category[]>(() => load(`categories:${key}`, []))
  const [history, setHistory] = useState<HistoryEntry[]>(() => load(`history:${key}`, []))
  const [stores, setStores] = useState<Store[]>(() => load(`stores:${key}`, []))
  const [online, setOnline] = useState(() => navigator.onLine)
  const [flushing, setFlushing] = useState(false)
  const [loaded, setLoaded] = useState(() => load<ShoppingItem[] | null>(`items:${key}`, null) !== null)

  // Source of truth for the flush loop; kept in sync by enqueue() and flush().
  const queueRef = useRef(queue)
  const flushingRef = useRef(false)

  // Persist the offline copy.
  useEffect(() => save(`items:${key}`, serverItems), [key, serverItems])
  useEffect(() => save(`queue:${key}`, queue), [key, queue])
  useEffect(() => save(`categories:${key}`, categories), [key, categories])
  useEffect(() => save(`history:${key}`, history), [key, history])
  useEffect(() => save(`stores:${key}`, stores), [key, stores])

  // ---------------------------------------------------------------- fetching
  const fetchAll = useCallback(async () => {
    if (!householdId) return
    const [items, cats, hist, shops] = await Promise.all([
      supabase.from('shopping_items').select(ITEM_COLUMNS).eq('household_id', householdId).order('created_at'),
      supabase.from('categories').select('id, household_id, name, emoji, sort_order').eq('household_id', householdId).order('sort_order'),
      supabase
        .from('item_history')
        .select('household_id, name_key, name, category_id, use_count, last_used_at')
        .eq('household_id', householdId)
        .order('use_count', { ascending: false })
        .limit(500),
      supabase
        .from('stores')
        .select('id, household_id, name, category_order, sort_order, tjek_dealer_id')
        .eq('household_id', householdId)
        .order('sort_order'),
    ])
    if (!items.error) {
      setServerItems(items.data)
      setLoaded(true)
    }
    if (!cats.error) setCategories(cats.data)
    if (!hist.error) setHistory(hist.data)
    if (!shops.error) setStores(shops.data)
  }, [householdId])

  // ---------------------------------------------------------------- flushing
  const flush = useCallback(async () => {
    if (flushingRef.current || !navigator.onLine) return
    flushingRef.current = true
    setFlushing(true)
    try {
      while (queueRef.current.length > 0) {
        const op = queueRef.current[0]
        let error: { code?: string; message?: string } | null = null
        if (op.kind === 'insert') {
          const { created_at: _c, updated_at: _u, ...row } = op.item
          ;({ error } = await supabase.from('shopping_items').upsert(row, { onConflict: 'id', ignoreDuplicates: true }))
        } else if (op.kind === 'update') {
          const { id: _id, household_id: _h, created_at: _c, updated_at: _u, added_by: _a, ...patch } = op.patch
          ;({ error } = await supabase.from('shopping_items').update(patch).eq('id', op.id))
        } else {
          ;({ error } = await supabase.from('shopping_items').delete().in('id', op.ids))
        }
        if (error && isRetryable(error)) break // try again later
        if (error) console.warn('Dropped change the server refused:', error)
        const next = queueRef.current.slice(1)
        queueRef.current = next
        setQueue(next)
      }
    } finally {
      flushingRef.current = false
      setFlushing(false)
    }
    if (queueRef.current.length === 0) await fetchAll()
  }, [fetchAll])

  const enqueue = useCallback(
    (op: Op) => {
      const next = [...queueRef.current, op]
      queueRef.current = next
      setQueue(next)
      void flush()
    },
    [flush],
  )

  // ---------------------------------------------------------------- lifecycle
  useEffect(() => {
    if (!householdId) return
    // Async fetch: state is only set after the network call resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAll().then(() => flush())

    const channel = supabase
      .channel(`shopping:${householdId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shopping_items', filter: `household_id=eq.${householdId}` },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const id = (payload.old as { id?: string }).id
            if (id) setServerItems((list) => list.filter((i) => i.id !== id))
          } else {
            setServerItems((list) => upsertById(list, payload.new as ShoppingItem))
          }
        },
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: `household_id=eq.${householdId}` }, () => {
        void fetchAll()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores', filter: `household_id=eq.${householdId}` }, () => {
        void fetchAll()
      })
      .subscribe((status) => {
        // After a reconnect we may have missed events: reload everything.
        if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) void fetchAll()
      })

    const goOnline = () => {
      setOnline(true)
      void flush().then(fetchAll)
    }
    const goOffline = () => setOnline(false)
    // iOS freezes web apps in the background; catch up when the app is opened again.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void flush().then(fetchAll)
    }
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      void supabase.removeChannel(channel)
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [householdId, fetchAll, flush])

  // ---------------------------------------------------------------- actions
  const items = useMemo(() => applyOps(serverItems, queue), [serverItems, queue])

  const addItem = useCallback(
    (input: { name: string; quantity?: string | null; note?: string | null; category_id: string | null }) => {
      if (!householdId || !userId) return
      const trimmed = input.name.trim()
      if (!trimmed) return
      const name = trimmed.charAt(0).toLocaleUpperCase('da') + trimmed.slice(1)
      const now = new Date().toISOString()
      // Same item already on the list (not bought)? Don't add a duplicate.
      const existing = items.find((i) => !i.checked && i.name.trim().toLowerCase() === name.toLowerCase())
      if (existing) {
        if (input.quantity && input.quantity !== existing.quantity) {
          enqueue({ kind: 'update', id: existing.id, patch: { quantity: input.quantity } })
        }
        return
      }
      // Already bought earlier (still in "Bought")? Put it back on the list.
      const bought = items.find((i) => i.checked && i.name.trim().toLowerCase() === name.toLowerCase())
      if (bought) {
        enqueue({
          kind: 'update',
          id: bought.id,
          patch: { checked: false, checked_by: null, checked_at: null, quantity: input.quantity?.trim() || null },
        })
        return
      }
      const item: ShoppingItem = {
        id: crypto.randomUUID(),
        household_id: householdId,
        name,
        quantity: input.quantity?.trim() || null,
        note: input.note?.trim() || null,
        category_id: input.category_id,
        added_by: userId,
        checked: false,
        checked_by: null,
        checked_at: null,
        created_at: now,
        updated_at: now,
      }
      enqueue({ kind: 'insert', item })
      // Update local history right away so suggestions feel instant.
      setHistory((h) => {
        const k = name.toLowerCase()
        const found = h.find((e) => e.name_key === k)
        if (found)
          return h.map((e) =>
            e.name_key === k ? { ...e, use_count: e.use_count + 1, category_id: input.category_id ?? e.category_id } : e,
          )
        return [...h, { household_id: householdId, name_key: k, name, category_id: input.category_id, use_count: 1, last_used_at: now }]
      })
    },
    [householdId, userId, items, enqueue],
  )

  const toggleItem = useCallback(
    (item: ShoppingItem) => {
      const checked = !item.checked
      enqueue({
        kind: 'update',
        id: item.id,
        patch: { checked, checked_by: checked ? userId : null, checked_at: checked ? new Date().toISOString() : null },
      })
    },
    [enqueue, userId],
  )

  const updateItem = useCallback(
    (id: string, patch: Pick<Partial<ShoppingItem>, 'name' | 'quantity' | 'note' | 'category_id'>) => {
      enqueue({ kind: 'update', id, patch })
    },
    [enqueue],
  )

  const deleteItems = useCallback(
    (ids: string[]) => {
      if (ids.length) enqueue({ kind: 'delete', ids })
    },
    [enqueue],
  )

  const clearBought = useCallback(() => {
    deleteItems(items.filter((i) => i.checked).map((i) => i.id))
  }, [items, deleteItems])

  const forgetSuggestion = useCallback(
    async (nameKey: string) => {
      if (!householdId) return
      setHistory((h) => h.filter((e) => e.name_key !== nameKey))
      await supabase.from('item_history').delete().eq('household_id', householdId).eq('name_key', nameKey)
    },
    [householdId],
  )

  const syncState: SyncState = !online ? 'offline' : queue.length > 0 || flushing ? 'syncing' : 'synced'

  return {
    loaded,
    items,
    categories,
    history,
    stores,
    syncState,
    pendingCount: queue.length,
    addItem,
    toggleItem,
    updateItem,
    deleteItems,
    clearBought,
    forgetSuggestion,
    refresh: fetchAll,
  }
}
