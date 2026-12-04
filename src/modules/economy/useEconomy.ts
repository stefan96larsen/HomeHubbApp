import { useCallback, useEffect, useRef, useState } from 'react'
import type { EconomyItem } from '../../core/economy'
import { onRefresh } from '../../core/refresh'
import { load, save } from '../../core/storage'
import { supabase } from '../../core/supabase'
import { usePageShown } from '../../ui'

const COLUMNS =
  'id, household_id, owner_id, member_id, kind, name, category, amount, every, start_on, end_on, varies, created_by, created_at, updated_at'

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
  // Only what the server has confirmed is kept for offline (never the empty start before the first load).
  useEffect(() => {
    if (loaded) save(cacheKey, items)
  }, [cacheKey, items, loaded])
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

  /**
   * After a write: the row the server confirmed is shown at once (so a failed reread can't hide a saved change), then
   * everything is read again. On failure: the message to show.
   */
  const settle = useCallback(
    (error: { message: string } | null, apply: (list: EconomyItem[]) => EconomyItem[]): string | null => {
      changeSeq.current += 1
      if (error) return navigator.onLine ? 'Det blev ikke gemt. Prøv igen.' : OFFLINE
      setItems(apply)
      setLoaded(true)
      void fetchAll()
      return null
    },
    [fetchAll],
  )

  const GONE = 'Posten findes ikke længere. Den er måske slettet på en anden telefon.'
  const CHANGED = 'Posten er lige blevet ændret på en anden telefon. Luk og åbn den igen for at se ændringen.'

  /**
   * Saves the draft over an existing row, but only over the version the sheet was opened with (`version` =
   * its updated_at; null = our own post from this sheet). No row changed: it was changed or deleted on another phone
   * (or you're no longer an adult): the list is read again and the sheet says so, instead of overwriting.
   */
  const saveOver = useCallback(
    async (id: string, draft: Omit<EconomyDraft, 'owner_id'>, version: string | null): Promise<string | null> => {
      let query = supabase.from('economy_items').update(draft).eq('id', id)
      if (version) query = query.eq('updated_at', version)
      const { data, error } = await query.select(COLUMNS)
      if (!error && data.length === 0) {
        changeSeq.current += 1
        const { data: still } = await supabase.from('economy_items').select('id').eq('id', id)
        await fetchAll()
        return still?.length ? CHANGED : GONE
      }
      return settle(error, (list) => list.map((it) => (it.id === id && data?.[0] ? data[0] : it)))
    },
    [fetchAll, settle],
  )

  /**
   * `id` is made once per sheet. If the post was saved but the answer got lost, Gem again finds it there (23505) and
   * saves the sheet over it, so it is neither saved twice nor left with what was sent the first time.
   */
  const add = useCallback(
    async (id: string, draft: EconomyDraft): Promise<string | null> => {
      const { data, error } = await supabase
        .from('economy_items')
        .insert({ ...draft, id, household_id: householdId })
        .select(COLUMNS)
        .single()
      if (error?.code === '23505') {
        const { owner_id: _owner, ...rest } = draft
        return saveOver(id, rest, null)
      }
      return settle(error, (list) => (data ? [...list.filter((it) => it.id !== id), data] : list))
    },
    [householdId, saveOver, settle],
  )

  const update = saveOver

  const remove = useCallback(
    async (id: string): Promise<string | null> => {
      const { error } = await supabase.from('economy_items').delete().eq('id', id)
      return settle(error, (list) => list.filter((it) => it.id !== id))
    },
    [settle],
  )

  return { items, loaded, failed, add, update, remove }
}
