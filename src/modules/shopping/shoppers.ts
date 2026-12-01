import type { ShoppingItem } from '../../core/types'

/** Ticks this recent count as "shopping now" (docs/HOMIE-PLAN.md phase 7: no new table, just checked_at). */
export const SHOPPING_WINDOW_MS = 10 * 60_000
/** One tick can be tidying the list at home; two in the window means someone is in a shop. */
const MIN_TICKS = 2

/**
 * Who else is ticking items off right now, most recent first. Empty while you are ticking yourself:
 * then you are the one shopping (and the list shouldn't shift under your finger).
 * `changesAt` is when the answer next changes by time alone (a tick ages out), or null.
 */
export function whoIsShopping(
  items: readonly Pick<ShoppingItem, 'checked' | 'checked_by' | 'checked_at'>[],
  meId: string | null,
  now: number,
): { shoppers: string[]; changesAt: number | null } {
  const ticks = new Map<string, number[]>()
  for (const i of items) {
    if (!i.checked || !i.checked_by || !i.checked_at) continue
    const t = Date.parse(i.checked_at)
    if (Number.isNaN(t) || now - t >= SHOPPING_WINDOW_MS) continue
    ticks.set(i.checked_by, [...(ticks.get(i.checked_by) ?? []), t])
  }
  for (const list of ticks.values()) list.sort((a, b) => b - a)

  const mine = meId ? ticks.get(meId) : undefined
  if (mine) return { shoppers: [], changesAt: mine[0] + SHOPPING_WINDOW_MS }

  let changesAt: number | null = null
  const active: [string, number][] = []
  for (const [id, list] of ticks) {
    if (list.length < MIN_TICKS) continue
    active.push([id, list[0]])
    const ends = list[MIN_TICKS - 1] + SHOPPING_WINDOW_MS
    if (changesAt === null || ends < changesAt) changesAt = ends
  }
  active.sort((a, b) => b[1] - a[1])
  return { shoppers: active.map(([id]) => id), changesAt }
}
