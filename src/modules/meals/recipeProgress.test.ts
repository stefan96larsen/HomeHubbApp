import { describe, expect, it } from 'vitest'
import { nextProgress, parseEvent, progressSteps, splitLines, startProgress, type ProgressEvent } from './recipeProgress'

const run = (source: 'link' | 'photos', events: ProgressEvent[], photos = 0) => events.reduce(nextProgress, startProgress(source, photos))
const states = (steps: { state: string }[]) => steps.map((s) => s.state)

describe('splitLines', () => {
  it('keeps an unfinished line for the next chunk', () => {
    expect(splitLines('{"stage":"ai"}\n{"stage":"fe')).toEqual({ lines: ['{"stage":"ai"}'], rest: '{"stage":"fe' })
    expect(splitLines('a\n\n b \n')).toEqual({ lines: ['a', 'b'], rest: '' })
    expect(splitLines('')).toEqual({ lines: [], rest: '' })
  })
})

describe('parseEvent', () => {
  it('reads every stage the reader sends', () => {
    expect(parseEvent('{"stage":"fetch","host":"valdemarsro.dk"}')).toEqual({ stage: 'fetch', host: 'valdemarsro.dk' })
    expect(parseEvent('{"stage":"found","kind":"recipe","ingredients":12}')).toEqual({ stage: 'found', kind: 'recipe', ingredients: 12 })
    expect(parseEvent('{"stage":"found","kind":"text"}')).toEqual({ stage: 'found', kind: 'text' })
    expect(parseEvent('{"stage":"ai"}')).toEqual({ stage: 'ai' })
    expect(parseEvent('{"stage":"photo","done":1,"total":2}')).toEqual({ stage: 'photo', done: 1, total: 2 })
    expect(parseEvent('{"stage":"error","error":"Siden svarer ikke."}')).toEqual({ stage: 'error', error: 'Siden svarer ikke.' })
    expect(parseEvent('{"stage":"done","recipe":{"name":"Lasagne"}}')).toMatchObject({ stage: 'done', recipe: { name: 'Lasagne' } })
  })

  it('skips anything it does not understand', () => {
    expect(parseEvent('not json')).toBeNull()
    expect(parseEvent('[1]')).toBeNull()
    expect(parseEvent('{"stage":"later-stage"}')).toBeNull()
    expect(parseEvent('{"stage":"found","kind":"recipe","ingredients":-1}')).toBeNull()
    expect(parseEvent('{"stage":"done","recipe":null}')).toBeNull()
    expect(parseEvent('{"stage":"error","error":""}')).toBeNull()
  })
})

describe('progressSteps for a link', () => {
  it('starts on fetching the page', () => {
    expect(states(progressSteps(startProgress('link')))).toEqual(['active', 'todo', 'todo'])
  })

  it('shows the site, then how many ingredients the recipe block had', () => {
    const fetching = progressSteps(run('link', [{ stage: 'fetch', host: 'valdemarsro.dk' }]))
    expect(fetching[0]).toEqual({ label: 'Henter siden', detail: 'valdemarsro.dk', state: 'active' })

    const writing = progressSteps(
      run('link', [{ stage: 'fetch', host: 'valdemarsro.dk' }, { stage: 'found', kind: 'recipe', ingredients: 12 }, { stage: 'ai' }]),
    )
    expect(states(writing)).toEqual(['done', 'done', 'active'])
    expect(writing[1].detail).toBe('12 ingredienser fundet')
    expect(writing[2].detail).toMatch(/sekunder/)
  })

  it('says when it reads the page text instead', () => {
    const steps = progressSteps(
      run('link', [
        { stage: 'fetch', host: 'x.dk' },
        { stage: 'found', kind: 'text' },
      ]),
    )
    expect(steps[1].detail).toBe('Læser sidens tekst')
    expect(progressSteps(run('link', [{ stage: 'found', kind: 'recipe', ingredients: 1 }]))[1].detail).toBe('1 ingrediens fundet')
  })
})

describe('progressSteps for photos', () => {
  it('goes from preparing to sending to reading, counting photos read', () => {
    const p = startProgress('photos', 2)
    expect(states(progressSteps(p))).toEqual(['active', 'todo', 'todo'])
    expect(progressSteps(p)[0]).toMatchObject({ label: 'Gør billederne klar', detail: '2 billeder' })
    expect(states(progressSteps({ ...p, stage: 'send' }))).toEqual(['done', 'active', 'todo'])

    const reading = run(
      'photos',
      [
        { stage: 'photos', total: 2 },
        { stage: 'photo', done: 1, total: 2 },
      ],
      2,
    )
    expect(states(progressSteps(reading))).toEqual(['done', 'done', 'active'])
    expect(progressSteps(reading)[2].detail).toBe('1 af 2 læst')
  })

  it('never counts backwards when replies arrive out of order', () => {
    const p = run(
      'photos',
      [
        { stage: 'photo', done: 2, total: 2 },
        { stage: 'photo', done: 1, total: 2 },
      ],
      2,
    )
    expect(p.photosRead).toBe(2)
  })

  it('uses singular words for one photo', () => {
    expect(progressSteps(startProgress('photos', 1)).map((s) => s.label)).toEqual([
      'Gør billedet klar',
      'Sender billedet',
      'Læser billedet',
    ])
  })
})
