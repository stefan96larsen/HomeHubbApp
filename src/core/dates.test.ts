import { describe, expect, it } from 'vitest'
import { addDays, isoDay, isoWeek, mondayOf, parseDay } from './dates'

describe('dates', () => {
  it('formats and parses local days', () => {
    expect(isoDay(parseDay('2026-12-01'))).toBe('2026-12-01')
    expect(isoDay(addDays(parseDay('2026-12-31'), 1))).toBe('2027-01-01')
  })
  it('weeks start on Monday', () => {
    expect(isoDay(mondayOf(parseDay('2026-12-06')))).toBe('2026-11-30') // Sunday
    expect(isoDay(mondayOf(parseDay('2026-11-30')))).toBe('2026-11-30') // Monday
  })
  it('gives ISO week numbers like Danish calendars', () => {
    expect(isoWeek(parseDay('2026-11-30'))).toBe(49)
    expect(isoWeek(parseDay('2027-01-01'))).toBe(53)
    expect(isoWeek(parseDay('2027-01-04'))).toBe(1)
  })
})
