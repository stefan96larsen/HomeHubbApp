import { describe, expect, it } from 'vitest'
import { applyTodoOps, cleanTodoName, splitTodos, upsertTodo, type TodoItem } from './todo'

const item = (id: string, over: Partial<TodoItem> = {}): TodoItem => ({
  id,
  household_id: 'h',
  name: id,
  done: false,
  done_at: null,
  created_by: null,
  created_at: '2026-12-04T10:00:00Z',
  updated_at: '2026-12-04T10:00:00Z',
  ...over,
})

describe('applyTodoOps', () => {
  it('adds, changes and removes in order', () => {
    const out = applyTodoOps(
      [item('a'), item('b')],
      [
        { kind: 'insert', item: item('c') },
        { kind: 'update', id: 'a', patch: { done: true, done_at: '2026-12-04T11:00:00Z' } },
        { kind: 'delete', ids: ['b'] },
      ],
    )
    expect(out.map((i) => [i.id, i.done])).toEqual([
      ['a', true],
      ['c', false],
    ])
  })

  it('does not add a task twice when the server already has it (a resent insert)', () => {
    const out = applyTodoOps([item('a', { name: 'Fra serveren' })], [{ kind: 'insert', item: item('a', { name: 'Lokal' }) }])
    expect(out).toHaveLength(1)
    expect(out[0].name).toBe('Fra serveren')
  })

  it('ignores a change to a task deleted on another phone', () => {
    expect(applyTodoOps([item('a')], [{ kind: 'update', id: 'gone', patch: { name: 'x' } }])).toEqual([item('a')])
  })

  it('an undone tick ends up open again', () => {
    const out = applyTodoOps(
      [item('a')],
      [
        { kind: 'update', id: 'a', patch: { done: true, done_at: '2026-12-04T11:00:00Z' } },
        { kind: 'update', id: 'a', patch: { done: false, done_at: null } },
      ],
    )
    expect(out[0]).toMatchObject({ done: false, done_at: null })
  })
})

describe('upsertTodo', () => {
  it('replaces the row with the same id, or adds it', () => {
    expect(upsertTodo([item('a')], item('a', { name: 'Ny' }))[0].name).toBe('Ny')
    expect(upsertTodo([item('a')], item('b')).map((i) => i.id)).toEqual(['a', 'b'])
  })
})

describe('cleanTodoName', () => {
  it('trims, joins spaces and starts with a capital letter', () => {
    expect(cleanTodoName('  skift   pære i entréen ')).toBe('Skift pære i entréen')
    expect(cleanTodoName('ændr adresse')).toBe('Ændr adresse')
  })
  it('gives an empty name for blank input', () => {
    expect(cleanTodoName('   ')).toBe('')
  })
  it('keeps to the table limit of 120 characters', () => {
    expect(cleanTodoName('a'.repeat(200))).toHaveLength(120)
  })
})

describe('splitTodos', () => {
  it('shows the newest open task first and the last one done first', () => {
    const { open, done } = splitTodos([
      item('old', { created_at: '2026-12-01T10:00:00Z' }),
      item('new', { created_at: '2026-12-04T10:00:00Z' }),
      item('done1', { done: true, done_at: '2026-12-02T10:00:00Z' }),
      item('done2', { done: true, done_at: '2026-12-03T10:00:00Z' }),
    ])
    expect(open.map((i) => i.id)).toEqual(['new', 'old'])
    expect(done.map((i) => i.id)).toEqual(['done2', 'done1'])
  })
})
