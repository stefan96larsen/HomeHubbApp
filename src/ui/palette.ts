/** Member colours (the only colour literals allowed outside tokens.css). */

/** The colours a new person gets first (the sign-up trigger, 0024, uses the same list) and the confetti's fallback. */
export const MEMBER_COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#64748b'] as const

const HUES = ['rød', 'orange', 'gul', 'lime', 'grøn', 'turkis', 'himmelblå', 'blå', 'indigo', 'lilla', 'pink', 'grå'] as const
// Mid to deep tones only: very light or very dark colours make the toast hard to see in one of the themes.
const TONES: { name: string; colors: readonly string[] }[] = [
  {
    name: 'lys',
    colors: [
      '#f87171',
      '#fb923c',
      '#fbbf24',
      '#a3e635',
      '#34d399',
      '#2dd4bf',
      '#38bdf8',
      '#60a5fa',
      '#818cf8',
      '#a78bfa',
      '#f472b6',
      '#94a3b8',
    ],
  },
  {
    name: '',
    colors: [
      '#ef4444',
      '#f97316',
      '#f59e0b',
      '#84cc16',
      '#10b981',
      '#14b8a6',
      '#0ea5e9',
      '#3b82f6',
      '#6366f1',
      '#8b5cf6',
      '#ec4899',
      '#64748b',
    ],
  },
  {
    name: 'mørk',
    colors: [
      '#b91c1c',
      '#c2410c',
      '#a16207',
      '#4d7c0f',
      '#047857',
      '#0d9488',
      '#0369a1',
      '#1d4ed8',
      '#4338ca',
      '#6d28d9',
      '#be185d',
      '#334155',
    ],
  },
]

/** The colour palette in Settings → Farve: 12 hues in three tones, light to dark (includes every MEMBER_COLORS entry). */
export const COLOR_PALETTE: { color: string; name: string }[] = TONES.flatMap((tone) =>
  tone.colors.map((color, i) => ({ color, name: tone.name ? `${tone.name} ${HUES[i]}` : HUES[i] })),
)

function rgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null
}

/** Rough perceived distance between two #rrggbb colours ("redmean"; 0 = same, ~765 = black vs white). */
export function colorDistance(a: string, b: string): number {
  const x = rgb(a)
  const y = rgb(b)
  if (!x || !y) return Infinity
  const r = (x[0] + y[0]) / 2
  const [dr, dg, db] = [x[0] - y[0], x[1] - y[1], x[2] - y[2]]
  return Math.sqrt((2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db)
}

/** Below this, two people's colours are too alike to tell their toasts apart at a glance. */
export const TOO_CLOSE = 60
