import { useEffect, useState } from 'react'

/** Whether this browser can keep the screen on (Screen Wake Lock API; iOS 18.4+ in Home Screen apps). */
export const wakeLockSupported = (): boolean => typeof navigator !== 'undefined' && 'wakeLock' in navigator

export type WakeLockStatus = 'off' | 'pending' | 'on' | 'failed'

/**
 * Keeps the screen from dimming and locking while `enabled` is true.
 * The system drops the lock when the app is hidden (switching apps, locking the phone),
 * so it is asked for again whenever the app becomes visible. Released when disabled or unmounted.
 */
export function useWakeLock(enabled: boolean): WakeLockStatus {
  const [status, setStatus] = useState<WakeLockStatus>('off')

  useEffect(() => {
    if (!enabled || !wakeLockSupported()) return
    let lock: WakeLockSentinel | null = null
    let cancelled = false
    let asking = false
    let again = false // shown again while a request was in flight: ask once more when it settles

    const request = async () => {
      if (asking) {
        again = true
        return
      }
      if (cancelled || document.visibilityState !== 'visible' || (lock && !lock.released)) return
      asking = true
      setStatus('pending')
      try {
        const next = await navigator.wakeLock.request('screen')
        if (cancelled) {
          void next.release().catch(() => undefined)
          return
        }
        lock = next
        setStatus('on')
        next.addEventListener('release', () => {
          if (cancelled || lock !== next) return
          // Hidden: asked for again when the app is shown. Visible: the system took it back (e.g. low power).
          setStatus(document.visibilityState === 'visible' ? 'failed' : 'pending')
        })
      } catch {
        if (!cancelled) setStatus('failed')
      } finally {
        asking = false
        if (again) {
          again = false
          void request()
        }
      }
    }

    const onVisibility = () => void request()
    void request()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      if (lock && !lock.released) void lock.release().catch(() => undefined)
      setStatus('off')
    }
  }, [enabled])

  return enabled ? status : 'off'
}
