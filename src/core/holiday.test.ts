import { describe, expect, it } from 'vitest'
import { holiday } from './holiday'

const on = (m: number, d: number, h = 12) => holiday(new Date(2026, m - 1, d, h))

describe('holiday', () => {
  it('puts the Santa hat on all of December, and only then', () => {
    expect(on(11, 30, 23).hat).toBeNull()
    expect(on(12, 1, 0).hat).toBe('nissehue')
    expect(on(12, 31, 23).hat).toBe('nissehue')
    expect(on(1, 1, 0).hat).toBeNull()
    expect(on(6, 15).hat).toBeNull()
  })
})
