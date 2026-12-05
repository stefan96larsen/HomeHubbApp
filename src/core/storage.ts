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

/** Keeps `value` under `key`; false if the phone refused (storage full or unavailable). */
export function save(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function forget(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    /* ignore */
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
 * `read` fixes up a kept copy (e.g. fields an older app version didn't keep); `write` trims what is kept and must
 * be stable (a module-level function), or it saves again on every render. `formerKey`: where an older app version kept
 * this copy; read when `key` holds nothing, and removed once the copy is saved under `key`. The kept copy is read once: a page whose key changes must remount (pages are
 * keyed by household in App.tsx).
 */
export function useCachedState<T>(
  key: string,
  fallback: T,
  {
    keep = true,
    read,
    write,
    formerKey,
  }: { keep?: boolean; read?: (kept: T) => T; write?: (value: T) => unknown; formerKey?: string } = {},
) {
  const [value, setValue] = useState<T>(() => {
    const kept = load<T | null>(key, null) ?? (formerKey ? load<T | null>(formerKey, null) : null)
    if (kept === null) return fallback
    return read ? read(kept) : kept
  })
  useEffect(() => {
    if (!keep) return
    if (save(key, write ? write(value) : value) && formerKey) forget(formerKey)
  }, [key, value, keep, write, formerKey])
  return [value, setValue] as const
}
