import { Icon } from '../ui'
import type { HubArea } from './modules'

/** Hjem: one tile per area, icon and name only. Shown only to someone who can see more than one area. */
export function HomePage({ areas, onOpen }: { areas: HubArea[]; onOpen: (areaId: string) => void }) {
  return (
    <main className="app-home">
      {areas.map((a) => (
        <button key={a.id} type="button" className="app-home__tile" onClick={() => onOpen(a.id)}>
          <span className="app-home__icon">
            <Icon name={a.icon} size={36} strokeWidth={1.6} />
          </span>
          <span className="app-home__name">{a.title}</span>
        </button>
      ))}
    </main>
  )
}
