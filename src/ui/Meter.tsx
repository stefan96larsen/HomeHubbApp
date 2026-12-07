/**
 * A thin horizontal bar showing a share (0–1), e.g. a category's part of the spending.
 * `marker` (0–1) draws a short upright line on it, e.g. where a normal month is on this day;
 * say what it means in text next to it (the line itself is hidden from screen readers).
 * `warn` draws the fill in the warning colour (e.g. close to a limit); say why in text next to it.
 */
export function Meter({ value, label, marker, warn = false }: { value: number; label: string; marker?: number; warn?: boolean }) {
  const pct = Math.max(0, Math.min(1, value)) * 100
  const meter = (
    <span
      className={`ui-meter${warn ? ' ui-meter--warn' : ''}`}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
    >
      <span className="ui-meter__fill" style={{ width: `${pct}%` }} />
    </span>
  )
  if (marker === undefined) return meter
  return (
    <span className="ui-meter-wrap">
      {meter}
      <span className="ui-meter__marker" style={{ left: `${Math.max(0, Math.min(1, marker)) * 100}%` }} aria-hidden="true" />
    </span>
  )
}
