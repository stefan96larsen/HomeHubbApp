/** Pure helpers for <SortableList> (tested in sortable.test.ts). */

/** Where a dragged row lands: how many other rows have their centre above the dragged row's centre. */
export function targetIndex(centers: number[], from: number, draggedCenter: number): number {
  let to = 0
  for (let k = 0; k < centers.length; k++) {
    if (k !== from && centers[k] < draggedCenter) to++
  }
  return to
}

/** A copy of the list with one item moved from `from` to `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = list.slice()
  const [item] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item)
  return next
}

/** How far (in rows) another row must step aside while `from` is dragged over `to`: -1, 0 or +1. */
export function shiftFor(k: number, from: number, to: number): -1 | 0 | 1 {
  if (k === from) return 0
  if (from < to && k > from && k <= to) return -1
  if (to < from && k >= to && k < from) return 1
  return 0
}
