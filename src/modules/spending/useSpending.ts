import { useCallback, useEffect, useState } from 'react'
import { SUPABASE_PUBLISHABLE_KEY } from '../../core/config'
import { load, save } from '../../core/storage'
import { dataUrlToBlob, shrinkToBlob } from '../../core/image'
import { onRefresh } from '../../core/refresh'
import { supabase } from '../../core/supabase'
import type { Category, Store } from '../../core/types'
import { PHOTO_BUCKET, PHOTO_MAX_SIDE, PHOTO_QUALITY, photoPath, photosExpired } from './photos'
import { cleanReceipt, isDuplicateReceipt, matchStore, plausibleDate } from './receipt'
import type { ReadReceipt, SpendingLine, SpendingReceipt } from './types'

const RECEIPT_COLUMNS =
  'id, household_id, store_id, store_name, bought_on, total_ore, created_at, photo_paths, lines:spending_lines(id, receipt_id, position, name, raw_text, quantity, unit, amount_ore, category_id)'

/** Result of reading photos: the saved receipt, or a message for the user. */
export type ReadResult = { receipt: SpendingReceipt; photoSaved: boolean } | { error: string; existingId?: string }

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

  /**
   * Photos are kept 30 days. Whoever opens Forbrug after that deletes them (files first, then
   * the paths), so there is no background job and no server key involved.
   */
  const deleteOldPhotos = useCallback(async (rows: Pick<SpendingReceipt, 'id' | 'created_at' | 'photo_paths'>[]) => {
    const now = new Date()
    for (const r of rows) {
      if (!r.photo_paths?.length || !photosExpired(r.created_at, now)) continue
      const { error } = await supabase.storage.from(PHOTO_BUCKET).remove(r.photo_paths)
      if (error) {
        console.warn('Could not delete old receipt photos', error)
        return
      }
      const { error: uErr } = await supabase.from('spending_receipts').update({ photo_paths: [] }).eq('id', r.id)
      if (uErr) console.warn('Could not clear photo paths', uErr)
      setReceipts((list) => list.map((x) => (x.id === r.id ? { ...x, photo_paths: [] } : x)))
    }
  }, [])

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
      setReceipts(
        rows.map((x) => ({ ...x, photo_paths: x.photo_paths ?? [], lines: [...x.lines].sort((a, b) => a.position - b.position) })),
      )
      setLoaded(true)
      void deleteOldPhotos(rows)
    }
    if (!c.error) setCategories(c.data)
    if (!s.error) setStores(s.data)
  }, [householdId, deleteOldPhotos])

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

  /** Upload small copies of the pages; returns the stored paths ([] if anything failed). */
  const keepPhotos = useCallback(
    async (receiptId: string, images: string[]): Promise<string[]> => {
      try {
        const paths = images.map((_, n) => photoPath(householdId, receiptId, n))
        const blobs = await Promise.all(images.map(async (img) => shrinkToBlob(await dataUrlToBlob(img), PHOTO_MAX_SIDE, PHOTO_QUALITY)))
        const uploads = await Promise.all(
          blobs.map((blob, n) => supabase.storage.from(PHOTO_BUCKET).upload(paths[n], blob, { contentType: 'image/jpeg', upsert: false })),
        )
        const failed = uploads.find((u) => u.error)
        if (!failed) {
          const { error } = await supabase.from('spending_receipts').update({ photo_paths: paths }).eq('id', receiptId)
          if (!error) return paths
          console.warn('Could not save photo paths', error)
        } else console.warn('Could not upload receipt photo', failed.error)
        // Don't leave files behind that nothing points to.
        const { error: rmErr } = await supabase.storage.from(PHOTO_BUCKET).remove(paths)
        if (rmErr) console.warn('Could not remove partial upload', rmErr)
      } catch (e) {
        console.warn('Could not prepare receipt photo', e)
      }
      return []
    },
    [householdId],
  )

  /** Short-lived links to look at a receipt's photos (private bucket). */
  const photoUrls = useCallback(async (paths: string[]): Promise<string[] | { error: string }> => {
    const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 600)
    if (error) return { error: navigator.onLine ? 'Kunne ikke hente billedet.' : 'Billedet kan kun ses med internet.' }
    return data.map((d) => d.signedUrl).filter((u): u is string => !!u)
  }, [])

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
        photo_paths: [],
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
      // Keep a small copy of the photos for 30 days. The receipt is already saved; a failed
      // upload only means no photo to look at later.
      const photo_paths = await keepPhotos(receipt.id, images)
      if (photo_paths.length) {
        full.photo_paths = photo_paths
        setReceipts((list) => list.map((x) => (x.id === receipt.id ? { ...x, photo_paths } : x)))
      }
      return { receipt: full, photoSaved: photo_paths.length > 0 }
    },
    [householdId, categories, stores, receipts, settle, keepPhotos],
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
      const paths = receipts.find((r) => r.id === id)?.photo_paths ?? []
      setReceipts((list) => list.filter((r) => r.id !== id))
      const { error } = await supabase.from('spending_receipts').delete().eq('id', id)
      if (!error && paths.length) {
        const { error: rmErr } = await supabase.storage.from(PHOTO_BUCKET).remove(paths)
        if (rmErr) console.warn('Could not delete receipt photos', rmErr)
      }
      return settle(error)
    },
    [settle, receipts],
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

  return {
    loaded,
    receipts,
    categories,
    stores,
    readReceipt,
    photoUrls,
    updateReceipt,
    deleteReceipt,
    updateLine,
    deleteLine,
    refresh: fetchAll,
  }
}
