import { describe, expect, it } from 'vitest'
import { COLOR_PALETTE, MEMBER_COLORS, TOO_CLOSE, colorDistance } from './palette'

describe('colour palette', () => {
  it('contains every default member colour, so old choices still show as chosen', () => {
    const all = COLOR_PALETTE.map((p) => p.color)
    for (const c of MEMBER_COLORS) expect(all).toContain(c)
  })

  it('has no two colours that count as too alike (each one can be picked next to any other)', () => {
    for (const [i, a] of COLOR_PALETTE.entries())
      for (const b of COLOR_PALETTE.slice(i + 1))
        expect(colorDistance(a.color, b.color), `${a.name} / ${b.name}`).toBeGreaterThan(TOO_CLOSE)
  })

  it('measures distance case-insensitively and treats bad input as far away', () => {
    expect(colorDistance('#3B82F6', '#3b82f6')).toBe(0)
    expect(colorDistance('#3b82f6', '#3b82f7')).toBeLessThan(TOO_CLOSE)
    expect(colorDistance('blue', '#3b82f6')).toBe(Infinity)
  })
})
