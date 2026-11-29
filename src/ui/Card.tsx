import type { ReactNode } from 'react'

/** A titled group of settings or content (iOS inset-grouped section). */
export function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="ui-card">
      <h2>{title}</h2>
      <div className="ui-card__body">{children}</div>
      {hint && <p className="ui-card__hint">{hint}</p>}
    </section>
  )
}
