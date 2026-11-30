import { useCallback, useRef, useState } from 'react'
import { SUPABASE_PUBLISHABLE_KEY } from '../../core/config'
import { shrinkImage } from '../../core/image'
import { supabase } from '../../core/supabase'
import type { ImportedRecipe } from './types'

/** Photos per recipe (e.g. an ingredients page and a method page). */
export const MAX_RECIPE_PHOTOS = 3

/**
 * Reading a recipe from a link or photos (via the Worker's /api/recipe).
 * Nothing is saved here: the result fills the dish editor, where it is checked first.
 * Photos are shrunk on the phone and never stored.
 */
export function useRecipeImport() {
  const [reading, setReading] = useState(false)
  // One import at a time: busy from the first tap (photo resizing, login check) until the reply.
  const busy = useRef(false)

  const run = useCallback(
    async (
      prepare: () => Promise<{ url: string } | { images: string[] } | { error: string }>,
    ): Promise<ImportedRecipe | { error: string }> => {
      if (busy.current) return { error: 'Læser allerede en opskrift.' }
      if (!navigator.onLine) return { error: 'Det kræver internet at hente en opskrift.' }
      busy.current = true
      setReading(true)
      try {
        const body = await prepare()
        if ('error' in body) return body
        const { data } = await supabase.auth.getSession()
        const token = data.session?.access_token
        if (!token) return { error: 'Log ind igen.' }
        const res = await fetch('/api/recipe', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, apikey: SUPABASE_PUBLISHABLE_KEY },
          body: JSON.stringify(body),
        })
        const out = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) return { error: out.error ?? 'Kunne ikke hente opskriften. Prøv igen.' }
        return out as ImportedRecipe
      } catch {
        return { error: 'Ingen forbindelse til opskriftslæseren. Prøv igen.' }
      } finally {
        busy.current = false
        setReading(false)
      }
    },
    [],
  )

  const fromLink = useCallback((url: string) => run(() => Promise.resolve({ url: url.trim() })), [run])

  const fromPhotos = useCallback(
    (files: File[]) =>
      run(async () => {
        if (files.length === 0) return { error: 'Vælg et billede.' }
        try {
          return { images: await Promise.all(files.slice(0, MAX_RECIPE_PHOTOS).map((f) => shrinkImage(f))) }
        } catch {
          return { error: 'Kunne ikke åbne billedet.' }
        }
      }),
    [run],
  )

  return { reading, fromLink, fromPhotos }
}
