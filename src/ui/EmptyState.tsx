import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon'
import { Mascot } from './Mascot'
import type { MascotMood } from './mascotNames'

/**
 * Calm placeholder for an empty or loading screen: an icon (or the toast in a mood), one line, an optional hint
 * and optional extra content below (e.g. suggestions).
 */
export function EmptyState({
  icon,
  mascot,
  title,
  children,
  extra,
}: {
  icon?: IconName
  mascot?: MascotMood
  title: string
  children?: ReactNode
  extra?: ReactNode
}) {
  return (
    <div className="ui-empty">
      {mascot && <Mascot mood={mascot} size={120} className="ui-empty__mascot" />}
      {!mascot && icon && (
        <span className="ui-empty__icon">
          <Icon name={icon} size={30} strokeWidth={1.5} />
        </span>
      )}
      <p className="ui-empty__title">{title}</p>
      {children && <p className="muted small">{children}</p>}
      {extra}
    </div>
  )
}
