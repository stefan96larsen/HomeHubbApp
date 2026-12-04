import { describe, expect, it } from 'vitest'
import type { HubModule } from '../core/module'
import type { Member } from '../core/types'
import { AREAS, type HubArea } from './modules'
import { resolvePlace, visibleAreas } from './place'

const mod = (id: string): HubModule => ({ id, title: id, Page: () => null })
const member = (role: Member['role']): Member => ({ user_id: 'u', household_id: 'h', display_name: 'X', color: '#3b82f6', role })
const TEST_AREAS: HubArea[] = [
  { id: 'a', title: 'A', icon: 'basket', hint: '', modules: [mod('list'), mod('plan')] },
  { id: 'b', title: 'B', icon: 'lock', hint: '', modules: [mod('one'), mod('two')], visibleTo: (m) => m.role === 'admin' },
]

describe('visibleAreas', () => {
  it('hides an area from someone it is not for, and while it is unknown who you are', () => {
    expect(visibleAreas(TEST_AREAS, member('admin')).map((a) => a.id)).toEqual(['a', 'b'])
    expect(visibleAreas(TEST_AREAS, member('member')).map((a) => a.id)).toEqual(['a'])
    expect(visibleAreas(TEST_AREAS, null).map((a) => a.id)).toEqual(['a'])
  })
})

it('opens on an area everyone can see', () => {
  expect(AREAS[0].visibleTo).toBeUndefined()
})

describe('resolvePlace', () => {
  it('reopens the stored area and page', () => {
    const { area, index } = resolvePlace({ area: 'b', pages: { a: 'plan', b: 'two' } }, TEST_AREAS)
    expect([area.id, index]).toEqual(['b', 1])
  })

  it('falls back to the first area when the stored one is hidden or gone', () => {
    const shown = visibleAreas(TEST_AREAS, member('member'))
    expect(resolvePlace({ area: 'b', pages: { a: 'plan' } }, shown)).toMatchObject({ area: { id: 'a' }, index: 1 })
    expect(resolvePlace({ area: 'gone', pages: {} }, TEST_AREAS)).toMatchObject({ area: { id: 'a' }, index: 0 })
  })

  it('falls back to the first page for a removed page and ignores junk from storage', () => {
    expect(resolvePlace({ area: 'a', pages: { a: 'removed' } }, TEST_AREAS).index).toBe(0)
    expect(resolvePlace('nonsense', TEST_AREAS)).toMatchObject({ area: { id: 'a' }, index: 0 })
    expect(resolvePlace({ area: 'a' }, TEST_AREAS)).toMatchObject({ area: { id: 'a' }, index: 0 })
  })
})
