import { useCallback, useEffect, useState } from 'react'
import { SUPABASE_PUBLISHABLE_KEY } from '../../core/config'
import { load, save } from '../../core/storage'
import { onRefresh } from '../../core/refresh'
import { supabase } from '../../core/supabase'
import type { Category, Store } from '../../core/types'
import { cleanReceipt, isDuplicateReceipt, matchStore, plausibleDate } from './receipt'
import type { ReadReceipt, SpendingLine, SpendingReceipt } from './types'

const RECEIPT_COLUMNS =
  'id, household_id, store_id, store_name, bought_on, total_ore, created_at, lines:spending_lines(id, receipt_id, position, name, raw_text, quantity, unit, amount_ore, category_id)'

/** Result of reading photos: the saved receipt, or a message for the user. */
export type ReadResult = { receipt: SpendingReceipt } | { error: string; existingId?: string }

/**
 * Receipts and spending. Reading needs internet (the photo goes to the receipt
 * Worker); viewing works offline from a cached copy. Every write is awaited,
 * shown at once, and undone by a refetch if the server refuses it.
 */
export function useSpending(householdId: string) {
  const [receipts, setReceipts] = useState<SpendingReceipt[]>(() => load(`receipts:${householdId}`, []))
  const [categories, setCategories] = useState<Category[]>(() => load(`spending-categories:${householdId}`, []))
  const [stores, setStores] = useState<Store[]>(() => load(`spending-stores:${householdId}`, []))
  const [loaded, setLoaded] = useState(() => load<SpendingReceipt[] | null>(`receipts:${householdId}`, null) !== null)

  useEffect(() => save(`receipts:${householdId}`, receipts), [householdId, receipts])
  useEffect(() => save(`spending-categories:${householdId}`, categories), [householdId, categories])
  useEffect(() => save(`spending-stores:${householdId}`, stores), [householdId, stores])

  const fetchAll = useCallback(async () => {
    const [r, c, s] = await Promise.all([
      supabase
        .from('spending_receipts')
        .select(RECEIPT_COLUMNS)
        .eq('household_id', householdId)
        .order('bought_on', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(2000),
      supabase.from('categories').select('id, household_id, name, emoji, sort_order').eq('household_id', householdId).order('sort_order'),
      supabase
        .from('stores')
        .select('id, household_id, name, category_order, sort_order')
        .eq('household_id', householdId)
        .order('sort_order'),
    ])
    if (!r.error) {
      const rows = r.data as unknown as SpendingReceipt[]
      setReceipts(rows.map((x) => ({ ...x, lines: [...x.lines].sort((a, b) => a.position - b.position) })))
      setLoaded(true)
    }
    if (!c.error) setCategories(c.data)
    if (!s.error) setStores(s.data)
  }, [householdId])

  useEffect(() => {
    // Async fetch: state is only set after the network call resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAll()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchAll()
    }
    document.addEventListener('visibilitychange', onVisible)
    const offRefresh = onRefresh(fetchAll) // pull down to refresh
    return () => {
      offRefresh()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fetchAll])

  const settle = useCallback(
    async (error: { message: string } | null): Promise<string | null> => {
      if (!error) return null
      await fetchAll()
      return navigator.onLine ? error.message : 'Du er offline. Prøv igen, når du har forbindelse.'
    },
    [fetchAll],
  )

  /** Send 1–4 photos of one receipt to the reader, clean the result and save it. */
  const readReceipt = useCallback(
    async (images: string[]): Promise<ReadResult> => {
      if (!navigator.onLine) return { error: 'Det kræver internet at læse en kvittering.' }
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (!token) return { error: 'Log ind igen.' }

      let read: ReadReceipt
      try {
        const res = await fetch('/api/receipt', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, apikey: SUPABASE_PUBLISHABLE_KEY },
          body: JSON.stringify({ images, categories: categories.map((c) => c.name) }),
        })
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) return { error: body.error ?? 'Kunne ikke læse kvitteringen. Prøv igen.' }
        read = body as unknown as ReadReceipt
      } catch {
        return { error: 'Ingen forbindelse til kvitteringslæseren. Prøv igen.' }
      }

      const clean = cleanReceipt(read, categories)
      if (clean.lines.length === 0) return { error: 'Kunne ikke læse kvitteringen – prøv i bedre lys.' }
      const store = matchStore(clean.store_name, stores)
      const receipt: Omit<SpendingReceipt, 'lines' | 'created_at'> = {
        id: crypto.randomUUID(),
        household_id: householdId,
        store_id: store?.id ?? null,
        store_name: store?.name ?? clean.store_name,
        bought_on: plausibleDate(clean.bought_on, new Date()),
        total_ore: clean.total_ore,
      }
      const dup = receipts.find((r) => isDuplicateReceipt([r], receipt))
      if (dup) return { error: 'Kvitteringen findes allerede.', existingId: dup.id }

      const { error: rErr } = await supabase.from('spending_receipts').insert(receipt)
      if (rErr) return { error: (await settle(rErr)) ?? 'Kunne ikke gemme kvitteringen.' }
      const lines = clean.lines.map((l, position) => ({ ...l, household_id: householdId, receipt_id: receipt.id, position }))
      const { data: saved, error: lErr } = await supabase
        .from('spending_lines')
        .insert(lines)
        .select('id, receipt_id, position, name, raw_text, quantity, unit, amount_ore, category_id')
      if (lErr) {
        // Don't leave a receipt without its lines behind.
        const { error: cleanupErr } = await supabase.from('spending_receipts').delete().eq('id', receipt.id)
        if (cleanupErr) console.warn('Could not remove half-saved receipt', cleanupErr)
        return { error: (await settle(lErr)) ?? 'Kunne ikke gemme kvitteringen.' }
      }
      const full: SpendingReceipt = {
        ...receipt,
        created_at: new Date().toISOString(),
        lines: (saved as SpendingLine[]).sort((a, b) => a.position - b.position),
      }
      setReceipts((list) => [full, ...list])
      return { receipt: full }
    },
    [householdId, categories, stores, receipts, settle],
  )

  const updateReceipt = useCallback(
    async (id: string, patch: Partial<Pick<SpendingReceipt, 'store_id' | 'store_name' | 'bought_on' | 'total_ore'>>) => {
      setReceipts((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)))
      const { error } = await supabase.from('spending_receipts').update(patch).eq('id', id)
      return settle(error)
    },
    [settle],
  )

  const deleteReceipt = useCallback(
    async (id: string) => {
      setReceipts((list) => list.filter((r) => r.id !== id))
      const { error } = await supabase.from('spending_receipts').delete().eq('id', id)
      return settle(error)
    },
    [settle],
  )

  const updateLine = useCallback(
    async (line: SpendingLine, patch: Partial<Pick<SpendingLine, 'name' | 'amount_ore' | 'category_id'>>) => {
      setReceipts((list) =>
        list.map((r) => (r.id === line.receipt_id ? { ...r, lines: r.lines.map((l) => (l.id === line.id ? { ...l, ...patch } : l)) } : r)),
      )
      const { error } = await supabase.from('spending_lines').update(patch).eq('id', line.id)
      return settle(error)
    },
    [settle],
  )

  const deleteLine = useCallback(
    async (line: SpendingLine) => {
      setReceipts((list) => list.map((r) => (r.id === line.receipt_id ? { ...r, lines: r.lines.filter((l) => l.id !== line.id) } : r)))
      const { error } = await supabase.from('spending_lines').delete().eq('id', line.id)
      return settle(error)
    },
    [settle],
  )

  return { loaded, receipts, categories, stores, readReceipt, updateReceipt, deleteReceipt, updateLine, deleteLine, refresh: fetchAll }
}
