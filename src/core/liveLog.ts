/**
 * The guard against an older answer (docs/REFACTOR-PLAN.md step 4): a read that started before a live change arrived
 * returns the state from before it. The log keeps every live change made while a read is on its way, and hands each
 * read the changes it missed, to apply again on top of its answer. Pure (no React); Liste uses it in useShopping.ts.
 */
export function createLiveLog<T>() {
  let seq = 0
  let events: { seq: number; apply: (state: T) => T }[] = []
  /** Start sequence of every read still on its way: changes are kept until the oldest of them has used them. */
  let starts: number[] = []

  return {
    /** A live change (apply it to the shown state as well). Kept only while a read is on its way. */
    record(apply: (state: T) => T) {
      seq += 1
      if (starts.length) events = [...events, { seq, apply }]
    },
    /** A read starts; pass the returned token to end(). */
    begin(): number {
      starts = [...starts, seq]
      return seq
    },
    /**
     * The read is done, answered or failed (call it either way, or the log keeps growing). Returns what puts the
     * changes it missed back on top of its answer.
     */
    end(token: number): (answer: T) => T {
      const missed = events.filter((e) => e.seq > token)
      const i = starts.indexOf(token)
      starts = starts.filter((_, j) => j !== i)
      const oldest = Math.min(...starts)
      events = events.filter((e) => e.seq > oldest) // empty when no read is left (min of [] = Infinity)
      return (answer) => missed.reduce((state, e) => e.apply(state), answer)
    },
    /** How many changes are kept (for tests: the log must not grow while no read is on its way). */
    kept: () => events.length,
  }
}
