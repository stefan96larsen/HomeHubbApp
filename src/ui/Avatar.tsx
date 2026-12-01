import { figureFor } from '../core/figure'
import type { Member } from '../core/types'
import { Mascot } from './Mascot'
import type { MascotKind } from './mascotNames'

const SIZES = { sm: 22, lg: 36, xl: 128 } as const

/**
 * A family member: their toast figure (from gender + birth year, see core/figure.ts) on their own
 * colour (unique per person in the household, migration 0020). Not chosen yet → the plain toast.
 * `decorative` when the name is shown as text right next to it, so screen readers don't say it twice.
 */
export function Avatar({
  member,
  kind,
  size = 'sm',
  faded = false,
  decorative = false,
  hop = false,
  wave = false,
}: {
  member: Pick<Member, 'display_name' | 'color' | 'figure_sex' | 'birth_year'>
  kind?: MascotKind
  size?: 'sm' | 'lg' | 'xl'
  faded?: boolean
  decorative?: boolean
  /** A small happy hop (when this member's item was just ticked). */
  hop?: boolean
  /** Waves hello (tap on your own figure). */
  wave?: boolean
}) {
  const name = member.display_name.trim()
  const labelled = !decorative && name !== ''
  return (
    <span
      className={`ui-avatar ui-avatar--${size}${faded ? ' ui-avatar--faded' : ''}${hop ? ' ui-avatar--hop' : ''}${wave ? ' ui-avatar--wave' : ''}`}
      style={{ background: member.color }}
      {...(labelled ? { role: 'img', 'aria-label': name, title: name } : { 'aria-hidden': true })}
    >
      <Mascot kind={kind ?? figureFor(member.figure_sex, member.birth_year, new Date())} size={SIZES[size]} />
    </span>
  )
}
