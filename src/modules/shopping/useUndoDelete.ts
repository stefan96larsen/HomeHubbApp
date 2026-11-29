import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

interface Pending {
  ids: string[]
  label: string
}

/**
 * Delete with "Fortryd" (undo): rows disappear at once but are only really
 * deleted after a few seconds, when the next delete starts, or when the app is
 * put in the background. Until then the toast offers to bring them back.
 * Nothing is lost if the app is killed in between: the rows simply stay.
 */
export function useUndoDelete(commit: (ids: string[]) => void, delayMs = 4500) {
  const [pending, setPending] = useState<Pending | null>(null)
  const pendingRef = useRef<Pending | null>(null)
  const timer = useRef<number | null>(null)
  const commitRef = useRef(commit)
  useEffect(() => {
    commitRef.current = commit
  }, [commit])

  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }

  const flush = useCallback(() => {
    clearTimer()
    const p = pendingRef.current
    pendingRef.current = null
    setPending(null)
    if (p) commitRef.current(p.ids)
  }, [])

  const remove = useCallback(
    (ids: string[], label: string) => {
      if (ids.length === 0) return
      flush()
      const p = { ids, label }
      pendingRef.current = p
      setPending(p)
      timer.current = window.setTimeout(flush, delayMs)
    },
    [flush, delayMs],
  )

  const undo = useCallback(() => {
    clearTimer()
    pendingRef.current = null
    setPending(null)
  }, [])

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      flush()
    }
  }, [flush])

  const hidden = useMemo(() => new Set(pending?.ids ?? []), [pending])
  /** Delete the waiting rows now (e.g. before re-adding one of them). */
  const commitNow = flush
  return { hidden, pending, remove, undo, commitNow }
}
