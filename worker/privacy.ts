/**
 * Keeping personal data off the receipt. Runs in the Worker on what the AI read,
 * before anything is sent back to the phone (and so before anything is saved).
 * Pure and unit-tested (privacy.test.ts).
 *
 * Two layers:
 *  1. Lines that are about the purchase rather than a product (payment, card,
 *     terminal, member/customer number, cashier, contact details) are dropped.
 *  2. Anything that looks like a personal identifier is cut out of the text that
 *     is kept: card numbers (also masked ones), long digit runs (member numbers,
 *     barcodes, transaction ids), CPR numbers, phone numbers and e-mail addresses.
 */

/** Words that mark a line as payment/identity information, not a product. */
const PRIVATE_LINE = new RegExp(
  [
    // payment and card terminal
    'dankort',
    'visa',
    'mastercard',
    'maestro',
    'american express',
    'amex',
    'mobile ?pay',
    'apple ?pay',
    'google ?pay',
    'kontaktløs',
    'kortnr',
    'kort ?nr',
    'kortnummer',
    'kort',
    'betalingskort',
    'terminal',
    'term ?id',
    'auth',
    'autorisation',
    'godkendt',
    'transaktion',
    'trans ?nr',
    'ref ?nr',
    'reference',
    'kontant',
    'byttepenge',
    // people and accounts
    'medlem',
    'medlemsnr',
    'medlemsnummer',
    'kunde ?nr',
    'kundenummer',
    'kundekort',
    'loyalitet',
    'ekspedient',
    'ekspederet af',
    'betjent af',
    'kasserer',
    'operatør',
    'sælger',
    'navn',
    // contact details
    'tlf',
    'telefon',
    'mobil',
    'e-?mail',
    'mail',
    'www',
    'http',
  ]
    .map((w) => `\\b${w}\\b`)
    .join('|'),
  'i',
)

/** Card-terminal codes, only with a colon ("AID: A0000…"): "Band-Aid" plasters are a product. */
const TERMINAL_CODE = /\b(?:aid|atc|tvr|tsi|psn|arc|stan)\s*[:#]/i

const IDENTIFIERS: RegExp[] = [
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, // e-mail (also æøå: anna@føtex.dk)
  /(?:[x*•#]{2,}[\s-]?)+\d(?:[\s-]?\d){1,3}/gi, // masked card: **** **** **** 1234, XXXX 12 34
  /\b\d{6}-\d{4}\b/g, // CPR number
  /(?:\+45[\s.-]?)?\b\d{2}[\s.-]\d{2}[\s.-]\d{2}[\s.-]\d{2}\b/g, // phone: 12 34 56 78, 70.12.34.56
  /\b\d{4}(?:[\s-]\d{4}){2,4}\b/g, // card number in groups of four
  /\d{6,}/g, // 6+ digits in a row: card, member and transaction numbers, barcodes
]

/** True when a printed line is about payment or a person, not about a product. */
export function isPrivateLine(text: string): boolean {
  return PRIVATE_LINE.test(text) || TERMINAL_CODE.test(text)
}

/** Cut personal identifiers out of a piece of text (and tidy the spaces left behind). */
export function redact(text: string): string {
  let out = text
  for (const re of IDENTIFIERS) out = out.replace(re, ' ')
  return out.replace(/\s{2,}/g, ' ').trim()
}
