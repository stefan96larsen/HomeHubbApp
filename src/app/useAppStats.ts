import { useCallback, useState } from 'react'
import { supabase } from '../core/supabase'
import { parseStats, type AppStats } from './stats'

/** Settings → Drift og brug (app owners): one read of public.app_stats() (0032). Read when the sheet opens. */
export function useAppStats() {
  const [stats, setStats] = useState<AppStats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!navigator.onLine) {
      setError('Det kræver internet.')
      return
    }
    setBusy(true)
    try {
      const res = await supabase.rpc('app_stats')
      const data: unknown = res.data
      const rpcError = res.error
      if (rpcError) {
        console.warn('Could not read app stats', rpcError)
        setError(rpcError.code === '42501' ? 'Kun appens ejer kan se det her.' : 'Tallene kunne ikke hentes. Prøv igen.')
        return
      }
      const parsed = parseStats(data)
      setError(parsed ? null : 'Tallene kunne ikke læses. Prøv igen.')
      if (parsed) setStats(parsed)
    } finally {
      setBusy(false)
    }
  }, [])

  return { stats, error, busy, load }
}
