import { useEffect, useState } from 'react'

// Small wrapper around localStorage. iOS can refuse or clear storage, so every
// call is guarded and the app keeps working (just without the offline copy).
const PREFIX = 'homehubb:'

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    /* storage full or unavailable: ignore */
  }
}

export function clearAll(): void {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .forEach((k) => localStorage.removeItem(k))
  } catch {
    /* ignore */
  }
}

/** Whether a copy is kept on the phone under `key`. */
export function isKept(key: string): boolean {
  return load<unknown>(key, null) !== null
}

/**
 * State kept on the phone under `key`: starts from the kept copy (else `fallback`) and is saved again on every change
 * while `keep` is true (pass false until the server has answered, so an empty start never overwrites a good copy).
 * The kept copy is read once: a page whose key changes must remount (pages are keyed by household in App.tsx).
 */
export function useCachedState<T>(key: string, fallback: T, { keep = true }: { keep?: boolean } = {}) {
  const [value, setValue] = useState<T>(() => load(key, fallback))
  useEffect(() => {
    if (keep) save(key, value)
  }, [key, value, keep])
  return [value, setValue] as const
}
