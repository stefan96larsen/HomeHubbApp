import { describe, expect, it } from 'vitest'
import { onRefresh, requestRefresh } from './refresh'

describe('refresh', () => {
  it('runs every registered loader and waits for them, also when one fails', async () => {
    const done: string[] = []
    const offA = onRefresh(async () => {
      await new Promise((r) => setTimeout(r, 5))
      done.push('a')
    })
    const offB = onRefresh(() => Promise.reject(new Error('offline')))
    const offC = onRefresh(() => {
      done.push('c')
      return Promise.resolve()
    })
    await requestRefresh()
    expect(done.sort()).toEqual(['a', 'c'])
    offA()
    offB()
    offC()
    await requestRefresh()
    expect(done).toHaveLength(2)
  })
})
