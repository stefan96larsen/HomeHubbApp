import type { ReactNode } from 'react'

/** Wraps a check mark: while `active`, it pops (grows a little and settles). Off with reduced motion. */
export function Pop({ active, children }: { active: boolean; children: ReactNode }) {
  return <span className={`ui-pop${active ? ' is-active' : ''}`}>{children}</span>
}
