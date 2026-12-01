import { describe, expect, it } from 'vitest'
import { SHOPPING_WINDOW_MS, whoIsShopping } from './shoppers'

const NOW = Date.parse('2026-12-05T16:00:00Z')
const MIN = 60_000
const tick = (by: string, minutesAgo: number) => ({
  checked: true,
  checked_by: by,
  checked_at: new Date(NOW - minutesAgo * MIN).toISOString(),
})
const open = { checked: false, checked_by: null, checked_at: null }

describe('whoIsShopping', () => {
  it('shows someone who ticked two items in the last ten minutes', () => {
    const r = whoIsShopping([tick('mama', 1), tick('mama', 4), open], 'papa', NOW)
    expect(r.shoppers).toEqual(['mama'])
    // Re-checked when the oldest recent tick ages out.
    expect(r.changesAt).toBe(NOW - 4 * MIN + SHOPPING_WINDOW_MS)
  })

  it('ignores a single tick and old ticks', () => {
    expect(whoIsShopping([tick('mama', 1)], 'papa', NOW).shoppers).toEqual([])
    expect(whoIsShopping([tick('mama', 1), tick('mama', 10)], 'papa', NOW).shoppers).toEqual([])
    expect(whoIsShopping([tick('mama', 30), tick('mama', 40)], 'papa', NOW)).toEqual({ shoppers: [], changesAt: null })
  })

  it('lists several shoppers, most recent first', () => {
    const r = whoIsShopping([tick('mama', 5), tick('mama', 6), tick('teen', 1), tick('teen', 2)], 'papa', NOW)
    expect(r.shoppers).toEqual(['teen', 'mama'])
  })

  it('keeps a shown shopper while their last tick is recent (a slow shopper does not blink)', () => {
    expect(whoIsShopping([tick('mama', 2), tick('mama', 12)], 'papa', NOW, ['mama']).shoppers).toEqual(['mama'])
    expect(whoIsShopping([tick('mama', 11), tick('mama', 12)], 'papa', NOW, ['mama']).shoppers).toEqual([])
  })

  it('shows nobody new while I am ticking, but keeps a pill already shown', () => {
    const items = [tick('mama', 1), tick('mama', 2), tick('papa', 0)]
    expect(whoIsShopping(items, 'papa', NOW).shoppers).toEqual([])
    expect(whoIsShopping(items, 'papa', NOW, ['mama']).shoppers).toEqual(['mama'])
  })

  it('does not trust ticks from the future (a wrong clock, or a stale now after sleep)', () => {
    expect(whoIsShopping([tick('mama', -60), tick('mama', -61)], 'papa', NOW).shoppers).toEqual([])
    // A minute of clock difference between phones is fine.
    expect(whoIsShopping([tick('mama', -1), tick('mama', 0)], 'papa', NOW).shoppers).toEqual(['mama'])
  })

  it('skips unticked rows and bad timestamps', () => {
    const items = [
      { checked: false, checked_by: 'mama', checked_at: new Date(NOW).toISOString() },
      { checked: true, checked_by: 'mama', checked_at: 'not a date' },
      tick('mama', 1),
    ]
    expect(whoIsShopping(items, 'papa', NOW).shoppers).toEqual([])
  })
})
