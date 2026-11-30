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

// Order matters: whole card numbers first, so a shorter pattern can't leave card digits behind.
// No nested repetition (a long run of X must not make the regex engine backtrack).
const IDENTIFIERS: RegExp[] = [
  /\b\d{4}(?:[\s-]\d{4}){2,4}\b/g, // card number in groups of four
  /\b\d{4}[\s-]\d{6}[\s-]\d{5}\b/g, // American Express: 3782 822463 10005
  /\b\d{6}-\d{4}\b/g, // CPR number
  /(?:\+45[\s.-]?)?\b\d{2}[\s.-]\d{2}[\s.-]\d{2}[\s.-]\d{2}\b/g, // phone: 12 34 56 78, 70.12.34.56
  /(?:\+45[\s.-]?)?\b\d{4}[\s.-]\d{4}\b/g, // phone: 7012 3456
  /\d{6,}/g, // 6+ digits in a row: card, member and transaction numbers, barcodes
]

/**
 * A masked card number in any layout ("4571 12XX XXXX 1234", "XXXX XXXXX X10005",
 * "**** 12 34"): a run of digits and mask characters (single spaces/hyphens
 * allowed between them) with at least two mask characters. The whole run goes.
 * Each step consumes one character, so this stays linear on long inputs.
 */
const MASKED_RUN = /(?<!\p{L})[\dx*•#](?:[\dx*•#]|[\s-](?=[\dx*•#])){5,}(?!\p{L})/giu // never part of a word ("12 x XL")
// Two mask characters side by side ("XX", "**"): a lone "x" is a multiplication sign ("2 x 50 g").
// Checked with spaces/hyphens removed, so "* * * * 1234" counts too; "2 x 50 x 100" has digits between its x's.
const maskedCard = (run: string) => /[x*•#]{2}/i.test(run.replace(/[\s-]/g, '')) && /\d/.test(run)
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu

/** True when a printed line is about payment or a person, not about a product. */
export function isPrivateLine(text: string): boolean {
  return PRIVATE_LINE.test(text) || TERMINAL_CODE.test(text)
}

/** Cut personal identifiers out of a piece of text (and tidy the spaces left behind). */
export function redact(text: string): string {
  // One space between words first, so "4571  1234" can't slip past the patterns;
  // whole e-mail addresses before card masks, so no fragment of an address is left.
  let out = text
    .replace(/\s+/g, ' ')
    .replace(EMAIL, ' ') // e-mail (also æøå: anna@føtex.dk)
    .replace(MASKED_RUN, (run) => (maskedCard(run) ? ' ' : run))
  for (const re of IDENTIFIERS) out = out.replace(re, ' ')
  return out.replace(/\s{2,}/g, ' ').trim()
}
