import type { ReactNode } from 'react'

export function EmptyState({ emoji, title, children }: { emoji: string; title: string; children?: ReactNode }) {
  return (
    <div className="ui-empty">
      <div className="ui-empty__emoji">{emoji}</div>
      <p>{title}</p>
      {children && <p className="muted small">{children}</p>}
    </div>
  )
}
