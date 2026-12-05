import { useCallback, useEffect, useState } from 'react'
import { load, save } from './storage'
import { isRetryable, supabase } from './supabase'

/**
 * The offline queue behind Liste and Opgaver (docs/REFACTOR-PLAN.md step 3): changes made on the phone wait here,
 * kept on the phone, and are sent in order, one at a time, whenever there is signal. Inserts carry ids made on the
 * phone, so sending one twice saves it once. A passing error (weak signal, an expired login) stops the run and tries
 * again later, backing off 2 s → 30 s; a real refusal (RLS, bad data) is dropped and counted, so one bad change can't
 * block the queue forever. Behaviour is pinned by useShopping.test.ts and useTodo.test.ts.
 */
export type SendError = { code?: string; message?: string } | null

export interface QueueOptions<Op> {
  /** Sends one change; resolves with the server's error, if any. A thrown error counts as a network error. */
  send: (op: Op) => Promise<SendError>
  /**
   * A change the server refused for good, sent again in another form (up to twice), e.g. without a reference deleted
   * meanwhile; null = drop it. Never called for a passing error (that one waits and is sent unchanged), but it must
   * still check the error itself (Liste: only 23503).
   */
  repair?: (op: Op, error: NonNullable<SendError>) => Op | null
  /** A change the server accepted: put it in the server copy in the same render as it leaves the queue (no flicker). */
  onSaved: (op: Op) => void
  /** A change the server refused for good (it is dropped and counted). */
  onDropped?: (op: Op, error: NonNullable<SendError>) => void
  /** Reads the server copy again once the queue is empty; changes queued meanwhile are sent in the same run. */
  reread: () => Promise<void>
  /**
   * Run even with nothing queued (Liste: pull to refresh and resume then show "Gemmer…" while the list is read again).
   * Otherwise a run starts only when something is queued (Opgaver).
   */
  runWhenEmpty?: boolean
  /** Renew the login before a run only when something is queued (Liste), or before every run (Opgaver). */
  renewLogin: 'when-queued' | 'always'
}

const FIRST_RETRY_MS = 2000
const MAX_RETRY_MS = 30_000

/** The queue itself, without React (the hook below is the glue). Call start() when its page mounts, stop() when it goes. */
export function createOfflineQueue<Op>(
  initial: Op[],
  first: QueueOptions<Op>,
  report: { queue: (ops: Op[]) => void; flushing: (on: boolean) => void; dropped: () => void },
) {
  let opts = first
  const options = () => opts
  let queue = initial
  let alive = true
  let running: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let delay = FIRST_RETRY_MS

  const setQueue = (next: Op[]) => {
    queue = next
    report.queue(next)
  }

  const sendSafely = async (op: Op): Promise<SendError> => {
    try {
      return await options().send(op)
    } catch (e) {
      return { message: e instanceof Error ? e.message : 'network' }
    }
  }

  /** Sends the waiting changes in order (call flush(), which runs one at a time). */
  async function drain() {
    report.flushing(true)
    let waiting = false // stopped on a passing error: try again later
    try {
      // After iOS has frozen the app the login may have expired: getSession() renews it first. If that throws (no
      // signal), the run waits and tries again like a failed send.
      if (options().renewLogin === 'always' || queue.length > 0) {
        try {
          await supabase.auth.getSession()
        } catch {
          waiting = true
        }
      }
      // Changes queued while the list is read again below join this same run (callers get this run's promise).
      while (!waiting) {
        while (queue.length > 0 && alive) {
          const { repair, onSaved, onDropped } = options()
          let op = queue[0]
          let error = await sendSafely(op)
          for (let tries = 0; error && repair && !isRetryable(error) && tries < 2; tries++) {
            const fixed = repair(op, error)
            if (!fixed) break
            op = fixed
            error = await sendSafely(op)
          }
          if (error && isRetryable(error)) {
            waiting = true
            break
          }
          if (error) {
            report.dropped()
            onDropped?.(op, error)
          } else onSaved(op)
          setQueue(queue.slice(1))
        }
        if (waiting || !alive) break
        await options().reread()
        if (queue.length === 0) break
      }
    } finally {
      report.flushing(false)
    }
    if (timer) clearTimeout(timer)
    timer = null
    if (waiting && alive) {
      timer = setTimeout(() => {
        timer = null
        void flush()
      }, delay)
      delay = Math.min(delay * 2, MAX_RETRY_MS)
    } else delay = FIRST_RETRY_MS
  }

  /** Sends what is waiting; a second caller (pull to refresh) gets the run already going instead of skipping it. */
  function flush(): Promise<void> {
    if (running) return running
    if ((!options().runWhenEmpty && queue.length === 0) || !navigator.onLine) return Promise.resolve()
    const run = drain().finally(() => {
      running = null
    })
    running = run
    return run
  }

  return {
    flush,
    enqueue(op: Op) {
      setQueue([...queue, op])
      void flush()
    },
    /** The page's latest callbacks (they may close over new state each render). */
    setOptions(next: QueueOptions<Op>) {
      opts = next
    },
    /** The latest queue, including changes made earlier in the same tap (React state lags a render behind). */
    current: () => queue,
    start() {
      alive = true
    },
    /** The page is gone: a run still waiting on the network sends nothing more and schedules no retry. */
    stop() {
      alive = false
      if (timer) clearTimeout(timer)
      timer = null
    },
  }
}

/**
 * A module's offline queue, kept on the phone under `storageKey`. Returns the queue (for what the page shows), whether
 * a run is going, how many changes the server refused for good, and enqueue/flush. Options may change between renders.
 */
export function useOfflineQueue<Op>(storageKey: string, options: QueueOptions<Op>) {
  const [queue, setQueue] = useState<Op[]>(() => load(storageKey, []))
  const [flushing, setFlushing] = useState(false)
  const [dropped, setDropped] = useState(0)
  const [engine] = useState(() =>
    createOfflineQueue<Op>(queue, options, { queue: setQueue, flushing: setFlushing, dropped: () => setDropped((n) => n + 1) }),
  )
  useEffect(() => engine.setOptions(options))
  useEffect(() => void save(storageKey, queue), [storageKey, queue])
  useEffect(() => {
    engine.start()
    return () => engine.stop()
  }, [engine])
  const enqueue = useCallback((op: Op) => engine.enqueue(op), [engine])
  return { queue, flushing, dropped, enqueue, flush: engine.flush, current: engine.current }
}
