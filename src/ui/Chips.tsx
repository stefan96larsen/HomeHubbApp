import { Icon, type IconName } from './Icon'

interface Option<T extends string> {
  value: T
  label: string
  /** Optional small line icon before the label (the module tabs). */
  icon?: IconName
}

interface Props<T extends string> {
  options: Option<T>[]
  value: T | null
  onChange: (value: T) => void
  label: string
  /** "scroll" = one swipeable row (store switcher); "wrap" = wraps inside cards. */
  layout?: 'scroll' | 'wrap'
}

/** Pick one of a few options (stores, filters). */
export function Chips<T extends string>({ options, value, onChange, label, layout = 'scroll' }: Props<T>) {
  return (
    <div className={`ui-chips ui-chips--${layout}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'is-active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <Icon name={o.icon} size={16} strokeWidth={1.8} />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Equal-width toggle for 2–3 options (e.g. Dark / Light / Automatic). */
export function Segmented<T extends string>({ options, value, onChange, label }: Omit<Props<T>, 'layout'>) {
  return (
    <div className="ui-segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'is-active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
