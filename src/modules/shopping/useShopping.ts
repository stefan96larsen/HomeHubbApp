import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js'
import { isRetryable, supabase } from '../../core/supabase'
import { load, save } from '../../core/storage'
import type { Category, Favorite, HistoryEntry, ItemDefault, ShoppingItem, Store } from '../../core/types'
import { nameKey, normaliseAmount } from '../../core/amount'
import { ITEM_COLUMNS, itemsCacheKey, queueCacheKey } from '../../core/listCache'
import { onRefresh } from '../../core/refresh'
import { nextSortOrder, renumber, sortFavorites } from './favorites'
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

export function useShopping(householdId: string | null, userId: string | null) {
  const key = householdId ?? 'none'
  const [serverItems, setServerItems] = useState<ShoppingItem[]>(() => load(itemsCacheKey(key), []))
  const [queue, setQueue] = useState<Op[]>(() => load(queueCacheKey(key), []))
  const [categories, setCategories] = useState<Category[]>(() => load(`categories:${key}`, []))
  const [history, setHistory] = useState<HistoryEntry[]>(() => load(`history:${key}`, []))
  const [stores, setStores] = useState<Store[]>(() => load(`stores:${key}`, []))
  const [favorites, setFavorites] = useState<Favorite[]>(() => load(`favorites:${key}`, []))
  const [defaults, setDefaults] = useState<ItemDefault[]>(() => load(`defaults:${key}`, []))
  const [online, setOnline] = useState(() => navigator.onLine)
  const [flushing, setFlushing] = useState(false)
  const [loaded, setLoaded] = useState(() => load<ShoppingItem[] | null>(itemsCacheKey(key), null) !== null)

  // Source of truth for the flush loop; kept in sync by enqueue() and flush().
  const queueRef = useRef(queue)
  // Latest server copy for callbacks that must see changes made earlier in the
  // same tap (e.g. a pending delete committed just before re-adding an item).
  const serverRef = useRef(serverItems)
  useEffect(() => {
    serverRef.current = serverItems
  }, [serverItems])
  /** The running flush, shared: a second caller (pull to refresh) waits for it instead of skipping. */
  const flushingRef = useRef<Promise<void> | null>(null)
  /** Retry after the server refused a change for a passing reason (weak signal): backs off 2 s → 30 s. */
  /** The latest flush(), for the retry timer (set after flush is created below). */
  const flushRef = useRef<() => Promise<void>>(() => Promise.resolve())
  /** False once the page is gone: a drain still waiting on the network must not schedule retries for a dead copy. */
  const aliveRef = useRef(true)
  const retryRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; delay: number }>({ timer: null, delay: 2000 })
  /**
   * Realtime changes with a sequence number. A refetch that started before a change arrived
   * returns the older state; the changes it missed are applied again on top of it.
   */
  const liveRef = useRef<{ seq: number; apply: (list: ShoppingItem[]) => ShoppingItem[] }[]>([])
  const seqRef = useRef(0)
  /** Start sequence of every fetch still running: events are kept until the oldest of them has used them. */
  const fetchStartsRef = useRef<number[]>([])
  const live = useCallback((apply: (list: ShoppingItem[]) => ShoppingItem[]) => {
    seqRef.current += 1
    if (fetchStartsRef.current.length) liveRef.current = [...liveRef.current, { seq: seqRef.current, apply }]
    setServerItems(apply)
  }, [])
  /** Changes the server refused for good (not a network problem): the page tells the user. */
  const [dropped, setDropped] = useState(0)

  // Persist the offline copy, but only once a fetch has succeeded: an unfetched list must not look like an empty one.
  useEffect(() => {
    if (loaded) save(itemsCacheKey(key), serverItems)
  }, [key, serverItems, loaded])
  useEffect(() => save(queueCacheKey(key), queue), [key, queue])
  useEffect(() => save(`categories:${key}`, categories), [key, categories])
  useEffect(() => save(`history:${key}`, history), [key, history])
  useEffect(() => save(`stores:${key}`, stores), [key, stores])
  useEffect(() => save(`favorites:${key}`, favorites), [key, favorites])
  useEffect(() => save(`defaults:${key}`, defaults), [key, defaults])

  // ---------------------------------------------------------------- fetching
  const fetchAll = useCallback(async () => {
    if (!householdId) return
    const startSeq = seqRef.current
    fetchStartsRef.current = [...fetchStartsRef.current, startSeq]
    const done = () => {
      const i = fetchStartsRef.current.indexOf(startSeq)
      fetchStartsRef.current = fetchStartsRef.current.filter((_, j) => j !== i)
      const oldest = Math.min(...fetchStartsRef.current)
      liveRef.current = liveRef.current.filter((e) => e.seq > oldest) // empty when no fetch is left (min of [] = Infinity)
    }
    const all = await Promise.all([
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
        .select('id, household_id, name, category_order, sort_order')
        .eq('household_id', householdId)
        .order('sort_order'),
      supabase.from('favorites').select('id, household_id, name, name_key, sort_order').eq('household_id', householdId).order('sort_order'),
      supabase.from('item_defaults').select('household_id, name_key, quantity').eq('household_id', householdId),
    ]).catch(() => null) // a thrown network error must still end this fetch's claim on the event log
    const missed = liveRef.current.filter((e) => e.seq > startSeq)
    done()
    if (!all) return
    const [items, cats, hist, shops, favs, defs] = all
    if (!items.error) {
      setServerItems(missed.reduce((list, e) => e.apply(list), items.data as ShoppingItem[]))
      setLoaded(true)
    }
    if (!cats.error) setCategories(cats.data)
    if (!hist.error) setHistory(hist.data)
    if (!shops.error) setStores(shops.data)
    if (!favs.error) setFavorites(favs.data)
    if (!defs.error) setDefaults(defs.data)
  }, [householdId])

  // ---------------------------------------------------------------- flushing
  /** Send the queued writes in order (call flush(), which runs one drain at a time). */
  const drain = useCallback(async () => {
    setFlushing(true)
    let waiting = false // stopped on a passing error: try again later
    try {
      // After iOS has frozen the app the login token may have expired:
      // getSession() refreshes it first, so the queued writes are accepted.
      if (queueRef.current.length > 0) await supabase.auth.getSession()
      // Changes queued while we refetch below join this same run (callers get this run's promise).
      for (;;) {
        while (queueRef.current.length > 0 && aliveRef.current) {
          let op = queueRef.current[0]
          let error = await send(op)
          // A category deleted on another phone meanwhile: keep the item, without the category.
          if (error?.code === '23503' && op.kind !== 'delete' && hasCategory(op)) {
            op = withoutCategory(op)
            error = await send(op)
          }
          if (error && isRetryable(error)) {
            waiting = true
            break
          }
          if (error) {
            console.warn('Dropped change the server refused:', error)
            setDropped((n) => n + 1)
          }
          // Move the saved change into the server copy in the same render as it
          // leaves the queue, so the row never flickers back to its old state
          // while we wait for the realtime echo / refetch.
          const saved = op
          if (!error) setServerItems((list) => applyOps(list, [saved]))
          const next = queueRef.current.slice(1)
          queueRef.current = next
          setQueue(next)
        }
        if (waiting || !aliveRef.current) break
        await fetchAll()
        if (queueRef.current.length === 0) break
      }
    } finally {
      setFlushing(false)
    }
    const retry = retryRef.current
    if (retry.timer) clearTimeout(retry.timer)
    retry.timer = null
    if (waiting && aliveRef.current) {
      retry.timer = setTimeout(() => {
        retry.timer = null
        void flushRef.current()
      }, retry.delay)
      retry.delay = Math.min(retry.delay * 2, 30_000)
    } else retry.delay = 2000
  }, [fetchAll])

  const flush = useCallback((): Promise<void> => {
    if (flushingRef.current) return flushingRef.current
    if (!navigator.onLine) return Promise.resolve()
    const run = drain().finally(() => {
      flushingRef.current = null
    })
    flushingRef.current = run
    return run
  }, [drain])
  useEffect(() => {
    flushRef.current = flush
  }, [flush])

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
    const retry = retryRef.current
    aliveRef.current = true
    // Async fetch: state is only set after the network call resolves.
    void fetchAll().then(() => flush())

    const channel = supabase
      .channel(`shopping:${householdId}:${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shopping_items', filter: `household_id=eq.${householdId}` },
        (payload) => {
          if (payload.eventType === 'DELETE') return // handled below
          const row = payload.new as ShoppingItem
          live((list) => upsertById(list, row))
        },
      )
      // Realtime can't filter deletes (the old row carries only its id), so listen to all of them
      // and drop the ids we have; ids from other households simply match nothing here.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'shopping_items' }, (payload) => {
        const id = (payload.old as { id?: string }).id
        if (id) live((list) => list.filter((i) => i.id !== id))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: `household_id=eq.${householdId}` }, () => {
        void fetchAll()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores', filter: `household_id=eq.${householdId}` }, () => {
        void fetchAll()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'favorites', filter: `household_id=eq.${householdId}` }, () => {
        void fetchAll()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'item_defaults', filter: `household_id=eq.${householdId}` }, () => {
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
    // Pull down to refresh: save what's queued first, then load the newest list.
    const offRefresh = onRefresh(() => flush().then(fetchAll))
    return () => {
      offRefresh()
      void supabase.removeChannel(channel)
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
      document.removeEventListener('visibilitychange', onVisible)
      aliveRef.current = false
      if (retry.timer) clearTimeout(retry.timer)
      retry.timer = null
    }
  }, [householdId, fetchAll, flush, live])

  // ---------------------------------------------------------------- actions
  const items = useMemo(() => applyOps(serverItems, queue), [serverItems, queue])

  /** Adds an item (or updates the one already on the list). Returns the new item's id, or null if nothing new was inserted. */
  const addItem = useCallback(
    (input: { name: string; quantity?: string | null; note?: string | null; category_id: string | null }): string | null => {
      if (!householdId || !userId) return null
      const trimmed = input.name.trim()
      if (!trimmed) return null
      const name = trimmed.charAt(0).toLocaleUpperCase('da') + trimmed.slice(1)
      const quantity = normaliseAmount(input.quantity)
      const note = input.note?.trim() || null
      const k = nameKey(name)
      const now = new Date().toISOString()
      // Look at the very latest state (server copy + every queued change, including
      // ones queued moments ago in this same tap), not the last render's.
      const current = applyOps(serverRef.current, queueRef.current)
      // Same item already on the list (not bought)? Don't add a duplicate.
      const existing = current.find((i) => !i.checked && nameKey(i.name) === k)
      if (existing) {
        const patch: Partial<ShoppingItem> = {}
        if (quantity && quantity !== existing.quantity) patch.quantity = quantity
        if (note && note !== existing.note) patch.note = note
        if (Object.keys(patch).length) enqueue({ kind: 'update', id: existing.id, patch })
        return null
      }
      // Already bought earlier (still in "Bought")? Put it back on the list.
      const bought = current.find((i) => i.checked && nameKey(i.name) === k)
      if (bought) {
        enqueue({
          kind: 'update',
          id: bought.id,
          patch: { checked: false, checked_by: null, checked_at: null, quantity, ...(note ? { note } : {}) },
        })
        return null
      }
      const item: ShoppingItem = {
        id: crypto.randomUUID(),
        household_id: householdId,
        name,
        quantity,
        note,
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
        const found = h.find((e) => e.name_key === k)
        if (found)
          return h.map((e) =>
            e.name_key === k ? { ...e, use_count: e.use_count + 1, category_id: input.category_id ?? e.category_id } : e,
          )
        return [...h, { household_id: householdId, name_key: k, name, category_id: input.category_id, use_count: 1, last_used_at: now }]
      })
      return item.id
    },
    [householdId, userId, enqueue],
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
    async (key: string) => {
      if (!householdId) return
      setHistory((h) => h.filter((e) => e.name_key !== key))
      const { error } = await supabase.from('item_history').delete().eq('household_id', householdId).eq('name_key', key)
      if (error) await fetchAll() // put it back if the server refused
    },
    [householdId, fetchAll],
  )

  // ------------------------------------------------- favourites & default amounts
  // Small settings-like writes: sent straight away (not via the offline queue),
  // shown optimistically, and rolled back by a refetch if the server refuses.
  // Each returns an error message for the UI, or null.
  const settle = useCallback(
    async (error: { message: string } | null): Promise<string | null> => {
      if (!error) return null
      await fetchAll()
      return navigator.onLine ? error.message : 'Du er offline. Prøv igen, når du har forbindelse.'
    },
    [fetchAll],
  )

  const addFavorite = useCallback(
    async (rawName: string) => {
      if (!householdId) return null
      const trimmed = rawName.trim()
      if (!trimmed) return null
      const name = trimmed.charAt(0).toLocaleUpperCase('da') + trimmed.slice(1)
      if (favorites.some((f) => f.name_key === nameKey(name))) return null
      const row: Favorite = {
        id: crypto.randomUUID(),
        household_id: householdId,
        name,
        name_key: nameKey(name),
        sort_order: nextSortOrder(favorites),
      }
      setFavorites((list) => [...list, row])
      const { name_key: _k, ...insert } = row
      const { error } = await supabase.from('favorites').insert(insert)
      return settle(error)
    },
    [householdId, favorites, settle],
  )

  const removeFavorite = useCallback(
    async (id: string) => {
      setFavorites((list) => list.filter((f) => f.id !== id))
      const { error } = await supabase.from('favorites').delete().eq('id', id)
      return settle(error)
    },
    [settle],
  )

  /** After dragging the favourites into a new order. */
  const reorderFavorites = useCallback(
    async (ordered: Favorite[]) => {
      const changed = renumber(ordered)
      if (changed.length === 0) return null
      setFavorites((list) => list.map((f) => changed.find((c) => c.id === f.id) ?? f))
      const results = await Promise.all(changed.map((f) => supabase.from('favorites').update({ sort_order: f.sort_order }).eq('id', f.id)))
      return settle(results.find((r) => r.error)?.error ?? null)
    },
    [settle],
  )

  /** A store's walking route: the category ids in the order you meet them. */
  const setStoreOrder = useCallback(
    async (storeId: string, categoryIds: string[]) => {
      setStores((list) => list.map((s) => (s.id === storeId ? { ...s, category_order: categoryIds } : s)))
      const { error } = await supabase.from('stores').update({ category_order: categoryIds }).eq('id', storeId)
      return settle(error)
    },
    [settle],
  )

  /** Remember an amount for an item (added without asking next time), or forget it (null). */
  const setDefaultAmount = useCallback(
    async (itemName: string, quantity: string | null) => {
      if (!householdId) return null
      const k = nameKey(itemName)
      const q = normaliseAmount(quantity)
      if (!k) return null
      if (q) {
        setDefaults((list) => [...list.filter((d) => d.name_key !== k), { household_id: householdId, name_key: k, quantity: q }])
        const { error } = await supabase
          .from('item_defaults')
          .upsert({ household_id: householdId, name_key: k, quantity: q, updated_at: new Date().toISOString() })
        return settle(error)
      }
      setDefaults((list) => list.filter((d) => d.name_key !== k))
      const { error } = await supabase.from('item_defaults').delete().eq('household_id', householdId).eq('name_key', k)
      return settle(error)
    },
    [householdId, settle],
  )

  const defaultFor = useCallback((itemName: string) => defaults.find((d) => d.name_key === nameKey(itemName))?.quantity ?? null, [defaults])

  const sortedFavorites = useMemo(() => sortFavorites(favorites), [favorites])

  const pendingIds = useMemo(() => {
    const ids = new Set<string>()
    for (const op of queue) {
      if (op.kind === 'insert') ids.add(op.item.id)
      else if (op.kind === 'update') ids.add(op.id)
    }
    return ids
  }, [queue])

  const syncState: SyncState = !online ? 'offline' : queue.length > 0 || flushing ? 'syncing' : 'synced'

  return {
    loaded,
    dropped,
    items,
    categories,
    history,
    stores,
    favorites: sortedFavorites,
    syncState,
    pendingCount: queue.length,
    /** Rows with a change not yet saved (shown as "Venter" while offline). */
    pendingIds,
    addItem,
    toggleItem,
    updateItem,
    deleteItems,
    clearBought,
    forgetSuggestion,
    addFavorite,
    removeFavorite,
    reorderFavorites,
    setStoreOrder,
    setDefaultAmount,
    defaultFor,
    refresh: fetchAll,
  }
}

type SendError = { code?: string; message?: string } | null

/** Sends one queued change; resolves with the server's error, if any. */
async function send(op: Op): Promise<SendError> {
  if (op.kind === 'insert') {
    const { created_at: _c, updated_at: _u, ...row } = op.item
    return (await supabase.from('shopping_items').upsert(row, { onConflict: 'id', ignoreDuplicates: true })).error
  }
  if (op.kind === 'update') {
    const { id: _id, household_id: _h, created_at: _c, updated_at: _u, added_by: _a, ...patch } = op.patch
    return (await supabase.from('shopping_items').update(patch).eq('id', op.id)).error
  }
  return (await supabase.from('shopping_items').delete().in('id', op.ids)).error
}

const hasCategory = (op: Op) => (op.kind === 'insert' && op.item.category_id !== null) || (op.kind === 'update' && !!op.patch.category_id)

function withoutCategory(op: Op): Op {
  if (op.kind === 'insert') return { ...op, item: { ...op.item, category_id: null } }
  if (op.kind === 'update') return { ...op, patch: { ...op.patch, category_id: null } }
  return op
}
