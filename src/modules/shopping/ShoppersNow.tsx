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
  const [now, setNow] = useState(() => Date.now())
  // Who is on the pill now: they stay while their last tick is recent (see whoIsShopping).
  const [shown, setShown] = useState<string[]>([])
  const { shoppers, changesAt } = whoIsShopping(items, meId, now, shown)
  if (shoppers.join() !== shown.join()) setShown(shoppers)

  // New ticks: judge them by the clock right now, before the screen is painted. Until then a stale
  // `now` (the app slept) only hides ticks, it never shows an old one (whoIsShopping ignores the future).
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now())
  }, [items])
  // Back from the background, and when a tick ages out.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && setNow(Date.now())
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])
  useEffect(() => {
    if (changesAt === null) return
    const t = window.setTimeout(() => setNow(Date.now()), Math.max(0, changesAt - Date.now()) + 250)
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
