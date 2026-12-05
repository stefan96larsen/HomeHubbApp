import { useEffect } from 'react'

/**
 * "Pull down to refresh": the shell asks, every module that has data answers.
 * Modules register a loader with onRefresh() (in their use*.ts hook); the shell
 * calls requestRefresh() and waits until all of them are done.
 */
type Loader = () => Promise<unknown>

const loaders = new Set<Loader>()

/** Register a loader; returns the unsubscribe function (use it as an effect cleanup). */
export function onRefresh(load: Loader): () => void {
  loaders.add(load)
  return () => {
    loaders.delete(load)
  }
}

/** Run every registered loader; resolves when all are done (a failing one doesn't stop the others). */
export async function requestRefresh(): Promise<void> {
  await Promise.allSettled([...loaders].map((load) => load()))
}

/**
 * Reads a page's data again on the triggers it asks for: `mount` (now, and whenever `load` changes), `resume` (the app
 * comes back to the front; iOS freezes it in the background) and `refresh` (pull down to refresh, which waits for it).
 * Coming back to a page that stayed mounted is `usePageShown` from ui (core can't import ui). `load` must be stable
 * (`useCallback`): a new one reads again and registers again.
 */
export function useRefetchOn(load: Loader, on: { mount?: boolean; resume?: boolean; refresh?: boolean }) {
  const { mount = false, resume = false, refresh = false } = on
  useEffect(() => {
    if (mount) void load()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    if (resume) document.addEventListener('visibilitychange', onVisible)
    const offRefresh = refresh ? onRefresh(load) : undefined
    return () => {
      offRefresh?.()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load, mount, resume, refresh])
}
