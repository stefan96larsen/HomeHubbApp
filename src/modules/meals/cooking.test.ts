import { describe, expect, it } from 'vitest'
import { moveStep, prepHints, stepParts } from './cooking'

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

describe('prepHints', () => {
  const ing = (id: string, name: string, note: string | null = null) => ({ id, name, note })
  const hints = (names: ReturnType<typeof ing>[], steps: string[]) => Object.fromEntries(prepHints(names, steps))

  it('finds what to chop, cut and grate in the steps', () => {
    const list = [ing('a', 'Løg'), ing('b', 'Hvidløg'), ing('c', 'Smør'), ing('d', 'Hokkaido græskar'), ing('e', 'Ost')]
    expect(hints(list, ['Hak løg og hvidløg fint.', 'Skær græskarret i tern, og steg det i smør.', 'Riv osten.'])).toEqual({
      a: 'Hak løg og hvidløg fint',
      b: 'Hak løg og hvidløg fint',
      d: 'Skær græskarret i tern',
      e: 'Riv osten',
    })
  })

  it('stops where the sentence moves on', () => {
    const list = [ing('a', 'Løg'), ing('b', 'Hakkede tomater'), ing('c', 'Kartofler')]
    expect(hints(list, ['Hak løget og tilsæt tomaterne.', 'Skræl og skær kartoflerne i både.'])).toEqual({
      a: 'Hak løget',
      c: 'Skræl og skær kartoflerne i både',
    })
  })

  it('ignores cooking verbs, verbs mid-sentence and near-miss words', () => {
    const list = [ing('a', 'Løg'), ing('b', 'Ris'), ing('c', 'Kyllingebryst')]
    expect(hints(list, ['Steg løget gyldent.', 'Tilsæt hakket løg.', 'Rist risten.', 'Skær kyllingen i strimler.'])).toEqual({
      c: 'Skær kyllingen i strimler',
    })
  })

  it('gives a word to the ingredient it names best, not to products made from it', () => {
    const list = [
      ing('a', 'Tomater'),
      ing('b', 'Tomatpuré'),
      ing('c', 'Hvidløg'),
      ing('d', 'Hvidløgspulver'),
      ing('e', 'Kartofler'),
      ing('f', 'Kartoffelmel'),
    ]
    expect(hints(list, ['Hak tomaterne og hvidløg.', 'Skræl kartoflerne.'])).toEqual({
      a: 'Hak tomaterne og hvidløg',
      c: 'Hak tomaterne og hvidløg',
      e: 'Skræl kartoflerne',
    })
    expect(hints([ing('a', 'Kyllingebouillon'), ing('b', 'Kyllingebryst')], ['Skær kyllingen i strimler.'])).toEqual({
      b: 'Skær kyllingen i strimler',
    })
    expect(hints([ing('a', 'Hakket oksekød'), ing('b', 'Æg'), ing('c', 'Smør')], ['Skær kødet i tern.', 'Pil æggene.'])).toEqual({
      a: 'Skær kødet i tern',
      b: 'Pil æggene',
    })
  })

  it('stops collecting at "med", "i" and friends', () => {
    const list = [ing('a', 'Kartofler'), ing('b', 'Mælk'), ing('c', 'Persille')]
    expect(hints(list, ['Del kartoflerne med en kniv og mælk.', 'Skyl persillen i koldt vand.'])).toEqual({
      a: 'Del kartoflerne med en kniv og mælk',
      c: 'Skyl persillen i koldt vand',
    })
  })

  it('reads the passive ("løget hakkes")', () => {
    const list = [ing('a', 'Løg'), ing('b', 'Kartofler'), ing('c', 'Olie')]
    expect(hints(list, ['Løget hakkes fint, og olien varmes.', 'Kartoflerne skrælles og skæres i tern.'])).toEqual({
      a: 'Løget hakkes fint',
      b: 'Kartoflerne skrælles og skæres i tern',
    })
  })

  it('uses a note that already says how', () => {
    expect(hints([ing('a', 'Persille', 'finthakket'), ing('b', 'Fløde', '38 %')], [])).toEqual({ a: 'finthakket' })
  })
})
