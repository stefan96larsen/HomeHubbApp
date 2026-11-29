import { describe, expect, it } from 'vitest'
import { amountLabel, nameKey, normaliseAmount } from './amount'

describe('normaliseAmount', () => {
  it('keeps plain numbers', () => {
    expect(normaliseAmount('3')).toBe('3')
    expect(normaliseAmount(' 12 ')).toBe('12')
  })
  it('drops "x" and "stk", which only mean "pieces"', () => {
    expect(normaliseAmount('2x')).toBe('2')
    expect(normaliseAmount('x2')).toBe('2')
    expect(normaliseAmount('2 stk')).toBe('2')
    expect(normaliseAmount('2 stk.')).toBe('2')
  })
  it('writes units the same way every time', () => {
    expect(normaliseAmount('500G')).toBe('500 g')
    expect(normaliseAmount('1,5 L')).toBe('1,5 l')
    expect(normaliseAmount('2  poser')).toBe('2 poser')
  })
  it('keeps free text it does not understand', () => {
    expect(normaliseAmount('en stor')).toBe('en stor')
    expect(normaliseAmount('2 store')).toBe('2 store')
  })
  it('treats empty as no amount', () => {
    expect(normaliseAmount('')).toBeNull()
    expect(normaliseAmount('   ')).toBeNull()
    expect(normaliseAmount(null)).toBeNull()
  })
})

describe('amountLabel', () => {
  it('shows 1 when no amount was given', () => {
    expect(amountLabel(null)).toBe('1')
    expect(amountLabel('4')).toBe('4')
    expect(amountLabel('2x')).toBe('2')
  })
})

describe('nameKey', () => {
  it('ignores case and surrounding spaces, including Danish letters', () => {
    expect(nameKey('  Æbler ')).toBe('æbler')
    expect(nameKey('MÆLK')).toBe(nameKey('mælk'))
  })
})
