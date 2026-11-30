import type { Member } from '../core/types'
import { Mascot } from './Mascot'
import type { MascotKind } from './mascotNames'

/**
 * A family member: their toast figure on their own colour (colours are unique per person, Settings
 * enforces it). Until figures can be chosen (docs/HOMIE-PLAN.md phase 3) everyone is the plain toast.
 * `decorative` when the name is shown as text right next to it, so screen readers don't say it twice.
 */
export function Avatar({
  member,
  kind = 'toast',
  size = 'sm',
  faded = false,
  decorative = false,
}: {
  member: Pick<Member, 'display_name' | 'color'>
  kind?: MascotKind
  size?: 'sm' | 'lg'
  faded?: boolean
  decorative?: boolean
}) {
  const name = member.display_name.trim()
  const labelled = !decorative && name !== ''
  return (
    <span
      className={`ui-avatar ui-avatar--${size}${faded ? ' ui-avatar--faded' : ''}`}
      style={{ background: member.color }}
      {...(labelled ? { role: 'img', 'aria-label': name, title: name } : { 'aria-hidden': true })}
    >
      <Mascot kind={kind} size={size === 'lg' ? 36 : 22} />
    </span>
  )
}
