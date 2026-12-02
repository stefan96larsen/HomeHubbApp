import { useEffect, useRef } from 'react'
import { Icon } from './Icon'

/**
 * Pick a colour from a palette grid (radio group). Colours someone else uses show their initial and can't be picked.
 * With `onCustom`, a last cell opens the phone's own colour picker for any colour: `onCustom(color, done)` is called
 * while choosing (done = false, for a preview) and once the picker is closed (done = true: save it then).
 */
export function ColorGrid({
  label,
  options,
  value,
  taken,
  disabled = false,
  onChange,
  onCustom,
}: {
  label: string
  options: { color: string; name: string }[]
  value: string | undefined
  /** Lower-case colour → the name of whoever uses it. */
  taken: Map<string, string>
  /** While a choice is being saved. */
  disabled?: boolean
  onChange: (color: string) => void
  onCustom?: (color: string, done: boolean) => void
}) {
  const current = value?.toLowerCase()
  const isCustom = !!current && !options.some((o) => o.color === current)
  const input = useRef<HTMLInputElement>(null)
  const onCustomRef = useRef(onCustom)
  useEffect(() => {
    onCustomRef.current = onCustom
  }, [onCustom])
  // Uncontrolled (a controlled value would fight the open picker); follow the saved colour when it changes.
  useEffect(() => {
    if (input.current && current) input.current.value = current
  }, [current])

  // React's onChange fires on every move in the picker; the native "change" event fires once, when the picker closes.
  useEffect(() => {
    const el = input.current
    if (!el) return
    const onInput = () => onCustomRef.current?.(el.value, false)
    const onDone = () => onCustomRef.current?.(el.value, true)
    el.addEventListener('input', onInput)
    el.addEventListener('change', onDone)
    return () => {
      el.removeEventListener('input', onInput)
      el.removeEventListener('change', onDone)
    }
  }, [])

  return (
    <div className="ui-colors" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const by = taken.get(o.color)
        const active = current === o.color
        return (
          <button
            key={o.color}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={by ? `${o.name}, bruges af ${by}` : o.name}
            disabled={disabled || !!by}
            className={`ui-colors__cell${active ? ' is-active' : ''}${by ? ' is-taken' : ''}`}
            onClick={() => onChange(o.color)}
          >
            <span className="ui-colors__dot" style={{ background: o.color }}>
              {active ? <Icon name="check" size={18} strokeWidth={2.6} /> : by ? by.trim().charAt(0).toUpperCase() : null}
            </span>
          </button>
        )
      })}
      {onCustom && (
        <label className={`ui-colors__cell ui-colors__custom${isCustom ? ' is-active' : ''}`}>
          <span className="ui-colors__dot" style={isCustom ? { background: current } : undefined}>
            <Icon name={isCustom ? 'check' : 'plus'} size={18} strokeWidth={2.6} />
          </span>
          <input ref={input} type="color" defaultValue={current} disabled={disabled} aria-label="Vælg din egen farve" />
        </label>
      )}
    </div>
  )
}
