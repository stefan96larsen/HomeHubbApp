import { describe, expect, it } from 'vitest'
import { addDays, isoDay, isoWeek, mondayOf, parseDay, weekOnNewDay } from './dates'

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

  it('moves the shown week on a new day only if it was the current one', () => {
    // Sunday 15 March into Monday 16 March 2026.
    expect(weekOnNewDay('2026-03-09', '2026-03-15', '2026-03-16')).toBe('2026-03-16')
    expect(weekOnNewDay('2026-03-16', '2026-03-15', '2026-03-16')).toBe('2026-03-16') // next week was shown already
    expect(weekOnNewDay('2026-03-02', '2026-03-15', '2026-03-16')).toBe('2026-03-02') // an earlier week stays
    // Within the week the current week stays the current week.
    expect(weekOnNewDay('2026-03-09', '2026-03-12', '2026-03-13')).toBe('2026-03-09')
  })
})
