import { createContext, useContext, useEffect, useRef } from 'react'

/**
 * Whether the page a component sits on is the one on screen. SwipePages keeps every visited page mounted; layers
 * that render on <body> (Toast, Sheet, FullScreen) wait while their page is hidden, so a hidden page's message or
 * sheet never shows over another page. Pages run a message's clock only while active, so it waits to be read.
 * Outside SwipePages it is always true.
 */
export const PageActive = createContext(true)

export const usePageActive = () => useContext(PageActive)

/**
 * Calls `onShown` each time the page comes back on screen (not when it first mounts): a page that stays mounted
 * reloads data that has no realtime subscription, as it did when coming back to it meant mounting it again.
 */
export function usePageShown(onShown: () => void) {
  const active = usePageActive()
  const was = useRef(active)
  const callback = useRef(onShown)
  useEffect(() => {
    callback.current = onShown
  }, [onShown])
  useEffect(() => {
    if (active && !was.current) callback.current()
    was.current = active
  }, [active])
}
