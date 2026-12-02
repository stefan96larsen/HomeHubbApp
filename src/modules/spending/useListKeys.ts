import { useCallback, useEffect, useState } from 'react'
import { openListKeys, refreshListCache } from '../../core/listCache'
import { onRefresh } from '../../core/refresh'

/**
 * What is on the shopping list and not bought (nameKeys), for "På listen" in Jeres rytme. Read from a
 * fresh list when Forbrug opens, when the app comes back and on pull to refresh (the offline copy may be
 * days old if Indkøb hasn't been opened); `reload()` after adding something.
 */
export function useListKeys(householdId: string): { keys: Set<string>; reload: () => void } {
  const [keys, setKeys] = useState(() => openListKeys(householdId))
  const reload = useCallback(() => setKeys(openListKeys(householdId)), [householdId])
  useEffect(() => {
    let live = true
    const fetchList = async () => {
      if (!navigator.onLine) return
      await refreshListCache(householdId)
      if (live) setKeys(openListKeys(householdId))
    }
    void fetchList()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchList()
    }
    document.addEventListener('visibilitychange', onVisible)
    const offRefresh = onRefresh(fetchList)
    return () => {
      live = false
      offRefresh()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [householdId])
  return { keys, reload }
}
