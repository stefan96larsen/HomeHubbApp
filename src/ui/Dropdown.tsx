import { Icon } from './Icon'

interface Option<T extends string> {
  value: T
  label: string
}

/**
 * Compact "Netto ⌄" picker. It is a real <select> laid over the label, so the
 * iPhone shows its own native picker: instant, familiar and accessible.
 */
export function Dropdown<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** What is being chosen, for VoiceOver ("Butik"). */
  label: string
  options: Option<T>[]
  value: T | null
  onChange: (value: T) => void
}) {
  const current = options.find((o) => o.value === value) ?? options[0]
  if (!current) return null
  return (
    <label className="ui-dropdown">
      <span className="ui-dropdown__value">{current.label}</span>
      <Icon name="chevron-down" size={14} strokeWidth={2.4} />
      <select aria-label={label} value={current.value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}
