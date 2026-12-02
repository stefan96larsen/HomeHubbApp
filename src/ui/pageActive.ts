import { createContext, useContext } from 'react'

/**
 * Whether the page a component sits on is the one on screen. SwipePages keeps every visited page mounted; layers
 * that render on <body> (Toast, Sheet, FullScreen) wait while their page is hidden, so a hidden page's message or
 * sheet never shows over another page. Outside SwipePages it is always true.
 */
export const PageActive = createContext(true)

export const usePageActive = () => useContext(PageActive)
