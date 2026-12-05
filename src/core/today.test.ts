// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useOnResume } from './refresh'
import { useToday } from './today'

const visible = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 2, 12, 23, 59, 0))
})
afterEach(() => {
  cleanup()
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  vi.useRealTimers()
})

describe('useToday', () => {
  it('moves to the next day just after midnight', async () => {
    const { result } = renderHook(() => useToday())
    expect(result.current).toBe('2026-03-12')
    await act(() => vi.advanceTimersByTimeAsync(64_999))
    expect(result.current).toBe('2026-03-12')
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(result.current).toBe('2026-03-13')
    await act(() => vi.advanceTimersByTimeAsync(24 * 3600_000))
    expect(result.current).toBe('2026-03-14')
  })

  it('with `every`, checks on that interval', async () => {
    vi.setSystemTime(new Date(2026, 2, 12, 23, 59, 30))
    const { result } = renderHook(() => useToday({ every: 60_000 }))
    await act(() => vi.advanceTimersByTimeAsync(59_999))
    expect(result.current).toBe('2026-03-12')
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(result.current).toBe('2026-03-13')
  })

  it('checks when the app comes back to the front (the timer may not have run in the background)', () => {
    const { result } = renderHook(() => useToday())
    vi.setSystemTime(new Date(2026, 2, 14, 8, 0))
    visible('hidden')
    expect(result.current).toBe('2026-03-12')
    visible('visible')
    expect(result.current).toBe('2026-03-14')
  })

  it('paused while not active, and checks at once when active again', async () => {
    const { result, rerender } = renderHook(({ active }) => useToday({ active, every: 60_000 }), { initialProps: { active: false } })
    vi.setSystemTime(new Date(2026, 2, 13, 9, 0))
    visible('visible')
    await act(() => vi.advanceTimersByTimeAsync(120_000))
    expect(result.current).toBe('2026-03-12')
    rerender({ active: true })
    expect(result.current).toBe('2026-03-13')
  })
})

describe('useOnResume', () => {
  it('runs the latest function each time the app comes back to the front, only while enabled', () => {
    const calls: string[] = []
    const { rerender, unmount } = renderHook(({ name, enabled }) => useOnResume(() => calls.push(name), enabled), {
      initialProps: { name: 'a', enabled: true },
    })
    visible('hidden')
    visible('visible')
    rerender({ name: 'b', enabled: true })
    visible('visible')
    rerender({ name: 'c', enabled: false })
    visible('visible')
    rerender({ name: 'd', enabled: true })
    unmount()
    visible('visible')
    expect(calls).toEqual(['a', 'b'])
  })
})
