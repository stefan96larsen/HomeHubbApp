import type { ProgressStep } from '../../ui'
import type { ImportedRecipe } from './types'

/**
 * What the recipe reader (/api/recipe with `accept: application/x-ndjson`) reports while it works,
 * one JSON object per line (see worker/recipe.ts `RecipeProgress`), ending with `done` or `error`.
 */
export type ProgressEvent =
  | { stage: 'fetch'; host: string }
  | { stage: 'found'; kind: 'recipe'; ingredients: number }
  | { stage: 'found'; kind: 'text' }
  | { stage: 'ai' }
  | { stage: 'photos'; total: number }
  | { stage: 'photo'; done: number; total: number }
  | { stage: 'done'; recipe: ImportedRecipe }
  | { stage: 'error'; error: string }

export const PROGRESS_TYPE = 'application/x-ndjson'

/** How far an import has come, as shown in the dish editor. */
export interface ImportProgress {
  source: 'link' | 'photos'
  /** prepare: on the phone (shrinking photos); send: on its way to the reader; then the reader's own stages. */
  stage: 'prepare' | 'send' | 'fetch' | 'found' | 'ai' | 'photos'
  host: string | null
  /** Ingredients in the page's recipe block; null = no block, the page text is read instead. */
  found: number | null
  photos: number
  photosRead: number
}

export function startProgress(source: ImportProgress['source'], photos = 0): ImportProgress {
  return { source, stage: 'prepare', host: null, found: null, photos, photosRead: 0 }
}

/** Split streamed text into whole lines; `rest` is an unfinished line to keep for the next chunk. */
export function splitLines(buffer: string): { lines: string[]; rest: string } {
  const parts = buffer.split('\n')
  const rest = parts.pop() ?? ''
  return { lines: parts.map((l) => l.trim()).filter(Boolean), rest }
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const count = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1000 ? v : null)

/** One line of the stream, or null for anything unexpected (skipped, so a newer reader can add stages). */
export function parseEvent(line: string): ProgressEvent | null {
  let v: unknown
  try {
    v = JSON.parse(line)
  } catch {
    return null
  }
  if (!isObject(v)) return null
  switch (v.stage) {
    case 'fetch':
      return typeof v.host === 'string' ? { stage: 'fetch', host: v.host.slice(0, 80) } : null
    case 'found': {
      if (v.kind === 'text') return { stage: 'found', kind: 'text' }
      const n = count(v.ingredients)
      return v.kind === 'recipe' && n !== null ? { stage: 'found', kind: 'recipe', ingredients: n } : null
    }
    case 'ai':
      return { stage: 'ai' }
    case 'photos': {
      const total = count(v.total)
      return total !== null ? { stage: 'photos', total } : null
    }
    case 'photo': {
      const done = count(v.done)
      const total = count(v.total)
      return done !== null && total !== null ? { stage: 'photo', done, total } : null
    }
    case 'done':
      return isObject(v.recipe) ? { stage: 'done', recipe: v.recipe as unknown as ImportedRecipe } : null
    case 'error':
      return typeof v.error === 'string' && v.error ? { stage: 'error', error: v.error.slice(0, 300) } : null
    default:
      return null
  }
}

/** The progress after one event from the reader (done/error end the import and are handled by the caller). */
export function nextProgress(p: ImportProgress, e: ProgressEvent): ImportProgress {
  switch (e.stage) {
    case 'fetch':
      return { ...p, stage: 'fetch', host: e.host }
    case 'found':
      return { ...p, stage: 'found', found: e.kind === 'recipe' ? e.ingredients : null }
    case 'ai':
      return { ...p, stage: 'ai' }
    case 'photos':
      return { ...p, stage: 'photos', photos: e.total }
    case 'photo':
      return { ...p, stage: 'photos', photos: e.total, photosRead: Math.max(p.photosRead, e.done) }
    default:
      return p
  }
}

const AI_HINT = 'Tager typisk 5–15 sekunder'

const withStates = (steps: Omit<ProgressStep, 'state'>[], active: number): ProgressStep[] =>
  steps.map((s, i) => ({ ...s, state: i < active ? 'done' : i === active ? 'active' : 'todo' }))

/** The checklist shown while reading: what is done, what is happening now, what comes next. */
export function progressSteps(p: ImportProgress): ProgressStep[] {
  if (p.source === 'link') {
    const active = p.stage === 'found' || p.stage === 'ai' ? 2 : 0
    return withStates(
      [
        { label: 'Henter siden', detail: p.host ?? undefined },
        {
          label: 'Finder opskriften',
          detail:
            active < 2
              ? undefined
              : p.found === null
                ? 'Læser sidens tekst'
                : p.found === 1
                  ? '1 ingrediens fundet'
                  : `${p.found} ingredienser fundet`,
        },
        { label: 'Skriver ingredienslisten', detail: active === 2 ? AI_HINT : undefined },
      ],
      active,
    )
  }
  const active = p.stage === 'prepare' ? 0 : p.stage === 'photos' ? 2 : 1
  const many = p.photos > 1
  return withStates(
    [
      { label: many ? 'Gør billederne klar' : 'Gør billedet klar', detail: many ? `${p.photos} billeder` : undefined },
      { label: many ? 'Sender billederne' : 'Sender billedet' },
      {
        label: many ? 'Læser billederne' : 'Læser billedet',
        detail: active < 2 ? undefined : many ? `${p.photosRead} af ${p.photos} læst` : AI_HINT,
      },
    ],
    active,
  )
}
