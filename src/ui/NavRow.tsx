import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

/**
 * A settings row that opens something (iOS style): label, an optional short value on the right, and a chevron.
 * Put several in a `<Card flush>`; they get hairline dividers. `media` (e.g. an `<Avatar>`) takes the icon's place.
 * Without `onClick` the row only shows something (no chevron, not tappable).
 */
export function NavRow({
  label,
  value,
  icon,
  media,
  onClick,
}: {
  label: ReactNode
  value?: ReactNode
  icon?: IconName
  media?: ReactNode
  onClick?: () => void
}) {
  const inner = (
    <>
      {media ? (
        <span className="ui-navrow__media">{media}</span>
      ) : (
        icon && (
          <span className="ui-navrow__icon" aria-hidden="true">
            <Icon name={icon} size={18} />
          </span>
        )
      )}
      <span className="ui-navrow__label">{label}</span>
      {value !== undefined && <span className="ui-navrow__value">{value}</span>}
      {onClick && (
        <span className="ui-navrow__chevron" aria-hidden="true">
          <Icon name="chevron-right" size={16} strokeWidth={2} />
        </span>
      )}
    </>
  )
  return onClick ? (
    <button type="button" className="ui-navrow" onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className="ui-navrow">{inner}</div>
  )
}
