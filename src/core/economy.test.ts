import { describe, expect, it } from 'vitest'
import { accountMonth, addMonths, jointMonth, paymentIn, perMonth, personalMonth, upcomingBills, type EconomyItem } from './economy'

let n = 0
const post = (p: Partial<EconomyItem>): EconomyItem => ({
  id: `i${++n}`,
  household_id: 'h',
  owner_id: null,
  member_id: null,
  kind: 'expense',
  name: `post ${n}`,
  category: null,
  amount: 100_00,
  every: 'month',
  start_on: '2026-01-01',
  end_on: null,
  varies: false,
  created_by: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  ...p,
})
const ym = (year: number, month: number) => ({ year, month })

describe('paymentIn', () => {
  it('pays monthly on the first payment day, from the first payment on', () => {
    const rent = post({ start_on: '2026-03-05' })
    expect(paymentIn(rent, ym(2026, 2))).toBeNull()
    expect(paymentIn(rent, ym(2026, 3))).toBe('2026-03-05')
    expect(paymentIn(rent, ym(2027, 1))).toBe('2027-01-05')
  })

  it('moves the 31st to the last day of a shorter month', () => {
    const p = post({ start_on: '2026-01-31' })
    expect(paymentIn(p, ym(2026, 2))).toBe('2026-02-28')
    expect(paymentIn(p, ym(2028, 2))).toBe('2028-02-29')
    expect(paymentIn(p, ym(2026, 4))).toBe('2026-04-30')
  })

  it('pays quarterly, half-yearly and yearly counted from the first payment, across new year', () => {
    const q = post({ every: 'quarter', start_on: '2026-11-01' })
    expect([11, 12, 1, 2, 3].map((m) => !!paymentIn(q, ym(m < 11 ? 2027 : 2026, m)))).toEqual([true, false, false, true, false])
    const y = post({ every: 'year', start_on: '2026-03-01' })
    expect(paymentIn(y, ym(2027, 3))).toBe('2027-03-01')
    expect(paymentIn(y, ym(2027, 9))).toBeNull()
    const h = post({ every: 'half', start_on: '2026-02-20' })
    expect(paymentIn(h, ym(2026, 8))).toBe('2026-08-20')
    expect(paymentIn(h, ym(2026, 5))).toBeNull()
  })

  it('stops after end_on and pays a one-off only in its own month', () => {
    const p = post({ start_on: '2026-01-15', end_on: '2026-06-10' })
    expect(paymentIn(p, ym(2026, 5))).toBe('2026-05-15')
    expect(paymentIn(p, ym(2026, 6))).toBeNull()
    const once = post({ every: 'once', start_on: '2026-12-02' })
    expect(paymentIn(once, ym(2026, 12))).toBe('2026-12-02')
    expect(paymentIn(once, ym(2027, 12))).toBeNull()
  })
})

describe('perMonth and addMonths', () => {
  it('spreads a regular payment over the months it covers', () => {
    expect(perMonth(post({ every: 'quarter', amount: 2400_00 }))).toBe(800_00)
    expect(perMonth(post({ every: 'year', amount: 1000 }))).toBe(83) // rounded to whole øre
    expect(perMonth(post({ every: 'once', amount: 5000 }))).toBe(0)
  })

  it('crosses years both ways', () => {
    expect(addMonths(ym(2026, 12), 1)).toEqual(ym(2027, 1))
    expect(addMonths(ym(2026, 1), -1)).toEqual(ym(2025, 12))
    expect(addMonths(ym(2026, 5), 24)).toEqual(ym(2028, 5))
  })
})

describe('jointMonth', () => {
  const items = [
    post({ kind: 'income', amount: 15_500_00, member_id: 'papa' }),
    post({ kind: 'income', amount: 4_500_00, every: 'quarter', start_on: '2026-01-20' }),
    post({ amount: 9_800_00, start_on: '2026-01-05' }),
    post({ amount: 6_600_00, every: 'quarter', start_on: '2026-01-01' }),
    post({ amount: 349_00, every: 'once', start_on: '2026-12-01' }),
    post({ amount: 999_00, every: 'once', start_on: '2026-11-30' }), // last month: not counted
    post({ amount: 500_00, start_on: '2027-01-01' }), // not started yet
    post({ amount: 700_00, end_on: '2026-10-31' }), // stopped
    post({ owner_id: 'mama', amount: 299_00 }), // personal: not on the joint page
  ]

  it('counts regular posts per month and only this month’s one-offs', () => {
    expect(jointMonth(items, ym(2026, 12))).toEqual({
      income: 15_500_00 + 1_500_00,
      fixed: 9_800_00 + 2_200_00,
      once: 349_00,
      left: 17_000_00 - 12_000_00 - 349_00,
    })
  })

  it('stops counting a cancelled post from the month of its first missed payment', () => {
    const monthly = post({ start_on: '2026-01-15', end_on: '2026-06-10' }) // cancelled before June's payment
    expect(jointMonth([monthly], ym(2026, 5)).fixed).toBe(100_00)
    expect(jointMonth([monthly], ym(2026, 6)).fixed).toBe(0)
    const quarterly = post({ every: 'quarter', amount: 300_00, start_on: '2026-01-01', end_on: '2026-05-31' }) // last paid April
    expect(jointMonth([quarterly], ym(2026, 4)).fixed).toBe(100_00)
    expect(jointMonth([quarterly], ym(2026, 5)).fixed).toBe(0)
    expect(jointMonth([post({ start_on: '2026-03-20', end_on: '2026-03-25' })], ym(2026, 3)).fixed).toBe(100_00)
  })

  it('counts a one-off income (an aconto refund) as income in its month', () => {
    const refund = post({ kind: 'income', every: 'once', amount: 1_240_00, start_on: '2026-03-15' })
    expect(jointMonth([refund], ym(2026, 3)).income).toBe(1_240_00)
  })
})

describe('personalMonth', () => {
  it('subtracts what the person pays into the joint account, and only their own posts', () => {
    const items = [
      post({ owner_id: 'papa', kind: 'income', amount: 21_400_00 }),
      post({ owner_id: 'papa', amount: 790_00 }),
      post({ owner_id: 'papa', every: 'once', amount: 600_00, start_on: '2026-12-02' }),
      post({ kind: 'income', member_id: 'papa', amount: 15_500_00 }),
      post({ kind: 'income', member_id: 'mama', amount: 14_500_00 }),
      post({ owner_id: 'mama', amount: 9_999_00 }),
    ]
    expect(personalMonth(items, 'papa', ym(2026, 12))).toEqual({
      income: 21_400_00,
      fixed: 790_00,
      once: 600_00,
      toJoint: 15_500_00,
      left: 21_400_00 - 790_00 - 600_00 - 15_500_00,
    })
  })
})

describe('upcomingBills', () => {
  it('lists regular expenses due in the window, soonest first, across the month end', () => {
    const rent = post({ name: 'Husleje', start_on: '2026-01-05' })
    const insurance = post({ name: 'Bilforsikring', every: 'quarter', start_on: '2026-01-01', amount: 1_650_00 })
    const salary = post({ name: 'Løn', kind: 'income' })
    const gift = post({ name: 'Gave', every: 'once', start_on: '2026-12-20' })
    const bills = upcomingBills([rent, insurance, salary, gift], '2026-12-04', 31)
    // The window ends 4 January, so January's rent (the 5th) is not in it yet.
    expect(bills.map((b) => `${b.day} ${b.item.name}`)).toEqual(['2026-12-05 Husleje', '2027-01-01 Bilforsikring'])
  })

  it('includes a bill due today and leaves out one paid yesterday', () => {
    const p = post({ start_on: '2026-01-04' })
    expect(upcomingBills([p], '2026-12-04', 3).map((b) => b.day)).toEqual(['2026-12-04'])
    expect(upcomingBills([p], '2026-12-05', 3)).toEqual([])
  })
})

describe('accountMonth', () => {
  it('sums the joint account or one person, and the accounts add up to the family', () => {
    const items = [
      post({ owner_id: 'papa', kind: 'income', amount: 20_000_00 }),
      post({ owner_id: 'papa', amount: 500_00 }),
      post({ owner_id: 'mama', kind: 'income', amount: 18_000_00 }),
      post({ kind: 'income', member_id: 'papa', amount: 10_000_00 }),
      post({ kind: 'income', member_id: 'mama', amount: 9_000_00 }),
      post({ amount: 12_000_00 }),
    ]
    const dec = ym(2026, 12)
    expect(accountMonth(items, null, dec)).toMatchObject({ income: 19_000_00, fixed: 12_000_00, toJoint: 0, left: 7_000_00 })
    expect(accountMonth(items, 'papa', dec)).toMatchObject({ income: 20_000_00, toJoint: 10_000_00, left: 9_500_00 })
    expect(accountMonth(items, 'mama', dec).left).toBe(9_000_00)
    // Money moved into the joint account is counted once: 38,000 earned − 12,500 spent.
    const total = [null, 'papa', 'mama'].reduce((sum, who) => sum + accountMonth(items, who, dec).left, 0)
    expect(total).toBe(25_500_00)
  })
})
