import { describe, expect, it } from 'vitest'
import { photoDaysLeft, photoPath, photosExpired, photosToDelete } from './photos'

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

describe('photosToDelete', () => {
  const now = new Date('2026-11-30T12:00:00Z')
  const file = (receiptId: string, n: number, createdAt: string) => ({ path: `h/${receiptId}/${n}.jpg`, receiptId, createdAt })
  const receipts = new Map([
    ['fresh', { created_at: '2026-11-29T12:00:00Z', photo_paths: ['h/fresh/1.jpg'] }],
    ['old', { created_at: '2026-10-01T12:00:00Z', photo_paths: ['h/old/1.jpg'] }],
  ])
  it('deletes expired, orphaned and unreferenced photos', () => {
    expect(
      photosToDelete(
        [
          file('fresh', 1, '2026-11-29T12:00:00Z'), // kept
          file('fresh', 2, '2026-11-29T12:00:00Z'), // not referenced: failed upload
          file('old', 1, '2026-10-01T12:00:00Z'), // expired
          file('gone', 1, '2026-11-20T12:00:00Z'), // receipt deleted
        ],
        receipts,
        now,
      ),
    ).toEqual(['h/fresh/2.jpg', 'h/old/1.jpg', 'h/gone/1.jpg'])
  })
  it('leaves a scan that is still uploading alone', () => {
    expect(photosToDelete([file('new', 1, '2026-11-30T11:30:00Z')], receipts, now)).toEqual([])
  })
})
