import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../core/supabase'
import { load, save } from '../../core/storage'
import type { Offer } from '../../core/types'

/**
 * This week's offers from the family's stores (filled twice a week by the
 * database job `fetch-offers`). Cached on the phone so they also show offline.
 */
export function useOffers(enabled: boolean) {
  const [offers, setOffers] = useState<Offer[]>(() => load('offers', []))
  const [fetchedAt, setFetchedAt] = useState<number>(() => load('offers:at', 0))

  const refresh = useCallback(async () => {
    const { data, error } = await supabase
      .from('offers')
      .select('id, dealer_id, dealer_name, heading, description, price, pre_price, quantity_text, image_url, run_from, run_till')
      .gt('run_till', new Date().toISOString())
      .order('price', { ascending: true })
      .limit(3000)
    if (error) return
    setOffers(data)
    save('offers', data)
    const now = Date.now()
    setFetchedAt(now)
    save('offers:at', now)
  }, [])

  // A clock for filtering expired offers (ticks every minute; render stays pure).
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(t)
  }, [])

  useEffect(() => {
    if (!enabled) return
    // Offers change twice a week; refreshing every 3 hours is plenty.
    // Async fetch: state is only set after the network call resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Date.now() - fetchedAt > 3 * 3600_000) void refresh()
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - load<number>('offers:at', 0) > 3 * 3600_000) void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [enabled, fetchedAt, refresh])

  // Only offers valid right now or starting within two days.
  const current = useMemo(() => {
    const soon = now + 2 * 86400_000
    return offers.filter((o) => (!o.run_till || Date.parse(o.run_till) > now) && (!o.run_from || Date.parse(o.run_from) < soon))
  }, [offers, now])

  return { offers: current, refresh }
}

export { bestOffer, kr, matchOffers, searchOffers, storeLabel, validUntil, words } from './match'
