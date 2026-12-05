import { describe, expect, it } from 'vitest'
import { findOnList } from './onList'

const row = (id: string, name: string, checked: boolean) => ({ id, name, checked })

describe('findOnList', () => {
  it('finds the open row and the bought row for the same name, ignoring case and spaces', () => {
    const rows = [
      row('a', 'Brød', false),
      row('b', 'mælk', true),
      row('c', ' Mælk ', false),
      row('d', 'MÆLK', true),
      row('e', 'mælk', false),
    ]
    expect(findOnList(rows, 'Mælk')).toEqual({ open: rows[2], bought: rows[1] })
  })

  it('finds only a bought row, or nothing', () => {
    const rows = [row('a', 'Æg', true), row('b', 'Æg', true)]
    expect(findOnList(rows, 'æg')).toEqual({ open: undefined, bought: rows[0] })
    expect(findOnList(rows, 'Ost')).toEqual({ open: undefined, bought: undefined })
  })
})
