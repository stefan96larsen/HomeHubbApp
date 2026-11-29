import { describe, expect, it } from 'vitest'
import { parseUtterance } from './utterance'

const short = (text: string) => parseUtterance(text).map((i) => [i.quantity, i.name, i.note])

describe('parseUtterance', () => {
  it('understands the example sentence', () => {
    expect(short('jeg skal bruge 5 bananer, et rugbrød af schulstad, 1 pose chiafrø')).toEqual([
      ['5', 'Bananer', null],
      [null, 'Rugbrød', 'Schulstad'],
      ['1 pose', 'Chiafrø', null],
    ])
  })

  it('splits on "og", "så", "plus" and dictation full stops', () => {
    expect(short('Mælk og æg. Så smør plus kaffe.').map((r) => r[1])).toEqual(['Mælk', 'Æg', 'Smør', 'Kaffe'])
  })

  it('does not split decimal commas', () => {
    expect(short('1,5 l mælk, 2 agurker')).toEqual([
      ['1,5 l', 'Mælk', null],
      ['2', 'Agurker', null],
    ])
  })

  it('reads Danish number words and units', () => {
    expect(short('to poser kaffe, tre bananer, halvanden liter juice, et par avocadoer')).toEqual([
      ['2 poser', 'Kaffe', null],
      ['3', 'Bananer', null],
      ['1,5 l', 'Juice', null],
      ['2', 'Avocadoer', null],
    ])
  })

  it('treats "en/et" without a unit as an article, with a unit as an amount', () => {
    expect(short('en agurk, en pose gulerødder, et halvt kilo hakket oksekød')).toEqual([
      [null, 'Agurk', null],
      ['1 pose', 'Gulerødder', null],
      ['0,5 kg', 'Hakket oksekød', null],
    ])
  })

  it('strips filler words', () => {
    expect(short('vi mangler også lige noget ost, husk at købe kaffe, tilføj æg').map((r) => r[1])).toEqual(['Ost', 'Kaffe', 'Æg'])
  })

  it('keeps the typed shorthand working', () => {
    expect(short('2 mælk')).toEqual([['2', 'Mælk', null]])
    expect(short('mælk x2')).toEqual([['2', 'Mælk', null]])
    expect(short('500 g hakket oksekød')).toEqual([['500 g', 'Hakket oksekød', null]])
    expect(short('Bananer')).toEqual([[null, 'Bananer', null]])
    expect(short('250 ml fløde')).toEqual([['250 ml', 'Fløde', null]])
    expect(short('2 x skyr')).toEqual([['2', 'Skyr', null]])
    expect(short('2 dl piskefløde, 3 pk gær')).toEqual([
      ['2 dl', 'Piskefløde', null],
      ['3 pk', 'Gær', null],
    ])
  })

  it('keeps the last mention of a duplicate', () => {
    expect(short('2 mælk, æg, 3 mælk')).toEqual([
      [null, 'Æg', null],
      ['3', 'Mælk', null],
    ])
  })

  it('ignores empty input and pure filler', () => {
    expect(parseUtterance('')).toEqual([])
    expect(parseUtterance('jeg skal bruge, og ,')).toEqual([])
  })

  it('keeps the original capitals of a name', () => {
    expect(short("Ben & Jerry's is")).toEqual([[null, "Ben & Jerry's is", null]])
  })

  it('caps very long dictations', () => {
    const many = Array.from({ length: 30 }, (_, i) => `vare${i}`).join(', ')
    expect(parseUtterance(many)).toHaveLength(20)
  })
})
