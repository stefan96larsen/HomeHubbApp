export interface BarDatum {
  key: string
  /** Full name for screen readers ("Uge 47"). */
  label: string
  /** Axis label ("Uge 47", "M"). */
  short: string
  value: number
  /** Not over yet (this week): drawn lighter. */
  faded?: boolean
}

/**
 * A small column chart: tap a bar to pick it (the page shows what it says). The picked bar is amber
 * (amber means "tap here"); the rest are a quiet bar colour. An optional dashed average line with a
 * legend below. Axis labels at the ends (`axis="ends"`) or under every bar (`axis="all"`, few bars).
 */
export function Bars({
  label,
  bars,
  selected,
  onSelect,
  format,
  average = null,
  averageLabel,
  axis = 'ends',
}: {
  label: string
  bars: readonly BarDatum[]
  selected: string | null
  onSelect: (key: string) => void
  /** A value as text, for screen readers ("1.180 kr"). */
  format: (value: number) => string
  average?: number | null
  averageLabel?: string
  axis?: 'ends' | 'all'
}) {
  const max = Math.max(1, average ?? 0, ...bars.map((b) => b.value))
  const pct = (v: number) => `${Math.max(0, (v / max) * 100)}%`
  return (
    <div className="ui-bars">
      {/* Every bar stays a full tap target: on a very narrow screen the chart scrolls sideways instead. */}
      <div className="ui-bars__scroll">
        <div className="ui-bars__inner" style={{ minWidth: `calc(${bars.length} * var(--tap))` }}>
          <div className="ui-bars__plot" role="group" aria-label={label}>
            {average !== null && <span className="ui-bars__avg" style={{ bottom: pct(average) }} aria-hidden="true" />}
            {bars.map((b) => (
              <button
                key={b.key}
                type="button"
                className={`ui-bars__col${b.key === selected ? ' is-selected' : ''}${b.faded ? ' is-faded' : ''}`}
                aria-pressed={b.key === selected}
                aria-label={`${b.label}: ${format(b.value)}`}
                onClick={() => onSelect(b.key)}
              >
                <span
                  className={`ui-bars__bar${b.value <= 0 ? ' is-zero' : ''}`}
                  style={{ height: b.value > 0 ? pct(b.value) : undefined }}
                />
              </button>
            ))}
          </div>
          <div className={`ui-bars__axis ui-bars__axis--${axis}`} aria-hidden="true">
            {axis === 'all' ? (
              bars.map((b) => <span key={b.key}>{b.short}</span>)
            ) : (
              <>
                <span>{bars[0]?.short}</span>
                {bars.length > 1 && <span>{bars[bars.length - 1].short}</span>}
              </>
            )}
          </div>
        </div>
      </div>
      {average !== null && averageLabel && (
        <p className="ui-bars__legend">
          <span className="ui-bars__legend-line" aria-hidden="true" />
          {averageLabel}
        </p>
      )}
    </div>
  )
}
