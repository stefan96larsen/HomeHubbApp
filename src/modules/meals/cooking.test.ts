import { describe, expect, it } from 'vitest'
import { moveStep, stepParts } from './cooking'

const strong = (s: string) =>
  stepParts(s)
    .filter((p) => p.strong)
    .map((p) => p.text)

describe('stepParts', () => {
  it('marks times and temperatures', () => {
    expect(strong('Bag ved 200 °C i 25-30 min.')).toEqual(['200 °C', '25-30 min'])
    expect(strong('Tænd ovnen på 180 grader varmluft.')).toEqual(['180 grader'])
    expect(strong('Simr i 1½ time under låg.')).toEqual(['1½ time'])
    expect(strong('Lad hvile 10 minutter, og kog pastaen 8–10 min')).toEqual(['10 minutter', '8–10 min'])
    expect(strong('Kog 2 timer')).toEqual(['2 timer'])
    expect(strong('Steg 30 sek. på hver side')).toEqual(['30 sek'])
    expect(strong('Ovn 220°C')).toEqual(['220°C'])
  })

  it('leaves amounts and words alone', () => {
    expect(strong('Skær 4 tomater og 2 tsk salt i')).toEqual([])
    expect(strong('Tilsæt 500 g hakket oksekød')).toEqual([])
    expect(strong('Brug 3 minimælk')).toEqual([])
    expect(strong('Rør rundt')).toEqual([])
  })

  it('keeps the whole text in order', () => {
    const s = 'Bag i 20 min ved 180 grader, og server.'
    expect(
      stepParts(s)
        .map((p) => p.text)
        .join(''),
    ).toBe(s)
    expect(stepParts('')).toEqual([])
  })
})

describe('moveStep', () => {
  it('stays within the recipe', () => {
    expect(moveStep(0, -1, 5)).toBe(0)
    expect(moveStep(0, 1, 5)).toBe(1)
    expect(moveStep(4, 1, 5)).toBe(4)
    expect(moveStep(2, 0, 0)).toBe(0)
  })
})
