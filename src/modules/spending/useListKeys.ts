import { useCallback, useState } from 'react'
import { openListKeys, refreshListCache } from '../../core/listCache'
import { useRefetchOn } from '../../core/refresh'
import { usePageShown } from '../../ui'

/**
 * What is on the shopping list and not bought (nameKeys), for "På listen" in Jeres rytme. Read from a
 * fresh list when Forbrug opens or is swiped back to, when the app comes back and on pull to refresh (the offline copy may be
 * days old if Indkøb hasn't been opened); `reload()` after adding something.
 */
export function useListKeys(householdId: string): { keys: Set<string>; reload: () => void } {
  const [keys, setKeys] = useState(() => openListKeys(householdId))
  const reload = useCallback(() => setKeys(openListKeys(householdId)), [householdId])
  const fetchList = useCallback(async () => {
    if (!navigator.onLine) return
    await refreshListCache(householdId)
    setKeys(openListKeys(householdId))
  }, [householdId])
  useRefetchOn(fetchList, { mount: true, resume: true, refresh: true })
  usePageShown(() => void fetchList())
  return { keys, reload }
}
