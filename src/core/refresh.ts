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
