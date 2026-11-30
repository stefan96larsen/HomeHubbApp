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
