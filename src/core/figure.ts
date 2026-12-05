/** The toast figures (drawn by `Mascot` in the UI kit). */
export type Figure = 'toast' | 'papa' | 'mama' | 'dreng' | 'pige' | 'teen-dreng' | 'teen-pige' | 'baby' | 'bedstefar' | 'bedstemor'
export type FigureSex = 'mand' | 'kvinde' | 'andet'

/**
 * A member's figure from gender and birth year (owner's table in docs/archive/HOMIE-PLAN.md).
 * Age is counted in whole years by calendar year, so the figure changes on 1 January.
 * Nothing chosen yet (or an impossible year) → the plain toast.
 */
export function figureFor(sex: FigureSex | null | undefined, birthYear: number | null | undefined, today: Date): Figure {
  if (!sex || !birthYear) return 'toast'
  const age = today.getFullYear() - birthYear
  if (age < 0 || age > 130) return 'toast'
  if (age <= 2) return 'baby'
  if (age >= 60) return sex === 'kvinde' ? 'bedstemor' : 'bedstefar'
  if (sex === 'andet') return 'toast'
  if (age <= 12) return sex === 'kvinde' ? 'pige' : 'dreng'
  if (age <= 19) return sex === 'kvinde' ? 'teen-pige' : 'teen-dreng'
  return sex === 'kvinde' ? 'mama' : 'papa'
}
