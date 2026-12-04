import { useCallback, useEffect, useRef, useState } from 'react'
import type { EconomyItem } from '../../core/economy'
import { onRefresh } from '../../core/refresh'
import { load, save } from '../../core/storage'
import { supabase } from '../../core/supabase'
import { usePageShown } from '../../ui'

const COLUMNS =
  'id, household_id, owner_id, member_id, kind, name, category, amount, every, start_on, end_on, varies, created_by, created_at'

/** What the sheet saves; the database fills in the rest (household, author, times). */
export type EconomyDraft = Pick<
  EconomyItem,
  'owner_id' | 'member_id' | 'kind' | 'name' | 'category' | 'amount' | 'every' | 'start_on' | 'varies'
>

const OFFLINE = 'Kræver internet. Prøv igen, når du har forbindelse.'

/**
 * The family's economy posts that this person may see (RLS: fælles for the adults, personal for their owner).
 * Changes need the internet (rare, deliberate edits: no offline queue); the posts are cached for viewing offline.
 * No realtime: the page reads them again when it comes back on screen, on resume and on pull to refresh.
 */
export function useEconomy(householdId: string) {
  const cacheKey = `economy:${householdId}`
  const [items, setItems] = useState<EconomyItem[]>(() => load(cacheKey, []))
  const [loaded, setLoaded] = useState(() => load<EconomyItem[] | null>(cacheKey, null) !== null)
  /** The last load failed (no signal): with nothing cached, the page says so instead of loading forever. */
  const [failed, setFailed] = useState(false)
  useEffect(() => save(cacheKey, items), [cacheKey, items])
  /** Bumped by every change made on this phone; a load that started before one is outdated. */
  const changeSeq = useRef(0)

  const fetchAll = useCallback(async () => {
    const seq = changeSeq.current
    const { data, error } = await supabase.from('economy_items').select(COLUMNS).eq('household_id', householdId).order('start_on')
    if (error) {
      console.warn('Could not load economy posts', error)
      setFailed(true)
      return
    }
    setFailed(false)
    if (changeSeq.current !== seq) return
    setItems(data)
    setLoaded(true)
  }, [householdId])

  useEffect(() => {
    // Async fetch: state is only set after the network call resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAll()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchAll()
    }
    document.addEventListener('visibilitychange', onVisible)
    const offRefresh = onRefresh(fetchAll)
    return () => {
      offRefresh()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fetchAll])
  usePageShown(() => void fetchAll())

  /** After a write: on success the list is read again; on failure the message to show. */
  const settle = useCallback(
    async (error: { message: string } | null): Promise<string | null> => {
      changeSeq.current += 1
      if (error) return navigator.onLine ? 'Det blev ikke gemt. Prøv igen.' : OFFLINE
      await fetchAll()
      return null
    },
    [fetchAll],
  )

  /**
   * `id` is made once per sheet, so tapping Gem again after an answer was lost on the way (the post was saved) finds
   * it saved instead of saving it twice.
   */
  const add = useCallback(
    async (id: string, draft: EconomyDraft): Promise<string | null> => {
      const { error } = await supabase.from('economy_items').insert({ ...draft, id, household_id: householdId })
      return settle(error?.code === '23505' ? null : error)
    },
    [householdId, settle],
  )

  /** No row changed means it was deleted on another phone (or you are no longer an adult): say so, don't pretend. */
  const update = useCallback(
    async (id: string, draft: Omit<EconomyDraft, 'owner_id'>): Promise<string | null> => {
      const { data, error } = await supabase.from('economy_items').update(draft).eq('id', id).select('id')
      if (!error && data.length === 0) {
        changeSeq.current += 1
        await fetchAll()
        return 'Posten findes ikke længere. Den er måske slettet på en anden telefon.'
      }
      return settle(error)
    },
    [fetchAll, settle],
  )

  const remove = useCallback(
    async (id: string): Promise<string | null> => {
      const { error } = await supabase.from('economy_items').delete().eq('id', id)
      return settle(error)
    },
    [settle],
  )

  return { items, loaded, failed, add, update, remove }
}
