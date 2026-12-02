import { useCallback, useEffect, useRef, useState } from 'react'
import { SUPABASE_PUBLISHABLE_KEY } from '../../core/config'
import { load, save } from '../../core/storage'
import { dataUrlToBlob, shrinkToBlob } from '../../core/image'
import { onRefresh } from '../../core/refresh'
import { usePageShown } from '../../ui'
import { supabase } from '../../core/supabase'
import type { Category, Store } from '../../core/types'
import { PHOTO_BUCKET, PHOTO_MAX_SIDE, PHOTO_QUALITY, photoPath, photosExpired, photosToDelete, type StoredPhoto } from './photos'
import { cleanReceipt, isDuplicateReceipt, matchStore, plausibleDate } from './receipt'
import type { PaymentCard, ReadReceipt, SpendingLine, SpendingReceipt } from './types'

const RECEIPT_COLUMNS =
  'id, household_id, store_id, store_name, bought_on, total_ore, created_at, photo_paths, card_id, lines:spending_lines(id, receipt_id, position, name, raw_text, quantity, unit, amount_ore, category_id)'

/** Result of reading photos: the saved receipt, or a message for the user. */
export type ReadResult = { receipt: SpendingReceipt; photoSaved: boolean; cardGone: boolean } | { error: string; existingId?: string }

const CARD_GONE = 'Kortet er slettet på en anden telefon.'

/**
 * Receipts and spending. Reading needs internet (the photo goes to the receipt
 * Worker); viewing works offline from a cached copy. Every write is awaited,
 * shown at once, and undone by a refetch if the server refuses it.
 */
export function useSpending(householdId: string) {
  // Receipts cached by an older app version have no photo_paths yet.
  const [receipts, setReceipts] = useState<SpendingReceipt[]>(() =>
    load<SpendingReceipt[]>(`receipts:${householdId}`, []).map((r) => ({
      ...r,
      photo_paths: r.photo_paths ?? [],
      card_id: r.card_id ?? null,
    })),
  )
  const [cards, setCards] = useState<PaymentCard[]>(() => load(`spending-cards:${householdId}`, []))
  const [categories, setCategories] = useState<Category[]>(() => load(`spending-categories:${householdId}`, []))
  const [stores, setStores] = useState<Store[]>(() => load(`spending-stores:${householdId}`, []))
  const [loaded, setLoaded] = useState(() => load<SpendingReceipt[] | null>(`receipts:${householdId}`, null) !== null)
  /**
   * Receipts before this day may be missing (null = none are): the offline copy keeps only the last
   * CACHE_DAYS, and the database answer stops at 2,000 receipts. Comparisons that reach further back
   * than this must not be shown.
   */
  const [historyFrom, setHistoryFrom] = useState<string | null>(() => cacheSince())

  // The offline copy keeps about 13 months without the raw printed text: years of receipts would
  // otherwise fill Safari's ~5 MB localStorage and stop the shopping list's own copy from saving.
  useEffect(() => save(`receipts:${householdId}`, forCache(receipts)), [householdId, receipts])
  /** Bumped by every change made on this phone; a load that started before one is outdated. */
  const changeSeqRef = useRef(0)
  const local = useCallback((apply: (list: SpendingReceipt[]) => SpendingReceipt[]) => {
    changeSeqRef.current += 1
    setReceipts(apply)
  }, [])
  useEffect(() => save(`spending-categories:${householdId}`, categories), [householdId, categories])
  useEffect(() => save(`spending-stores:${householdId}`, stores), [householdId, stores])
  useEffect(() => save(`spending-cards:${householdId}`, cards), [householdId, cards])

  /**
   * Photos are kept 30 days. Once per app start, whoever opens Forbrug sweeps the household's
   * photo folder: expired photos, photos of deleted receipts and leftovers of failed uploads are
   * removed (see photosToDelete). It works from what is in storage, so a delete that failed
   * earlier is simply retried. No background job and no server key involved.
   */
  const swept = useRef(false)
  const sweepPhotos = useCallback(async () => {
    if (swept.current) return
    swept.current = true
    const bucket = supabase.storage.from(PHOTO_BUCKET)
    const { data: folders, error } = await bucket.list(householdId, { limit: 1000 })
    if (error) {
      swept.current = false
      console.warn('Could not list receipt photos', error)
      return
    }
    const files: StoredPhoto[] = []
    for (const folder of folders) {
      const { data, error: fErr } = await bucket.list(`${householdId}/${folder.name}`, { limit: 10 })
      if (fErr) continue
      for (const f of data)
        files.push({ path: `${householdId}/${folder.name}/${f.name}`, receiptId: folder.name, createdAt: f.created_at ?? '' })
    }
    // Look up exactly the receipts that have photo folders (the loaded list may be cut off by the
    // 2,000-row limit): a receipt missing here really is deleted. If the lookup fails, delete nothing.
    const ids = [...new Set(files.map((f) => f.receiptId))].filter((id) => /^[0-9a-f-]{36}$/i.test(id))
    const known = new Map<string, { created_at: string; photo_paths: string[] }>()
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error: qErr } = await supabase
        .from('spending_receipts')
        .select('id, created_at, photo_paths')
        .in('id', ids.slice(i, i + 200))
      if (qErr) {
        swept.current = false
        console.warn('Could not check receipts for photo cleanup', qErr)
        return
      }
      for (const r of data as { id: string; created_at: string; photo_paths: string[] | null }[])
        known.set(r.id, { created_at: r.created_at, photo_paths: r.photo_paths ?? [] })
    }
    const now = new Date()
    const remove = photosToDelete(
      files.filter((f) => ids.includes(f.receiptId)),
      known,
      now,
    )
    if (remove.length) {
      const { error: rmErr } = await bucket.remove(remove)
      if (rmErr) {
        console.warn('Could not delete old receipt photos', rmErr)
        return
      }
    }
    // Expired receipts no longer point at photos.
    for (const [id, r] of known) {
      if (!r.photo_paths.length || !photosExpired(r.created_at, now)) continue
      const { error: uErr } = await supabase.from('spending_receipts').update({ photo_paths: [] }).eq('id', id)
      if (uErr) console.warn('Could not clear photo paths', uErr)
      else local((list) => list.map((x) => (x.id === id ? { ...x, photo_paths: [] } : x)))
    }
  }, [householdId, local])

  const fetchAll = useCallback(async () => {
    const startSeq = changeSeqRef.current
    const [r, c, s, k] = await Promise.all([
      supabase
        .from('spending_receipts')
        .select(RECEIPT_COLUMNS)
        .eq('household_id', householdId)
        .order('bought_on', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(RECEIPT_LIMIT),
      supabase.from('categories').select('id, household_id, name, emoji, sort_order').eq('household_id', householdId).order('sort_order'),
      supabase
        .from('stores')
        .select('id, household_id, name, category_order, sort_order')
        .eq('household_id', householdId)
        .order('sort_order'),
      supabase
        .from('payment_cards')
        .select('id, household_id, name, is_default, sort_order')
        .eq('household_id', householdId)
        .order('sort_order')
        .order('created_at'),
    ])
    // Changed on this phone while loading (an edit, a new scan): this answer is older, so keep what's shown.
    if (!r.error && changeSeqRef.current === startSeq) {
      const rows = r.data as unknown as SpendingReceipt[]
      setReceipts(
        rows.map((x) => ({
          ...x,
          photo_paths: x.photo_paths ?? [],
          card_id: x.card_id ?? null,
          lines: [...x.lines].sort((a, b) => a.position - b.position),
        })),
      )
      setLoaded(true)
      setHistoryFrom(rows.length >= RECEIPT_LIMIT ? (rows[rows.length - 1]?.bought_on ?? null) : null)
      void sweepPhotos()
    }
    if (!c.error) setCategories(c.data)
    if (!s.error) setStores(s.data)
    if (!k.error) setCards(k.data)
  }, [householdId, sweepPhotos])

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
  // No realtime here: coming back to Forbrug (it stays mounted between swipes) reads it again.
  usePageShown(() => void fetchAll())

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
          // The receipt may have been deleted on another phone meanwhile: require that the row was updated.
          const { data, error } = await supabase.from('spending_receipts').update({ photo_paths: paths }).eq('id', receiptId).select('id')
          if (!error && data.length === 1) return paths
          console.warn('Could not save photo paths', error ?? 'receipt is gone')
        } else console.warn('Could not upload receipt photo', failed.error)
        // Don't leave files behind that nothing points to (if this fails too, the next sweep removes them).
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
    async (images: string[], cardId: string | null, signal?: AbortSignal): Promise<ReadResult> => {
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
          signal,
        })
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) return { error: body.error ?? 'Kunne ikke læse kvitteringen. Prøv igen.' }
        read = body as unknown as ReadReceipt
      } catch {
        return { error: 'Ingen forbindelse til kvitteringslæseren. Prøv igen.' }
      }
      // Cancelled while the reader worked: save nothing.
      if (signal?.aborted) return { error: 'Annulleret.' }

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
        card_id: cardId && cards.some((c) => c.id === cardId) ? cardId : null,
      }
      const dup = receipts.find((r) => isDuplicateReceipt([r], receipt))
      if (dup) return { error: 'Kvitteringen findes allerede.', existingId: dup.id }

      let { error: rErr } = await supabase.from('spending_receipts').insert(receipt)
      // The card was deleted on another phone meanwhile: keep the receipt, just without the card.
      const cardGone = rErr?.code === '23503' && receipt.card_id !== null
      if (cardGone) {
        receipt.card_id = null
        ;({ error: rErr } = await supabase.from('spending_receipts').insert(receipt))
      }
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
      local((list) => [full, ...list])
      // Keep a small copy of the photos for 30 days. The receipt is already saved; a failed
      // upload only means no photo to look at later.
      const photo_paths = await keepPhotos(receipt.id, images)
      if (photo_paths.length) {
        full.photo_paths = photo_paths
        local((list) => list.map((x) => (x.id === receipt.id ? { ...x, photo_paths } : x)))
      }
      // Reload the cards (one is gone) only now that the receipt and its lines are saved.
      if (cardGone) await fetchAll()
      return { receipt: full, photoSaved: photo_paths.length > 0, cardGone }
    },
    [householdId, categories, stores, cards, receipts, settle, keepPhotos, fetchAll, local],
  )

  const updateReceipt = useCallback(
    async (id: string, patch: Partial<Pick<SpendingReceipt, 'store_id' | 'store_name' | 'bought_on' | 'total_ore' | 'card_id'>>) => {
      local((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)))
      const { error } = await supabase.from('spending_receipts').update(patch).eq('id', id)
      const settled = await settle(error)
      return error?.code === '23503' && navigator.onLine ? CARD_GONE : settled
    },
    [settle, local],
  )

  const deleteReceipt = useCallback(
    async (id: string) => {
      const paths = receipts.find((r) => r.id === id)?.photo_paths ?? []
      local((list) => list.filter((r) => r.id !== id))
      const { error } = await supabase.from('spending_receipts').delete().eq('id', id)
      // Photos only once the receipt is really gone; if this fails, the next sweep finds them as orphans.
      if (!error && paths.length) {
        const { error: rmErr } = await supabase.storage.from(PHOTO_BUCKET).remove(paths)
        if (rmErr) console.warn('Could not delete receipt photos', rmErr)
      }
      return settle(error)
    },
    [settle, receipts, local],
  )

  const updateLine = useCallback(
    async (line: SpendingLine, patch: Partial<Pick<SpendingLine, 'name' | 'amount_ore' | 'category_id'>>) => {
      local((list) =>
        list.map((r) => (r.id === line.receipt_id ? { ...r, lines: r.lines.map((l) => (l.id === line.id ? { ...l, ...patch } : l)) } : r)),
      )
      const { error } = await supabase.from('spending_lines').update(patch).eq('id', line.id)
      return settle(error)
    },
    [settle, local],
  )

  /** Undo for a deleted line: puts it back with its own id and position. */
  const restoreLine = useCallback(
    async (line: SpendingLine) => {
      local((list) =>
        list.map((r) => (r.id === line.receipt_id ? { ...r, lines: [...r.lines, line].sort((a, b) => a.position - b.position) } : r)),
      )
      const { error } = await supabase.from('spending_lines').insert({ ...line, household_id: householdId })
      return settle(error)
    },
    [householdId, settle, local],
  )

  const deleteLine = useCallback(
    async (line: SpendingLine) => {
      local((list) => list.map((r) => (r.id === line.receipt_id ? { ...r, lines: r.lines.filter((l) => l.id !== line.id) } : r)))
      const { error } = await supabase.from('spending_lines').delete().eq('id', line.id)
      return settle(error)
    },
    [settle, local],
  )

  /** Makes one card the default (null: no default), all in one database step. */
  const setDefaultCard = useCallback(
    async (id: string | null): Promise<string | null> => {
      setCards((list) => list.map((c) => ({ ...c, is_default: c.id === id })))
      const { error } = await supabase.rpc('spending_set_default_card', { p_household: householdId, p_card: id })
      const settled = await settle(error)
      return error?.code === 'P0002' && navigator.onLine ? CARD_GONE : settled
    },
    [householdId, settle],
  )

  /** A new card. `saved` tells whether the card itself was stored, even if making it the default failed. */
  const addCard = useCallback(
    async (name: string, makeDefault: boolean): Promise<{ saved: boolean; error: string | null }> => {
      const card: PaymentCard = {
        id: crypto.randomUUID(),
        household_id: householdId,
        name,
        is_default: false,
        sort_order: cards.length ? Math.max(...cards.map((c) => c.sort_order)) + 1 : 0,
      }
      setCards((list) => [...list, card])
      const { error } = await supabase.from('payment_cards').insert(card)
      if (error) {
        // Undo here: offline, settle() can't reload, and the unsaved card would block a retry as a "duplicate".
        setCards((list) => list.filter((c) => c.id !== card.id))
        return { saved: false, error: cardError(await settle(error), error) }
      }
      return { saved: true, error: makeDefault ? await setDefaultCard(card.id) : null }
    },
    [householdId, cards, settle, setDefaultCard],
  )

  const renameCard = useCallback(
    async (id: string, name: string): Promise<string | null> => {
      setCards((list) => list.map((c) => (c.id === id ? { ...c, name } : c)))
      const { data, error } = await supabase.from('payment_cards').update({ name }).eq('id', id).select('id')
      if (error) return cardError(await settle(error), error)
      if (data.length === 0) {
        await fetchAll()
        return CARD_GONE
      }
      return null
    },
    [settle, fetchAll],
  )

  /** Deletes a card; its receipts stay and simply lose the card (the database clears card_id). */
  const deleteCard = useCallback(
    async (id: string): Promise<string | null> => {
      setCards((list) => list.filter((c) => c.id !== id))
      local((list) => list.map((r) => (r.card_id === id ? { ...r, card_id: null } : r)))
      const { error } = await supabase.from('payment_cards').delete().eq('id', id)
      return settle(error)
    },
    [settle, local],
  )

  return {
    loaded,
    cards,
    addCard,
    renameCard,
    setDefaultCard,
    deleteCard,
    receipts,
    historyFrom,
    categories,
    stores,
    readReceipt,
    photoUrls,
    updateReceipt,
    deleteReceipt,
    updateLine,
    restoreLine,
    deleteLine,
    refresh: fetchAll,
  }
}

/** settle()'s message, but in words for the unique-name rule (online only: offline keeps settle's message). */
function cardError(settled: string | null, error: { code?: string; message: string }): string | null {
  return navigator.onLine && error.code === '23505' ? 'Der findes allerede et kort med det navn.' : settled
}

const CACHE_DAYS = 400
const RECEIPT_LIMIT = 2000

const cacheSince = () => new Date(Date.now() - CACHE_DAYS * 86_400_000).toISOString().slice(0, 10)

/** What the offline copy keeps: recent receipts, without the raw printed text. */
function forCache(receipts: SpendingReceipt[]): SpendingReceipt[] {
  const since = cacheSince()
  return receipts.filter((r) => r.bought_on >= since).map((r) => ({ ...r, lines: r.lines.map((l) => ({ ...l, raw_text: null })) }))
}
