/**
 * Receipt photos (migration 0015): a small copy of each page, kept 30 days in the
 * private "receipt-photos" bucket under "<household>/<receipt>/<n>.jpg".
 */
export const PHOTO_BUCKET = 'receipt-photos'
export const PHOTO_DAYS = 30
/** Stored copy: smaller than what the reader gets, still readable on a phone. */
export const PHOTO_MAX_SIDE = 1100
export const PHOTO_QUALITY = 0.6

export const photoPath = (householdId: string, receiptId: string, n: number) => `${householdId}/${receiptId}/${n + 1}.jpg`

/** True once a receipt's photos are older than the 30 days we keep them. */
export function photosExpired(createdAt: string, now: Date): boolean {
  const created = Date.parse(createdAt)
  return Number.isFinite(created) && now.getTime() - created > PHOTO_DAYS * 24 * 60 * 60 * 1000
}

/** Days until the photos are deleted (0 on the last day), for "Slettes om N dage". */
export function photoDaysLeft(createdAt: string, now: Date): number {
  const created = Date.parse(createdAt)
  if (!Number.isFinite(created)) return 0
  return Math.max(0, PHOTO_DAYS - Math.floor((now.getTime() - created) / (24 * 60 * 60 * 1000)))
}
