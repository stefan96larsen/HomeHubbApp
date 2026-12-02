import { useCallback, useEffect, useRef, useState } from 'react'
import { openListKeys, refreshListCache } from '../../core/listCache'
import { onRefresh } from '../../core/refresh'
import { usePageShown } from '../../ui'

/**
 * What is on the shopping list and not bought (nameKeys), for "På listen" in Jeres rytme. Read from a
 * fresh list when Forbrug opens or is swiped back to, when the app comes back and on pull to refresh (the offline copy may be
 * days old if Indkøb hasn't been opened); `reload()` after adding something.
 */
export function useListKeys(householdId: string): { keys: Set<string>; reload: () => void } {
  const [keys, setKeys] = useState(() => openListKeys(householdId))
  const reload = useCallback(() => setKeys(openListKeys(householdId)), [householdId])
  const fetchRef = useRef<() => Promise<void>>(async () => {})
  usePageShown(() => void fetchRef.current())
  useEffect(() => {
    let live = true
    const fetchList = async () => {
      if (!navigator.onLine) return
      await refreshListCache(householdId)
      if (live) setKeys(openListKeys(householdId))
    }
    fetchRef.current = fetchList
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
