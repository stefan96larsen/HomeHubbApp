/** Pure helpers for the admin page (tested in admin.test.ts). */

const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0/O, 1/l/I

/** A readable random password to tell someone ("Lav en"), 12 characters by default. */
export function generatePassword(
  length = 12,
  random: (n: number) => Uint32Array = (n) => crypto.getRandomValues(new Uint32Array(n)),
): string {
  const values = random(length)
  return Array.from(values, (v) => ALPHABET[v % ALPHABET.length]).join('')
}

/** "i dag", "i går", "for 5 dage siden", or a date; "aldrig" when never signed in. Counts calendar days, not 24-hour windows. */
export function lastSeen(iso: string | null, now: Date): string {
  if (!iso) return 'aldrig'
  const then = new Date(iso)
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((midnight(now) - midnight(then)) / 86_400_000)
  if (!Number.isFinite(days)) return 'aldrig'
  if (days <= 0) return 'i dag'
  if (days === 1) return 'i går'
  if (days < 30) return `for ${days} dage siden`
  return new Date(iso).toLocaleDateString('da-DK', { day: 'numeric', month: 'short', year: 'numeric' })
}
