// @vitest-environment happy-dom
// householdChannel on its own; how Madplan and Opgaver use it is pinned by useMeals.test.ts and useTodo.test.ts.
import { describe, expect, it, vi } from 'vitest'
import { emit, fakeClient, reconnect, resetFake, subscriptions } from '../test/fakeSupabase'
import { householdChannel } from './realtime'

vi.mock('@supabase/supabase-js', async (original) => ({
  ...(await original<typeof import('@supabase/supabase-js')>()),
  createClient: () => fakeClient,
}))

describe('householdChannel', () => {
  it('passes the family’s changes to onChange, deletes by id to onDelete only, and reads on connect', () => {
    resetFake()
    const changes: string[] = []
    const deleted: string[] = []
    let connected = 0
    const close = householdChannel(
      'test',
      'h1',
      { items: { onChange: (c) => changes.push(c.eventType), onDelete: (id) => deleted.push(id) } },
      () => connected++,
    )
    expect(subscriptions().sort()).toEqual(['* items household_id=eq.h1', 'DELETE items -'])
    emit('items', 'INSERT', { new: { id: 'a' } })
    emit('items', 'UPDATE', { new: { id: 'a' } })
    // Even if the server sent a delete to the filtered listener (replica identity full), it never reaches onChange.
    emit('items', 'DELETE', { old: { id: 'a' } }, { toFiltered: true })
    emit('items', 'DELETE', { old: {} })
    reconnect()
    expect([changes, deleted, connected]).toEqual([['INSERT', 'UPDATE'], ['a'], 1])
    close()
    expect(subscriptions()).toEqual([])
  })
})
