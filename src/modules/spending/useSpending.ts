import { useCallback, useEffect, useState } from 'react'

/**
 * All of the spending module's data access lives in hooks like this one
 * (components never import core/supabase). Pattern: load in an effect,
 * keep an offline copy with core/storage if the data is needed in the store.
 */
export function useSpending(householdId: string) {
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    // const { data, error } = await supabase.from('spending_items').select('…').eq('household_id', householdId)
    await Promise.resolve(householdId)
    setError(null)
    setLoaded(true)
  }, [householdId])

  useEffect(() => {
    // Async fetch: state is only set after the network call resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  return { loaded, error, reload: load }
}
