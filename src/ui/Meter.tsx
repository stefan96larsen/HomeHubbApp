/** A thin horizontal bar showing a share (0–1), e.g. a category's part of the spending. */
export function Meter({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100
  return (
    <span className="ui-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <span className="ui-meter__fill" style={{ width: `${pct}%` }} />
    </span>
  )
}
