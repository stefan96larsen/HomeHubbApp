import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

/**
 * A settings row that opens something (iOS style): label, an optional short value on the right, and a chevron.
 * Put several in a `<Card flush>`; they get hairline dividers.
 */
export function NavRow({ label, value, icon, onClick }: { label: string; value?: ReactNode; icon?: IconName; onClick: () => void }) {
  return (
    <button type="button" className="ui-navrow" onClick={onClick}>
      {icon && (
        <span className="ui-navrow__icon" aria-hidden="true">
          <Icon name={icon} size={18} />
        </span>
      )}
      <span className="ui-navrow__label">{label}</span>
      {value !== undefined && <span className="ui-navrow__value">{value}</span>}
      <span className="ui-navrow__chevron" aria-hidden="true">
        <Icon name="chevron-right" size={16} strokeWidth={2} />
      </span>
    </button>
  )
}
