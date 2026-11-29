/**
 * The app's icon set: thin line icons drawn on a 24px grid, coloured with
 * currentColor. Use these instead of emoji so the app looks consistent.
 */
const PATHS = {
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  'chevron-left': 'M15 5l-7 7 7 7',
  'chevron-right': 'M9 5l7 7-7 7',
  'chevron-down': 'M5 9l7 7 7-7',
  'arrow-up': 'M12 19V5M6 11l6-6 6 6',
  'arrow-down': 'M12 5v14M6 13l6 6 6-6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3',
  star: 'M12 3.8l2.5 5.1 5.6.8-4 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4-4 5.6-.8z',
  basket: 'M3 9h18l-1.6 9.1a2 2 0 01-2 1.9H6.6a2 2 0 01-2-1.9zM8 9l3-5M16 9l-3-5',
  cloud: 'M7 18a4.5 4.5 0 01-.6-8.96A6 6 0 0118 9.5 4.25 4.25 0 0117.5 18z',
  'cloud-off': 'M3 3l18 18M8.5 6.2A6 6 0 0118 9.5a4.25 4.25 0 012 6.5M17 18H7a4.5 4.5 0 01-1.6-8.7',
} as const

export type IconName = keyof typeof PATHS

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
