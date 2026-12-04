import { describe, expect, it } from 'vitest'
import type { ShoppingItem } from '../../core/types'
import { applyOps, upsertById, withoutMissingRef, type Op } from './queue'

const item = (id: string, name: string, extra: Partial<ShoppingItem> = {}): ShoppingItem => ({
  id,
  household_id: 'h',
  name,
  quantity: null,
  note: null,
  category_id: null,
  added_by: 'u',
  checked: false,
  checked_by: null,
  checked_at: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  ...extra,
})

describe('applyOps (offline queue on top of server state)', () => {
  const server = [item('1', 'Milk'), item('2', 'Bread')]

  it('returns server state unchanged when the queue is empty', () => {
    expect(applyOps(server, [])).toBe(server)
  })

  it('applies inserts, updates and deletes in order', () => {
    const ops: Op[] = [
      { kind: 'insert', item: item('3', 'Eggs') },
      { kind: 'update', id: '1', patch: { checked: true } },
      { kind: 'delete', ids: ['2'] },
    ]
    const out = applyOps(server, ops)
    expect(out.map((i) => i.name)).toEqual(['Milk', 'Eggs'])
    expect(out.find((i) => i.id === '1')?.checked).toBe(true)
  })

  it('does not duplicate an insert that the server already has (retry after a lost response)', () => {
    const out = applyOps(server, [{ kind: 'insert', item: item('1', 'Milk') }])
    expect(out).toHaveLength(2)
  })

  it('updates an item that was inserted offline', () => {
    const out = applyOps(server, [
      { kind: 'insert', item: item('3', 'Eggs') },
      { kind: 'update', id: '3', patch: { quantity: '10' } },
    ])
    expect(out.find((i) => i.id === '3')?.quantity).toBe('10')
  })

  it('never mutates the server array', () => {
    const copy = structuredClone(server)
    applyOps(server, [{ kind: 'update', id: '1', patch: { name: 'Oat milk' } }])
    expect(server).toEqual(copy)
  })
})

describe('upsertById (realtime events)', () => {
  it('replaces an existing row and appends a new one', () => {
    const list = [item('1', 'Milk')]
    expect(upsertById(list, item('1', 'Oat milk'))[0].name).toBe('Oat milk')
    expect(upsertById(list, item('2', 'Bread'))).toHaveLength(2)
  })
})

describe('withoutMissingRef (category or store deleted while offline)', () => {
  const storeErr = 'insert or update on table "shopping_items" violates foreign key constraint "shopping_items_store_fk"'
  const catErr = 'insert or update on table "shopping_items" violates foreign key constraint "shopping_items_category_id_fkey"'

  it('drops only the store the error names, keeping the category', () => {
    const op: Op = { kind: 'insert', item: item('1', 'Milk', { category_id: 'c', store_id: 's' }) }
    const out = withoutMissingRef(op, storeErr)
    expect(out?.kind === 'insert' && out.item).toMatchObject({ category_id: 'c', store_id: null })
  })

  it('drops the category from an update', () => {
    const op: Op = { kind: 'update', id: '1', patch: { category_id: 'c', store_id: 's' } }
    expect(withoutMissingRef(op, catErr)).toEqual({ kind: 'update', id: '1', patch: { category_id: null, store_id: 's' } })
  })

  it('gives up when there is nothing to drop', () => {
    expect(withoutMissingRef({ kind: 'update', id: '1', patch: { checked: true } }, storeErr)).toBeNull()
    expect(withoutMissingRef({ kind: 'delete', ids: ['1'] }, catErr)).toBeNull()
  })
})
