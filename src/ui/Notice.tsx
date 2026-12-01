import type { ReactNode } from 'react'
import { Mascot } from './Mascot'
import type { MascotMood } from './mascotNames'

/** A calm box with the toast: a short title and one or two lines (no signal, a failed read…). */
export function Notice({
  mood = 'glad',
  title,
  children,
  alert = false,
}: {
  mood?: MascotMood
  title: ReactNode
  children?: ReactNode
  alert?: boolean
}) {
  return (
    <div className="ui-notice" role={alert ? 'alert' : 'status'}>
      <Mascot mood={mood} size={52} />
      <div className="ui-notice__text">
        <p className="ui-notice__title">{title}</p>
        {children && <p className="muted small">{children}</p>}
      </div>
    </div>
  )
}
