import type { ShoppingItem } from '../../core/types'

/** Ticks this recent count as "shopping now" (docs/archive/HOMIE-PLAN.md phase 7: no new table, just checked_at). */
export const SHOPPING_WINDOW_MS = 10 * 60_000
/** One tick can be tidying the list at home; two in the window means someone is in a shop. */
const MIN_TICKS = 2
/**
 * checked_at comes from the ticking phone's clock. A tick further ahead than this is not trusted as
 * recent: a phone with a wrong clock, or our own `now` being stale (the app slept), must not show the pill.
 */
const FUTURE_SLACK_MS = 2 * 60_000

/**
 * Who else is ticking items off right now, most recent first.
 * - Someone appears after two ticks in the window, and stays (`shown`) while their last tick is in it,
 *   so a slow shopper doesn't make the pill blink.
 * - While you are ticking yourself, nobody new appears (the list shouldn't shift under your finger),
 *   but a pill already shown stays.
 * `changesAt` is when the answer may next change by time alone (a tick ages out), or null.
 */
export function whoIsShopping(
  items: readonly Pick<ShoppingItem, 'checked' | 'checked_by' | 'checked_at'>[],
  meId: string | null,
  now: number,
  shown: readonly string[] = [],
): { shoppers: string[]; changesAt: number | null } {
  const ticks = new Map<string, number[]>()
  let changesAt: number | null = null
  for (const i of items) {
    if (!i.checked || !i.checked_by || !i.checked_at) continue
    const t = Date.parse(i.checked_at)
    if (Number.isNaN(t) || now - t >= SHOPPING_WINDOW_MS || t - now > FUTURE_SLACK_MS) continue
    ticks.set(i.checked_by, [...(ticks.get(i.checked_by) ?? []), t])
    const ends = t + SHOPPING_WINDOW_MS
    if (changesAt === null || ends < changesAt) changesAt = ends
  }

  const meTicking = !!meId && ticks.has(meId)
  const active: [string, number][] = []
  for (const [id, list] of ticks) {
    if (id === meId) continue
    const stays = shown.includes(id)
    if (!stays && (meTicking || list.length < MIN_TICKS)) continue
    active.push([id, Math.max(...list)])
  }
  active.sort((a, b) => b[1] - a[1])
  return { shoppers: active.map(([id]) => id), changesAt }
}
