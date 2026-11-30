// Dark (warm near-black) is the default. The choices are per phone and survive signing out.
// The storage keys keep their old 'hh-' names so nobody loses their choice after the Homie rename.
export type Theme = 'dark' | 'light' | 'auto'
const KEY = 'hh-theme'
const BLACK_KEY = 'hh-black'

/** "Helt sort": pure OLED black instead of the warm near-black, whenever the dark theme shows. */
export function getBlack(): boolean {
  try {
    return localStorage.getItem(BLACK_KEY) === 'on'
  } catch {
    return false
  }
}

export function setBlack(on: boolean): void {
  try {
    if (on) localStorage.setItem(BLACK_KEY, 'on')
    else localStorage.removeItem(BLACK_KEY)
  } catch {
    /* ignore */
  }
  applyTheme(getTheme())
}

export function getTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY)
    return t === 'light' || t === 'auto' ? t : 'dark'
  } catch {
    return 'dark'
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  if (getBlack()) document.documentElement.dataset.black = 'on'
  else delete document.documentElement.dataset.black
  // Status-bar colour follows the page background token (defined in src/ui/tokens.css).
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
}

export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    /* ignore */
  }
  applyTheme(theme)
}
