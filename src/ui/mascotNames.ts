// Figure names and types for the toast mascot (kept apart from Mascot.tsx for fast refresh).
import type { Figure } from '../core/figure'

export type MascotKind = Figure
export type MascotMood = 'glad' | 'jubel' | 'sover' | 'braendt'
export type MascotHat = 'nissehue'

export const MASCOT_NAMES: Record<MascotKind, string> = {
  toast: 'Toast',
  papa: 'Papa-Toast',
  mama: 'Mama-Toast',
  dreng: 'Drenge-toast',
  pige: 'Pige-toast',
  'teen-dreng': 'Teen-toast',
  'teen-pige': 'Teen-toast',
  baby: 'Baby-bolle',
  bedstefar: 'Bedstefar-rugbrød',
  bedstemor: 'Bedstemor-rugbrød',
}
