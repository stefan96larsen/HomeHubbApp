import { useCallback, useEffect, useRef, useState } from 'react'
import type { EconomyAccount, EconomyItem } from '../../core/economy'
import { onRefresh } from '../../core/refresh'
import { load, save } from '../../core/storage'
import { supabase } from '../../core/supabase'
import { usePageShown } from '../../ui'

const COLUMNS =
  'id, household_id, account_id, to_account_id, owner_id, member_id, kind, name, category, amount, every, start_on, pay_day, end_on, varies, created_by, created_at, updated_at'
const ACCOUNT_COLUMNS = 'id, household_id, name, owner_id, created_at, updated_at'

/** What the sheet saves; the database fills in the rest (household, author, times). */
export type EconomyDraft = Pick<
  EconomyItem,
  | 'account_id'
  | 'to_account_id'
  | 'owner_id'
  | 'member_id'
  | 'kind'
  | 'name'
  | 'category'
  | 'amount'
  | 'every'
  | 'start_on'
  | 'pay_day'
  | 'varies'
>

/** What the account sheet saves. */
export type AccountDraft = Pick<EconomyAccount, 'name' | 'owner_id'>

/**
 * Oldest first; accounts made in the same moment (0030 made Fælles and one per adult at once) with the joint ones
 * first, then by name, so Fælles leads and the order never shuffles.
 */
function sortAccounts(list: EconomyAccount[]): EconomyAccount[] {
  return [...list].sort(
    (a, b) =>
      a.created_at.localeCompare(b.created_at) ||
      Number(a.owner_id !== null) - Number(b.owner_id !== null) ||
      a.name.localeCompare(b.name, 'da'),
  )
}

const OFFLINE = 'Kræver internet. Prøv igen, når du har forbindelse.'

/**
 * The family's accounts and economy posts (RLS 0029/0030: the adults see them all).
 * Changes need the internet (rare, deliberate edits: no offline queue); the posts are cached for viewing offline.
 * No realtime: the page reads them again when it comes back on screen, on resume and on pull to refresh.
 */
export function useEconomy(householdId: string) {
  const cacheKey = `economy:${householdId}`
  const [items, setItems] = useState<EconomyItem[]>(() => load(cacheKey, []))
  const accountsKey = `economy-accounts:${householdId}`
  const [accounts, setAccounts] = useState<EconomyAccount[]>(() => load(accountsKey, []))
  // Both cached (an app from before 0030 cached posts only: it shows "Henter…", not "no accounts", until the first load).
  const [loaded, setLoaded] = useState(
    () => load<EconomyItem[] | null>(cacheKey, null) !== null && load<EconomyAccount[] | null>(accountsKey, null) !== null,
  )
  /** The last load failed (no signal): with nothing cached, the page says so instead of loading forever. */
  const [failed, setFailed] = useState(false)
  // Only what the server has confirmed is kept for offline (never the empty start before the first load).
  useEffect(() => {
    if (!loaded) return
    save(cacheKey, items)
    save(accountsKey, accounts)
  }, [cacheKey, items, accountsKey, accounts, loaded])
  /** Bumped by every change made on this phone; a load that started before one is outdated. */
  const changeSeq = useRef(0)

  const fetchAll = useCallback(async () => {
    const seq = changeSeq.current
    const [posts, accs] = await Promise.all([
      supabase.from('economy_items').select(COLUMNS).eq('household_id', householdId).order('start_on'),
      supabase.from('economy_accounts').select(ACCOUNT_COLUMNS).eq('household_id', householdId).order('created_at').order('id'),
    ])
    const error = posts.error ?? accs.error
    if (error || !posts.data || !accs.data) {
      console.warn('Could not load economy posts', error)
      setFailed(true)
      return
    }
    setFailed(false)
    if (changeSeq.current !== seq) return
    setItems(posts.data)
    setAccounts(sortAccounts(accs.data))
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
    async (id: string, draft: EconomyDraft, version: string | null): Promise<string | null> => {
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
      if (error?.code === '23505') return saveOver(id, draft, null)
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

  const settleAccounts = useCallback(
    (error: { message: string; code?: string } | null, apply: (list: EconomyAccount[]) => EconomyAccount[]): string | null => {
      changeSeq.current += 1
      if (error) {
        if (error.code === '23505') return 'Der findes allerede en konto med det navn.'
        if (error.code === '23503') return 'Kontoen har stadig poster. Flyt eller slet dem først.'
        return navigator.onLine ? 'Det blev ikke gemt. Prøv igen.' : OFFLINE
      }
      setAccounts(apply)
      void fetchAll()
      return null
    },
    [fetchAll],
  )

  const updateAccount = useCallback(
    async (id: string, draft: AccountDraft): Promise<string | null> => {
      const { data, error } = await supabase.from('economy_accounts').update(draft).eq('id', id).select(ACCOUNT_COLUMNS)
      if (!error && data.length === 0) {
        await fetchAll()
        return 'Kontoen findes ikke længere. Den er måske slettet på en anden telefon.'
      }
      return settleAccounts(error, (list) => list.map((a) => (a.id === id && data?.[0] ? data[0] : a)))
    },
    [fetchAll, settleAccounts],
  )

  const removeAccount = useCallback(
    async (id: string): Promise<string | null> => {
      const { error } = await supabase.from('economy_accounts').delete().eq('id', id)
      return settleAccounts(error, (list) => list.filter((a) => a.id !== id))
    },
    [settleAccounts],
  )

  /** Adds an account (`id` made once per sheet; a resent insert that already got in counts as saved). */
  const addAccount = useCallback(
    async (id: string, draft: AccountDraft): Promise<string | null> => {
      const { data, error } = await supabase
        .from('economy_accounts')
        .insert({ ...draft, id, household_id: householdId })
        .select(ACCOUNT_COLUMNS)
        .single()
      if (error?.code === '23505') {
        // Either this account already got in (answer lost) or another one has the name.
        const { data: mine, error: checkError } = await supabase.from('economy_accounts').select('id').eq('id', id)
        if (checkError) return settleAccounts(checkError, (list) => list)
        if (mine.length) return updateAccount(id, draft)
        return 'Der findes allerede en konto med det navn.'
      }
      return settleAccounts(error, (list) => (data ? sortAccounts([...list.filter((a) => a.id !== id), data]) : list))
    },
    [householdId, settleAccounts, updateAccount],
  )

  return { items, accounts, loaded, failed, add, update, remove, addAccount, updateAccount, removeAccount }
}
