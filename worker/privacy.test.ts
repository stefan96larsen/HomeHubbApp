import { describe, expect, it } from 'vitest'
import { isPrivateLine, redact } from './privacy'

describe('isPrivateLine', () => {
  it('spots payment, terminal, member, cashier and contact lines', () => {
    for (const line of [
      'DANKORT',
      'Visa Contactless',
      'MobilePay',
      'Kortnr: XXXX XXXX XXXX 1234',
      'Terminal: 4021',
      'AID: A0000001214010',
      'Autorisation 123456',
      'Medlemsnr. 1234567',
      'Coop medlem',
      'Ekspedient: Mette',
      'Betjent af Jonas',
      'Tlf. 70 12 34 56',
      'www.netto.dk',
      'Kontant',
    ])
      expect(isPrivateLine(line), line).toBe(true)
  })
  it('keeps product lines', () => {
    for (const line of [
      'OKO BANAN',
      'Rugbrød Schulstad',
      'Band-Aid plaster',
      'Kortbrød',
      'REMA 1000 Minimælk 1 l',
      '2 X 12,95',
      'PANT A',
      'RABAT',
    ])
      expect(isPrivateLine(line), line).toBe(false)
  })
})

describe('redact', () => {
  it('stays fast on long runs of mask characters', () => {
    const start = performance.now()
    expect(redact('X'.repeat(5000))).toBe('X'.repeat(5000))
    expect(redact('*'.repeat(5000) + ' 12')).toBe('')
    expect(performance.now() - start).toBeLessThan(200)
  })
  it('cuts card, member, CPR, phone and e-mail out of the text', () => {
    expect(redact('Kortnr **** **** **** 1234')).toBe('Kortnr')
    expect(redact('XXXX1234 Visa')).toBe('Visa')
    expect(redact('Medlem 12345678901')).toBe('Medlem')
    expect(redact('CPR 010190-1234')).toBe('CPR')
    expect(redact('Ring 12 34 56 78')).toBe('Ring')
    expect(redact('+45 12 34 56 78')).toBe('')
    expect(redact('kontakt anna@example.com')).toBe('kontakt')
    expect(redact('Æg 5701234567890')).toBe('Æg')
    expect(redact('skriv til anna@føtex.dk')).toBe('skriv til')
    expect(redact('XXXX XXXX XXXX 12 34')).toBe('')
    expect(redact('Netto tlf. 70.12.34.56')).toBe('Netto tlf.')
    expect(redact('Kort 4571 1234 5678 9012')).toBe('Kort')
    expect(redact('4571 XXXX XXXX 1234')).toBe('')
    expect(redact('4571 12XX XXXX 1234')).toBe('')
    expect(redact('XXXX XXXXX X10005')).toBe('')
    expect(redact('Visa **** 12 34')).toBe('Visa')
    expect(redact('Vare 4571  1234  5678  9012')).toBe('Vare')
    expect(redact('Vare XXXX  1234')).toBe('Vare')
    expect(redact('Vare * * * * 1234')).toBe('Vare')
    expect(redact('Vare 70  12  34  56')).toBe('Vare')
    expect(redact('Vare anna.xx1234@example.com')).toBe('Vare')
    expect(redact('Amex 3782 822463 10005')).toBe('Amex')
    expect(redact('Ring 7012 3456')).toBe('Ring')
    expect(redact('+45 7012 3456')).toBe('')
  })
  it('leaves amounts, sizes and brands alone', () => {
    for (const t of [
      '2 X 12,95',
      'Minimælk 1 l 0,5%',
      'REMA 1000',
      'Kyllingebryst 1.234,50',
      '0,734 kg',
      'Cola 1,5 l 6 stk',
      'REMA 1000 200 g',
      'Medlemsrabat 10,00',
    ])
      expect(redact(t), t).toBe(t)
  })
})
