/** "God morgen" … "God nat" for the header, by the phone's local hour. */
export function greeting(now: Date): string {
  const h = now.getHours()
  if (h >= 5 && h < 10) return 'God morgen'
  if (h >= 10 && h < 12) return 'God formiddag'
  if (h >= 12 && h < 17) return 'God eftermiddag'
  if (h >= 17 && h < 23) return 'God aften'
  return 'God nat'
}
