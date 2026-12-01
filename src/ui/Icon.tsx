import { PATHS, type IconName } from './iconPaths'
export type { IconName } from './iconPaths'
/**
 * The app's icon set: thin line icons drawn on a 24px grid, coloured with
 * currentColor. Use these instead of emoji so the app looks consistent.
 */

export function Icon({
  name,
  size = 22,
  filled = false,
  strokeWidth = 1.8,
}: {
  name: IconName
  size?: number
  filled?: boolean
  strokeWidth?: number
}) {
  return (
    <svg
      className="ui-icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3.2 : strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
