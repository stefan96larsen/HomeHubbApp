import { describe, expect, it } from 'vitest'
import {
  CHEERS,
  applyTodoOps,
  cleanTodoName,
  cleanTodoNote,
  daysUntil,
  dueText,
  pickCheer,
  splitTodos,
  upsertTodo,
  type TodoItem,
} from './todo'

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

describe('splitTodos with deadlines', () => {
  it('puts the nearest deadline first, then tasks without one (newest first)', () => {
    const { open } = splitTodos([
      item('nodate-old', { created_at: '2026-12-01T10:00:00Z' }),
      item('later', { due_on: '2026-12-20' }),
      item('nodate-new', { created_at: '2026-12-04T11:00:00Z' }),
      item('soon', { due_on: '2026-12-05' }),
      item('late', { due_on: '2026-11-30' }),
    ])
    expect(open.map((i) => i.id)).toEqual(['late', 'soon', 'later', 'nodate-new', 'nodate-old'])
  })

  it('treats a task from an old cache (no due_on field) as having no deadline', () => {
    const { due_on: _, ...old } = item('old')
    const { open } = splitTodos([old, item('dated', { due_on: '2027-01-01' })])
    expect(open.map((i) => i.id)).toEqual(['dated', 'old'])
  })
})

describe('daysUntil', () => {
  it('counts whole calendar days, also across the change to and from summer time', () => {
    expect(daysUntil('2026-12-04', '2026-12-04')).toBe(0)
    expect(daysUntil('2026-12-05', '2026-12-04')).toBe(1)
    expect(daysUntil('2026-12-01', '2026-12-04')).toBe(-3)
    expect(daysUntil('2027-03-29', '2027-03-27')).toBe(2)
    expect(daysUntil('2027-10-31', '2027-10-30')).toBe(1)
    expect(daysUntil('2027-01-01', '2026-12-31')).toBe(1)
  })
})

describe('dueText', () => {
  const today = '2026-12-04'
  it('says today, tomorrow, days, weeks and months left', () => {
    expect(dueText('2026-12-04', today)).toEqual({ text: 'I dag', tone: 'soon' })
    expect(dueText('2026-12-05', today)).toEqual({ text: 'I morgen', tone: 'soon' })
    expect(dueText('2026-12-06', today)).toEqual({ text: '2 dage igen', tone: 'later' })
    expect(dueText('2026-12-17', today).text).toBe('13 dage igen')
    expect(dueText('2026-12-18', today).text).toBe('2 uger igen')
    expect(dueText('2027-01-31', today).text).toBe('8 uger igen')
    expect(dueText('2027-02-02', today).text).toBe('2 måneder igen')
  })
  it('says how late an overdue task is', () => {
    expect(dueText('2026-12-03', today)).toEqual({ text: '1 dag over tid', tone: 'late' })
    expect(dueText('2026-11-30', today)).toEqual({ text: '4 dage over tid', tone: 'late' })
  })
})

describe('cleanTodoNote', () => {
  it('trims, keeps line breaks and gives null for blank', () => {
    expect(cleanTodoNote('  Ring først\nKoden er 12 ')).toBe('Ring først\nKoden er 12')
    expect(cleanTodoNote(' \n ')).toBeNull()
    expect(cleanTodoNote('a'.repeat(1200))).toHaveLength(1000)
  })
})

describe('pickCheer', () => {
  it('never says the same thing twice in a row', () => {
    for (const r of [0, 0.3, 0.6, 0.9999]) expect(pickCheer('Godt gået', r)).not.toBe('Godt gået')
  })
  it('can say any of them the first time', () => {
    expect(pickCheer(null, 0)).toBe(CHEERS[0])
    expect(pickCheer(null, 0.9999)).toBe(CHEERS[CHEERS.length - 1])
  })
})
