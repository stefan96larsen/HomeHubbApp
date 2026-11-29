import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

/** Calm placeholder for an empty or loading screen: an icon, one line, an optional hint. */
export function EmptyState({ icon, title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="ui-empty">
      {icon && (
        <span className="ui-empty__icon">
          <Icon name={icon} size={30} strokeWidth={1.5} />
        </span>
      )}
      <p className="ui-empty__title">{title}</p>
      {children && <p className="muted small">{children}</p>}
    </div>
  )
}
