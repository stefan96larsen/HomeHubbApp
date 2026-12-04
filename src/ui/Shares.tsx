/** Fills for Shares, darkest to lightest (told apart by lightness, not hue alone). Match them in a legend. */
export type ShareTone = 1 | 2 | 3

/**
 * A thick bar split into parts of a whole, e.g. what goes to fixed bills, to one-offs and what is left of an income.
 * Parts below zero count as nothing; say what each part is in text next to it (the bar is hidden from screen readers).
 */
export function Shares({ parts, total }: { parts: { value: number; tone: ShareTone }[]; total: number }) {
  const whole = Math.max(total, 1)
  return (
    <span className="ui-shares" aria-hidden="true">
      {parts.map((p, i) => (
        <span
          key={i}
          className={`ui-shares__part ui-shares__part--${p.tone}`}
          style={{ width: `${(Math.max(0, p.value) / whole) * 100}%` }}
        />
      ))}
    </span>
  )
}

/** A small square in a Shares tone, for the legend next to the bar. */
export function ShareDot({ tone }: { tone: ShareTone }) {
  return <span className={`ui-shares__dot ui-shares__part--${tone}`} aria-hidden="true" />
}
