/** On/off switch with a label (iOS style). The whole row is the tap target. */
export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="ui-toggle">
      <span className="ui-toggle__text">
        <span>{label}</span>
        {hint && <span className="ui-toggle__hint">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="ui-toggle__track" aria-hidden="true" />
    </label>
  )
}
