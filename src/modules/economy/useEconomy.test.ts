// @vitest-environment happy-dom
// Characterisation tests of Økonomi's data hook (docs/REFACTOR-PLAN.md step 4): when it reads, what it keeps on the
// phone and when, so moving its parts into core can't change them unnoticed.
import { act, cleanup, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EconomyAccount, EconomyItem } from '../../core/economy'
import { requestRefresh } from '../../core/refresh'
import { PageActive } from '../../ui'
import { NETWORK, calls, deferred, fakeClient, resetFake, resume, setOnline, type Call } from '../../test/fakeSupabase'
import { useEconomy, type EconomyDraft } from './useEconomy'

vi.mock('@supabase/supabase-js', async (original) => ({
  ...(await original<typeof import('@supabase/supabase-js')>()),
  createClient: () => fakeClient,
}))

const HH = 'h1'
const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
const reads = () => calls().filter((c) => c.action === 'select')
const ITEMS_KEY = `homehubb:economy:${HH}`
const ACCOUNTS_KEY = `homehubb:economy-accounts:${HH}`

const account = (id: string, name: string, owner_id: string | null, created_at = '2026-01-01T00:00:00Z'): EconomyAccount => ({
  id,
  household_id: HH,
  name,
  owner_id,
  created_at,
  updated_at: created_at,
})

const item = (id: string, name: string): EconomyItem => ({
  id,
  household_id: HH,
  account_id: 'a1',
  to_account_id: null,
  owner_id: null,
  member_id: null,
  kind: 'expense',
  name,
  category: null,
  amount: 10000,
  every: 'month',
  start_on: '2026-01-05',
  pay_day: 'date',
  end_on: null,
  varies: false,
  created_by: 'u1',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
})

const draft: EconomyDraft = {
  account_id: 'a1',
  to_account_id: null,
  owner_id: null,
  member_id: null,
  kind: 'expense',
  name: 'Ny',
  category: null,
  amount: 500,
  every: 'once',
  start_on: '2026-03-01',
  pay_day: 'date',
  varies: false,
}

/** Answers reads with the given rows. */
function server(items: EconomyItem[], accounts: EconomyAccount[]) {
  return (c: Call) => (c.action !== 'select' ? {} : { data: c.table === 'economy_items' ? items : accounts })
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  setOnline(true, false)
  resetFake()
})
afterEach(() => {
  cleanup()
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  vi.useRealTimers()
})

describe('useEconomy', () => {
  it('reads posts and accounts on mount, sorts the accounts and keeps both on the phone', async () => {
    resetFake(server([item('i1', 'Husleje')], [account('a2', 'Ida', 'u1'), account('a1', 'Fælles', null)]))
    const { result } = renderHook(() => useEconomy(HH))
    expect(result.current.loaded).toBe(false)
    await settle()
    expect(reads().map((c) => c.table)).toEqual(['economy_items', 'economy_accounts'])
    expect(result.current.accounts.map((a) => a.name)).toEqual(['Fælles', 'Ida'])
    expect(result.current.loaded).toBe(true)
    expect(JSON.parse(localStorage.getItem(ITEMS_KEY)!)).toHaveLength(1)
    expect((JSON.parse(localStorage.getItem(ACCOUNTS_KEY)!) as EconomyAccount[]).map((a) => a.name)).toEqual(['Fælles', 'Ida'])
  })

  it('shows what is kept on the phone at once, loaded only when both posts and accounts were kept', () => {
    localStorage.setItem(ITEMS_KEY, JSON.stringify([item('i1', 'Husleje')]))
    resetFake(() => NETWORK)
    const postsOnly = renderHook(() => useEconomy(HH))
    expect(postsOnly.result.current.items.map((i) => i.name)).toEqual(['Husleje'])
    expect(postsOnly.result.current.loaded).toBe(false)
    postsOnly.unmount()

    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify([account('a1', 'Fælles', null)]))
    const both = renderHook(() => useEconomy(HH))
    expect(both.result.current.loaded).toBe(true)
    expect(both.result.current.accounts.map((a) => a.name)).toEqual(['Fælles'])
  })

  it('a first start without signal keeps nothing on the phone and says the load failed', async () => {
    resetFake(() => NETWORK)
    const { result } = renderHook(() => useEconomy(HH))
    await settle()
    expect(result.current.failed).toBe(true)
    expect(result.current.loaded).toBe(false)
    expect(localStorage.getItem(ITEMS_KEY)).toBeNull()
    expect(localStorage.getItem(ACCOUNTS_KEY)).toBeNull()
  })

  it('a failed read keeps what is shown; the next good read clears the failure', async () => {
    let ok = true
    resetFake((c) => (ok ? server([item('i1', 'Husleje')], [account('a1', 'Fælles', null)])(c) : NETWORK))
    const { result } = renderHook(() => useEconomy(HH))
    await settle()
    ok = false
    await act(() => requestRefresh())
    expect([result.current.failed, result.current.items.length]).toEqual([true, 1])
    ok = true
    await act(() => requestRefresh())
    expect(result.current.failed).toBe(false)
  })

  it('reads again on resume and on pull to refresh, and not when the app goes to the background', async () => {
    renderHook(() => useEconomy(HH))
    await settle()
    expect(reads()).toHaveLength(2)
    act(() => resume())
    await settle()
    expect(reads()).toHaveLength(4)
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await settle()
    expect(reads()).toHaveLength(4)
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    await act(() => requestRefresh())
    expect(reads()).toHaveLength(6)
  })

  it('reads again when swiped back to (the page stays mounted), not when swiped away', async () => {
    let active = true
    const wrapper = ({ children }: { children: ReactNode }) => createElement(PageActive.Provider, { value: active }, children)
    const { rerender } = renderHook(() => useEconomy(HH), { wrapper })
    await settle()
    active = false
    rerender()
    await settle()
    expect(reads()).toHaveLength(2)
    active = true
    rerender()
    await settle()
    expect(reads()).toHaveLength(4)
  })

  it('stops reading once the page is gone', async () => {
    const { unmount } = renderHook(() => useEconomy(HH))
    await settle()
    unmount()
    act(() => resume())
    await act(() => requestRefresh())
    expect(reads()).toHaveLength(2)
  })

  it('ignores a read that started before a change made on this phone', async () => {
    const held: ReturnType<typeof deferred>[] = []
    let hold = false
    resetFake((c) => {
      if (c.action === 'insert') return { data: { ...item('n1', 'Ny'), ...(c.payload as object) } }
      if (!hold) return { data: [] }
      const d = deferred()
      held.push(d)
      return d.promise
    })
    const { result } = renderHook(() => useEconomy(HH))
    await settle()
    hold = true
    void requestRefresh() // starts a read that will answer with the old list
    await settle()
    let message: string | null = 'unset'
    await act(async () => {
      message = await result.current.add('n1', draft)
    })
    expect(message).toBeNull()
    expect(result.current.items.map((i) => i.id)).toEqual(['n1'])
    // The read from before the change answers last, with the old (empty) list: it must not hide the new post.
    held[0].resolve({ data: [] })
    held[1].resolve({ data: [] })
    await settle()
    expect(result.current.items.map((i) => i.id)).toEqual(['n1'])
  })

  it('a failed change says so: offline gets its own text', async () => {
    resetFake((c) => (c.action === 'select' ? { data: [] } : NETWORK))
    const { result } = renderHook(() => useEconomy(HH))
    await settle()
    let online: string | null = null
    await act(async () => {
      online = await result.current.remove('i1')
    })
    setOnline(false, false)
    let offline: string | null = null
    await act(async () => {
      offline = await result.current.remove('i1')
    })
    expect([online, offline]).toEqual(['Det blev ikke gemt. Prøv igen.', 'Kræver internet. Prøv igen, når du har forbindelse.'])
  })
})
