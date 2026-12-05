import { describe, expect, it } from 'vitest'
import { createLiveLog } from './liveLog'

const add = (x: string) => (list: string[]) => [...list, x]

describe('createLiveLog', () => {
  it('puts the changes a read missed back on top of its (older) answer', () => {
    const log = createLiveLog<string[]>()
    log.record(add('before')) // arrived before the read started: the answer has it
    const read = log.begin()
    log.record(add('a'))
    log.record(add('b'))
    expect(log.end(read)(['before'])).toEqual(['before', 'a', 'b'])
  })

  it('keeps nothing while no read is on its way, and lets go of everything once the last read is done', () => {
    const log = createLiveLog<string[]>()
    log.record(add('a'))
    expect(log.kept()).toBe(0)
    const read = log.begin()
    log.record(add('b'))
    expect(log.kept()).toBe(1)
    expect(log.end(read)([])).toEqual(['b'])
    expect(log.kept()).toBe(0)
  })

  it('with overlapping reads, keeps a change until the oldest read has used it', () => {
    const log = createLiveLog<string[]>()
    const first = log.begin()
    log.record(add('a'))
    const second = log.begin()
    log.record(add('b'))
    expect(log.end(second)([])).toEqual(['b'])
    expect(log.end(first)([])).toEqual(['a', 'b']) // 'a' and 'b' still kept for the older read
    const third = log.begin()
    expect(log.end(third)([])).toEqual([]) // nothing left once every read is done
  })

  it('two reads started at the same moment end one at a time', () => {
    const log = createLiveLog<string[]>()
    const one = log.begin()
    const two = log.begin()
    log.record(add('a'))
    expect(log.end(one)([])).toEqual(['a'])
    log.record(add('b'))
    expect(log.end(two)([])).toEqual(['a', 'b'])
  })

  it('a failed read must still end: later reads start clean', () => {
    const log = createLiveLog<string[]>()
    const failed = log.begin()
    log.record(add('a'))
    log.end(failed) // its answer is never used
    log.record(add('after'))
    const next = log.begin()
    expect(log.end(next)(['x'])).toEqual(['x'])
  })
})
