/**
 * Keeps the page behind a sheet from scrolling. Counted, so a sheet that replaces another (or opens on top of one)
 * keeps the page locked until the last one closes. `overflow: hidden` on <html> and <body> stops touch scrolling on
 * iOS 16+ too, and keeps the scroll position (the page doesn't jump back to the top).
 */
let count = 0

export function lockScroll(): () => void {
  count += 1
  if (count === 1) document.documentElement.classList.add('ui-scroll-locked')
  let released = false
  return () => {
    if (released) return
    released = true
    count -= 1
    if (count === 0) document.documentElement.classList.remove('ui-scroll-locked')
  }
}
