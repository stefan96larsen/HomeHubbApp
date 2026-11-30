import type { ReactNode } from 'react'

/** A titled group of settings or content (iOS inset-grouped section). */
export function Card({
  title,
  hint,
  flush = false,
  children,
}: {
  title: string
  hint?: string
  /** Rows edge to edge with dividers (for `NavRow`s) instead of padded content. */
  flush?: boolean
  children: ReactNode
}) {
  return (
    <section className="ui-card">
      <h2>{title}</h2>
      <div className={`ui-card__body${flush ? ' ui-card__body--flush' : ''}`}>{children}</div>
      {hint && <p className="ui-card__hint">{hint}</p>}
    </section>
  )
}
