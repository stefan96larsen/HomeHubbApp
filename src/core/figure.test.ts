import { describe, expect, it } from 'vitest'
import { figureFor } from './figure'

const today = new Date(2026, 10, 30)

describe('figureFor', () => {
  it('gives the plain toast until something is chosen', () => {
    expect(figureFor(null, 1996, today)).toBe('toast')
    expect(figureFor('mand', null, today)).toBe('toast')
    expect(figureFor('mand', 2030, today)).toBe('toast')
  })
  it('follows the owner table at the age boundaries', () => {
    expect(figureFor('mand', 1996, today)).toBe('papa') // 30
    expect(figureFor('kvinde', 1996, today)).toBe('mama')
    expect(figureFor('kvinde', 2024, today)).toBe('baby') // 2
    expect(figureFor('mand', 2023, today)).toBe('dreng') // 3
    expect(figureFor('kvinde', 2014, today)).toBe('pige') // 12
    expect(figureFor('kvinde', 2013, today)).toBe('teen-pige') // 13
    expect(figureFor('mand', 2007, today)).toBe('teen-dreng') // 19
    expect(figureFor('mand', 2006, today)).toBe('papa') // 20
    expect(figureFor('mand', 1967, today)).toBe('papa') // 59
    expect(figureFor('kvinde', 1966, today)).toBe('bedstemor') // 60
    expect(figureFor('mand', 1950, today)).toBe('bedstefar')
  })
  it('keeps "Vil ikke sige" neutral, except for babies and grandparents', () => {
    expect(figureFor('andet', 1996, today)).toBe('toast')
    expect(figureFor('andet', 2025, today)).toBe('baby')
    expect(figureFor('andet', 1950, today)).toBe('bedstefar')
  })
})
