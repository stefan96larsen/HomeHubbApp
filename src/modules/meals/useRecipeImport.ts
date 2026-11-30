import { useCallback, useEffect, useRef, useState } from 'react'
import { SUPABASE_PUBLISHABLE_KEY } from '../../core/config'
import { shrinkImage } from '../../core/image'
import { supabase } from '../../core/supabase'
import {
  nextProgress,
  parseEvent,
  PROGRESS_TYPE,
  splitLines,
  startProgress,
  type ImportProgress,
  type ProgressEvent,
} from './recipeProgress'
import type { ImportedRecipe } from './types'

/** Photos per recipe (e.g. an ingredients page and a method page). */
export const MAX_RECIPE_PHOTOS = 3

/**
 * Reading a recipe from a link or photos (via the Worker's /api/recipe).
 * Nothing is saved here: the result fills the dish editor, where it is checked first.
 * Photos are shrunk on the phone and never stored. While the reader works it reports each step
 * (page fetched, recipe found, AI writing…), so the editor can show how far it has come.
 */
export function useRecipeImport() {
  /** How far the current import has come; null when nothing is being read. */
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  // One import at a time: busy from the first tap (photo resizing, login check) until the reply.
  const busy = useRef(false)
  // Closing the editor stops the read: no point paying for an AI answer nobody will see.
  const abortRef = useRef<AbortController | null>(null)
  useEffect(() => () => abortRef.current?.abort(), [])

  const run = useCallback(
    async (
      start: ImportProgress,
      prepare: () => Promise<{ url: string } | { images: string[] } | { error: string }>,
    ): Promise<ImportedRecipe | { error: string }> => {
      if (busy.current) return { error: 'Læser allerede en opskrift.' }
      if (!navigator.onLine) return { error: 'Det kræver internet at hente en opskrift.' }
      busy.current = true
      const ctrl = new AbortController()
      abortRef.current = ctrl
      setProgress(start)
      try {
        const body = await prepare()
        if ('error' in body) return body
        const { data } = await supabase.auth.getSession()
        const token = data.session?.access_token
        if (!token) return { error: 'Log ind igen.' }
        setProgress((p) => p && { ...p, stage: 'send' })
        const res = await fetch('/api/recipe', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            // Ask for progress lines; a reader without them (mid-deploy) still answers with plain JSON.
            accept: `${PROGRESS_TYPE}, application/json;q=0.9`,
            authorization: `Bearer ${token}`,
            apikey: SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        })
        if (res.ok && res.body && (res.headers.get('content-type') ?? '').includes(PROGRESS_TYPE)) {
          return await readProgress(res.body, (e) => setProgress((p) => p && nextProgress(p, e)))
        }
        const out = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) return { error: out.error ?? 'Kunne ikke hente opskriften. Prøv igen.' }
        return out as ImportedRecipe
      } catch {
        return { error: 'Ingen forbindelse til opskriftslæseren. Prøv igen.' }
      } finally {
        busy.current = false
        setProgress(null)
      }
    },
    [],
  )

  const fromLink = useCallback((url: string) => run(startProgress('link'), () => Promise.resolve({ url: url.trim() })), [run])

  const fromPhotos = useCallback(
    (files: File[]) =>
      run(startProgress('photos', Math.min(files.length, MAX_RECIPE_PHOTOS)), async () => {
        if (files.length === 0) return { error: 'Vælg et billede.' }
        try {
          return { images: await Promise.all(files.slice(0, MAX_RECIPE_PHOTOS).map((f) => shrinkImage(f))) }
        } catch {
          return { error: 'Kunne ikke åbne billedet.' }
        }
      }),
    [run],
  )

  return { reading: progress !== null, progress, fromLink, fromPhotos }
}

/** Read the progress stream to its end: each step goes to `onStep`; the last line is the recipe or an error. */
async function readProgress(
  stream: ReadableStream<Uint8Array>,
  onStep: (e: ProgressEvent) => void,
): Promise<ImportedRecipe | { error: string }> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    const { lines, rest } = splitLines(done ? `${buffer}\n` : buffer)
    buffer = rest
    for (const line of lines) {
      const event = parseEvent(line)
      if (!event) continue
      if (event.stage === 'done') {
        void reader.cancel().catch(() => {})
        return event.recipe
      }
      if (event.stage === 'error') {
        void reader.cancel().catch(() => {})
        return { error: event.error }
      }
      onStep(event)
    }
    if (done) return { error: 'Forbindelsen blev afbrudt. Prøv igen.' }
  }
}
