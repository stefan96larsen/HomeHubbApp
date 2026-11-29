import type { Member } from '../core/types'

/** Coloured initial for a family member. */
export function Avatar({
  member,
  size = 'sm',
  faded = false,
}: {
  member: Pick<Member, 'display_name' | 'color'>
  size?: 'sm' | 'lg'
  faded?: boolean
}) {
  return (
    <span
      className={`ui-avatar ui-avatar--${size}${faded ? ' ui-avatar--faded' : ''}`}
      style={{ background: member.color }}
      title={member.display_name}
      aria-label={member.display_name}
    >
      {member.display_name.slice(0, 1).toUpperCase()}
    </span>
  )
}
