import { useState } from 'react'
import { greeting } from '../core/dates'
import type { Member } from '../core/types'
import { Avatar, Icon } from '../ui'
import type { HubArea } from './modules'

/**
 * Hjem: your own toast says hello, then one card per area with a short line about it. Shown only to someone who can see
 * more than one area. Tap the toast to make it wave (like in Din figur).
 */
export function HomePage({ areas, me, onOpen }: { areas: HubArea[]; me: Member | null; onOpen: (areaId: string) => void }) {
  const [waving, setWaving] = useState(0)
  const [hello] = useState(() => greeting(new Date())) // the screen is built anew each time Hjem opens
  const name = me?.display_name.trim()
  return (
    <main className="app-home">
      <div className="app-home__hero">
        {me && (
          <button type="button" className="app-home__me" aria-label="Vink" onClick={() => setWaving((n) => n + 1)}>
            <Avatar key={waving} member={{ ...me, display_name: '' }} size="xl" wave={waving > 0} />
          </button>
        )}
        <h2 className="app-home__hello">{name ? `${hello}, ${name}` : hello}</h2>
        <p className="muted">Hvor skal vi hen?</p>
      </div>
      <nav className="app-home__areas" aria-label="Områder">
        {areas.map((a) => (
          <button key={a.id} type="button" className="app-home__tile" onClick={() => onOpen(a.id)}>
            <span className="app-home__icon">
              <Icon name={a.icon} size={30} strokeWidth={1.8} />
            </span>
            <span className="app-home__text">
              <span className="app-home__name">{a.title}</span>
              <span className="app-home__hint">{a.hint}</span>
            </span>
            <Icon name="chevron-right" size={20} />
          </button>
        ))}
      </nav>
    </main>
  )
}
