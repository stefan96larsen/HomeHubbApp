import { describe, expect, it } from 'vitest'
import { moveItem, shiftFor, targetIndex } from './sortable'

describe('targetIndex', () => {
  const centers = [25, 75, 125, 175] // rows of 50 px
  it('stays put for small moves', () => {
    expect(targetIndex(centers, 1, 75 + 20)).toBe(1)
  })
  it('moves down past rows whose centre it crossed', () => {
    expect(targetIndex(centers, 0, 25 + 110)).toBe(2)
    expect(targetIndex(centers, 0, 1000)).toBe(3)
  })
  it('moves up', () => {
    expect(targetIndex(centers, 3, 175 - 110)).toBe(1)
    expect(targetIndex(centers, 3, -100)).toBe(0)
  })
})

describe('moveItem', () => {
  it('moves an item without touching the original', () => {
    const list = ['a', 'b', 'c', 'd']
    expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveItem(list, 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(moveItem(list, 1, 1)).toEqual(list)
    expect(list).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('shiftFor', () => {
  it('rows between the old and new place step aside', () => {
    expect([0, 1, 2, 3].map((k) => shiftFor(k, 0, 2))).toEqual([0, -1, -1, 0])
    expect([0, 1, 2, 3].map((k) => shiftFor(k, 3, 1))).toEqual([0, 1, 1, 0])
  })
})
