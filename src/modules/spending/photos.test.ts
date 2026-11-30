import { describe, expect, it } from 'vitest'
import { photoDaysLeft, photoPath, photosExpired } from './photos'

describe('receipt photos', () => {
  const now = new Date('2026-11-30T12:00:00Z')
  it('builds the household/receipt path', () => {
    expect(photoPath('h1', 'r1', 0)).toBe('h1/r1/1.jpg')
  })
  it('expires after 30 days', () => {
    expect(photosExpired('2026-10-31T11:00:00Z', now)).toBe(true)
    expect(photosExpired('2026-10-31T13:00:00Z', now)).toBe(false)
    expect(photosExpired('not a date', now)).toBe(false)
  })
  it('counts the days left', () => {
    expect(photoDaysLeft('2026-11-30T08:00:00Z', now)).toBe(30)
    expect(photoDaysLeft('2026-11-20T12:00:00Z', now)).toBe(20)
    expect(photoDaysLeft('2026-10-01T12:00:00Z', now)).toBe(0)
  })
})
