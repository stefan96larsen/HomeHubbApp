import { capitalize } from '../../core/text'

/** A piece of a recipe step; `strong` pieces are times and temperatures, shown in bold while cooking. */
export interface StepPart {
  text: string
  strong: boolean
}

const NUM = String.raw`(?:\d+\s?[½¼¾]|[½¼¾]|\d+(?:[.,]\d+)?)`
const RANGE = String.raw`${NUM}(?:\s?(?:-|–|til)\s?${NUM})?`
// Longest units first so "timer" wins over "t". No trailing dot: it is usually the sentence's full stop.
const UNIT = String.raw`(?:minutter|minut|min|sekunder|sek|timer|time|t|grader|°\s?[CF]?)`
const TIME_OR_HEAT = new RegExp(String.raw`(?<![\p{L}\d])${RANGE}\s?${UNIT}(?!\p{L})`, 'gu')

/** Splits a step so its times ("10–12 min", "1½ time") and temperatures ("180 grader", "200 °C") stand out. */
export function stepParts(step: string): StepPart[] {
  const parts: StepPart[] = []
  let last = 0
  for (const m of step.matchAll(TIME_OR_HEAT)) {
    const at = m.index ?? 0
    if (at > last) parts.push({ text: step.slice(last, at), strong: false })
    parts.push({ text: m[0], strong: true })
    last = at + m[0].length
  }
  if (last < step.length) parts.push({ text: step.slice(last), strong: false })
  return parts
}

/** The step to show after moving by `delta`, kept within the recipe. */
export function moveStep(current: number, delta: number, count: number): number {
  if (count <= 0) return 0
  return Math.min(count - 1, Math.max(0, current + delta))
}

/** Imperatives that mean "get this ready before you cook": cut, chop, grate, peel… (not "mos"/"smelt": done while cooking). */
const PREP_VERBS = new Set(
  'hak finhak grovhak skær snit riv finriv pil skræl knus pres del halver halvér kvarter rens skyl udblød udsten strimle'.split(' '),
)
/** The same in the passive, as many Danish recipes write it ("Løget hakkes fint"). */
const PREP_PASSIVE = new Set(
  'hakkes finhakkes grovhakkes skæres snittes rives pilles skrælles knuses presses deles halveres renses skylles udblødes udstenes'.split(
    ' ',
  ),
)
/** Words in an ingredient's name that say nothing about which ingredient it is. */
const NAME_NOISE = new Set(
  'frisk friske hakket hakkede revet revne finthakket tørret tørrede dåse dåser pakke bundt stk store stor små lille fed hel hele rød røde grøn grønne gul gule hvid hvide sort sorte kold koldt varm økologisk øko til med og eller evt gerne'.split(
    ' ',
  ),
)
/** After these, the sentence says how or where ("i tern", "med mælk"), not what else to prepare. */
const NOT_WHAT = new Set(['med', 'i', 'på', 'til', 'over', 'under', 'ved', 'af'])
/** A product made from the thing (tomatpuré, kyllingebouillon) is not the thing itself. */
const PRODUCT = /(puré|pure|pulver|bouillon|fond|sauce|ketchup|mel|olie|eddike|saft|sirup|pasta)$/u
/** A note that already says how to prepare it ("finthakket", "i tern"). */
const PREP_NOTE =
  /(?<!\p{L})(?:fint|groft)?(?:hakket|hakkede|skåret|skårne|revet|revne|pillet|pillede|skrællet|skrællede|presset|knust|knuste|halveret|udblødt|udstenet|i (?:tern|skiver|strimler|både|stykker|små stykker))(?!\p{L})/iu
const SEPARATORS = new Set([',', 'og', 'samt'])
/** Endings a short name takes in a step: løg -> løget, smør -> smørret, æg -> æggene. */
const ENDINGS = ['', 'en', 'et', 'ene', 'ne', 'n', 'e', 's', 'r', 'er', 'erne', 'ret', 'gene', 'ge']

const lowerDa = (s: string) => s.toLocaleLowerCase('da')
const nameWords = (name: string) => (lowerDa(name).match(/\p{L}+/gu) ?? []).filter((w) => w.length >= 2 && !NAME_NOISE.has(w))
const commonPrefix = (a: string, b: string) => {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
}
const withEnding = (stem: string, word: string) => ENDINGS.some((end) => word === stem + end)

/**
 * How surely a word in a step names an ingredient (0: not at all). Exact (with an ending) beats a shared
 * stem ("kyllingen" ~ "kyllingebryst"), which beats the last part of a compound ("kødet" ~ "oksekød").
 */
function score(nameWord: string, word: string): number {
  if (withEnding(nameWord, word)) return 100
  if (nameWord.length > 4) {
    const p = commonPrefix(nameWord, word)
    if (p >= 5 && !(PRODUCT.test(nameWord.slice(p)) && !PRODUCT.test(word))) return 50 + p - (nameWord.length - p)
  }
  for (let k = 3; nameWord.length - k >= 3; k++) if (withEnding(nameWord.slice(k), word)) return 10
  return 0
}

interface PrepIngredient {
  id: string
  name: string
  note: string | null
}

/**
 * Which ingredients must be prepared before cooking (cut, chopped, grated…), with what to do.
 * Read from the steps ("Hak løg og hvidløg fint." -> løg and hvidløg; "Kartoflerne skrælles.") and from notes
 * that already say it ("finthakket"). Each word goes to the ingredient it names best. The first instruction
 * found for an ingredient wins.
 */
export function prepHints(ingredients: PrepIngredient[], steps: string[]): Map<string, string> {
  const hints = new Map<string, string>()
  const words = ingredients.map((ing) => ({ id: ing.id, words: nameWords(ing.name) }))
  const matching = (word: string): string[] => {
    const scored = words.map((i) => ({ id: i.id, s: Math.max(0, ...i.words.map((w) => score(w, word))) }))
    const best = Math.max(0, ...scored.map((x) => x.s))
    return best > 0 ? scored.filter((x) => x.s === best).map((x) => x.id) : []
  }
  const give = (ids: Set<string>, text: string) => {
    const t = text.trim().replace(/,$/, '')
    const hint = capitalize(t)
    ids.forEach((id) => hints.has(id) || hints.set(id, hint))
  }

  for (const step of steps) {
    for (const sentence of step.split(/[.!?;:\n]+/)) {
      const tokens = [...sentence.matchAll(/\p{L}+|,/gu)].map((m) => ({
        text: lowerDa(m[0]),
        at: m.index ?? 0,
        end: (m.index ?? 0) + m[0].length,
      }))
      const nextWord = (from: number) => {
        let k = from
        while (k < tokens.length && SEPARATORS.has(tokens[k].text)) k++
        return k
      }
      const textOf = (from: number, to: number) =>
        sentence.slice(tokens[from].at, to < tokens.length ? tokens[to].at : tokens[tokens.length - 1].end)

      // "Hak løg og hvidløg fint": from the verb to where the sentence moves on ("…, og steg dem").
      let i = 0
      while (i < tokens.length) {
        const prev = tokens[i - 1]?.text
        const startsClause = i === 0 || (prev !== undefined && SEPARATORS.has(prev))
        if (!startsClause || !PREP_VERBS.has(tokens[i].text)) {
          i++
          continue
        }
        const found = new Set<string>()
        let collecting = true
        let j = i + 1
        let end = tokens.length
        while (j < tokens.length) {
          const t = tokens[j]
          if (SEPARATORS.has(t.text)) {
            const k = nextWord(j)
            const next = tokens[k]?.text
            if (next !== undefined && (matching(next).length > 0 || (found.size === 0 && PREP_VERBS.has(next)))) {
              if (t.text === ',') collecting = true
              j = k
              continue
            }
            end = j
            break
          }
          if (NOT_WHAT.has(t.text)) collecting = false
          else if (collecting) matching(t.text).forEach((id) => found.add(id))
          j++
        }
        if (found.size > 0) give(found, textOf(i, end))
        i = Math.max(j, i + 1)
      }

      // "Løget hakkes fint", "Kartoflerne skrælles og skæres i tern": what comes before the passive verb.
      let start = 0
      for (let k = 0; k <= tokens.length; k++) {
        if (k < tokens.length && tokens[k].text !== ',') continue
        const verb = tokens.slice(start, k).findIndex((t) => PREP_PASSIVE.has(t.text))
        if (verb > 0) {
          const found = new Set<string>()
          for (const t of tokens.slice(start, start + verb)) {
            if (NOT_WHAT.has(t.text)) break
            matching(t.text).forEach((id) => found.add(id))
          }
          if (found.size > 0) give(found, textOf(start, k))
        }
        start = k + 1
      }
    }
  }
  for (const ing of ingredients) if (!hints.has(ing.id) && ing.note && PREP_NOTE.test(ing.note)) hints.set(ing.id, ing.note)
  return hints
}
