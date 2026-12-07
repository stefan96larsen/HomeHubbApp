import { describe, expect, it } from 'vitest'
import { dayBars, formatBytes, formatShare, monthBars, parseStats, pingText } from './stats'

describe('formatBytes', () => {
  it('uses powers of 1024 and Danish decimals', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(951_671)).toBe('929 kB')
    expect(formatBytes(15_709_875)).toBe('15 MB')
    expect(formatBytes(16_300_000)).toBe('15,5 MB')
    expect(formatBytes(500 * 1024 ** 2)).toBe('500 MB')
    expect(formatBytes(1024 ** 3)).toBe('1 GB')
    expect(formatBytes(-5)).toBe('0 B')
  })
})

describe('formatShare', () => {
  it('keeps tiny shares visible', () => {
    expect(formatShare(0)).toBe('0 %')
    expect(formatShare(0.0005)).toBe('under 0,1 %')
    expect(formatShare(0.0314)).toBe('3,1 %')
    expect(formatShare(0.72)).toBe('72 %')
  })
})

describe('dayBars', () => {
  it('starts at the first day with a number, fills gaps with 0 and uses the live number for today', () => {
    const days = [
      { day: '2026-12-03', active: 2, db_bytes: 10 },
      { day: '2026-12-05', active: 4, db_bytes: 12 },
      { day: '2026-12-07', active: 1, db_bytes: 13 },
    ]
    const bars = dayBars(days, 'active', '2026-12-07', 3)
    expect(bars.map((b) => [b.key, b.value])).toEqual([
      ['2026-12-03', 2],
      ['2026-12-04', 0],
      ['2026-12-05', 4],
      ['2026-12-06', 0],
      ['2026-12-07', 3],
    ])
    expect(bars[0]).toMatchObject({ label: '3. december', short: '3/12' })
  })

  it('shows only today before any snapshot, and no more than n days', () => {
    expect(dayBars([], 'db_bytes', '2026-12-07', 99).map((b) => b.value)).toEqual([99])
    const many = Array.from({ length: 40 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, active: 1, db_bytes: 1 }))
    expect(dayBars(many, 'active', '2026-12-07', 1, 30)).toHaveLength(30)
  })
})

describe('monthBars', () => {
  it('counts back from this month across a new year, from the first month with receipts', () => {
    const bars = monthBars(
      [
        { month: '2026-11', receipts: 3 },
        { month: '2027-01', receipts: 5 },
      ],
      '2027-02-10',
    )
    expect(bars.map((b) => [b.key, b.value, b.short])).toEqual([
      ['2026-11', 3, 'nov'],
      ['2026-12', 0, 'dec'],
      ['2027-01', 5, 'jan'],
      ['2027-02', 0, 'feb'],
    ])
    expect(bars[0].label).toBe('november 2026')
  })

  it('is empty with no receipts at all', () => {
    expect(monthBars([], '2026-12-07')).toEqual([])
  })
})

describe('pingText', () => {
  const now = new Date(2026, 11, 7, 12, 0)
  it('says when the keep-alive last ran, and warns when it is late', () => {
    expect(pingText(new Date(2026, 11, 7, 5, 41).toISOString(), now)).toEqual({ text: 'I dag kl. 05.41', late: false })
    expect(pingText(new Date(2026, 11, 6, 5, 41).toISOString(), now)).toEqual({ text: 'I går kl. 05.41', late: false })
    expect(pingText(new Date(2026, 11, 4, 5, 41).toISOString(), now)).toEqual({ text: '4. december kl. 05.41', late: true })
    expect(pingText(null, now)).toEqual({ text: 'Aldrig', late: true })
  })
})

describe('parseStats', () => {
  it('refuses an answer without the basics and fills the rest', () => {
    expect(parseStats(null)).toBeNull()
    expect(parseStats({ today: '2026-12-07' })).toBeNull()
    const s = parseStats({ today: '2026-12-07', db_bytes: 1 })
    expect(s).toMatchObject({ photos: 0, totals: {}, days: [], keepalive_at: null })
  })
})
