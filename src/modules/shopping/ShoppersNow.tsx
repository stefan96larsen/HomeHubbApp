import { useEffect, useLayoutEffect, useState } from 'react'
import { figureFor } from '../../core/figure'
import type { Member, ShoppingItem } from '../../core/types'
import { Avatar, MASCOT_NAMES } from '../../ui'
import { whoIsShopping } from './shoppers'

/** "Mama-Toast" when a figure is chosen, else the first name. */
function nameOf(m: Member): string {
  if (m.figure_sex && m.birth_year) return MASCOT_NAMES[figureFor(m.figure_sex, m.birth_year, new Date())]
  return m.display_name.trim().split(/\s+/)[0]
}

function joinNames(names: string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} og ${names[names.length - 1]}`
}

/**
 * "Mama-Toast handler lige nu": someone else is ticking items off (docs/HOMIE-PLAN.md phase 7), so
 * whoever is at home knows there is still time to add things. Built from checked_by/checked_at only.
 * The live region is always there, so screen readers hear it when someone starts shopping.
 */
export function ShoppersNow({
  items,
  members,
  meId,
  hidden,
}: {
  items: ShoppingItem[]
  members: Member[]
  meId: string | null
  /** No signal (the ticks may be stale), not loaded yet, or nothing left to buy. */
  hidden: boolean
}) {
  // The clock, and the list it was read for: a result is only trusted when both belong together.
  const [clock, setClock] = useState(() => ({ now: Date.now(), items }))
  const fresh = clock.items === items
  // Who is on the pill: they stay while their last tick is recent (see whoIsShopping).
  const [shown, setShown] = useState<string[]>([])
  const result = whoIsShopping(items, meId, clock.now, shown)
  // Only a fresh clock may change who is shown; until then the pill stays as it was.
  if (fresh && result.shoppers.join() !== shown.join()) setShown(result.shoppers)
  const shoppers = fresh ? result.shoppers : shown
  const changesAt = result.changesAt

  // New ticks: read the clock before the screen is painted.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setClock((c) => (c.items === items ? c : { now: Date.now(), items }))
  }, [items])
  // Back from the background, and when a tick ages out.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && setClock((c) => ({ ...c, now: Date.now() }))
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])
  useEffect(() => {
    if (changesAt === null) return
    const t = window.setTimeout(() => setClock((c) => ({ ...c, now: Date.now() })), Math.max(0, changesAt - Date.now()) + 250)
    return () => window.clearTimeout(t)
  }, [changesAt])

  const people = shoppers.map((id) => members.find((m) => m.user_id === id)).filter((m): m is Member => !!m)
  // Two with the same figure ("Teen-toast" and "Teen-toast"): first names tell them apart.
  const labels = people.map(nameOf)
  const names = new Set(labels).size < labels.length ? people.map((m) => m.display_name.trim().split(/\s+/)[0]) : labels
  const show = !hidden && people.length > 0

  return (
    <div role="status">
      {show && (
        <p className="shopping-shoppers">
          <span className="shopping-shoppers__faces">
            {people.map((m) => (
              <span key={m.user_id} className="shopping-shoppers__face">
                <Avatar member={m} size="lg" decorative />
              </span>
            ))}
          </span>
          <span className="shopping-shoppers__text">
            <b>{joinNames(names)}</b> handler lige nu
          </span>
          <span className="shopping-shoppers__dot" aria-hidden="true" />
        </p>
      )}
    </div>
  )
}
