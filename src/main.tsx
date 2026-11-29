import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { App } from './app/App'
import { HomeProvider } from './core/session'
import { applyTheme, getTheme } from './core/theme'
import './ui/tokens.css'
import './ui/ui.css'
import './app/app.css'

applyTheme(getTheme())

// iOS Safari only shows :active (pressed) styles when a touch listener exists;
// without it taps feel dead. Passive, so it never delays scrolling.
document.addEventListener('touchstart', () => undefined, { passive: true })

// Service worker: caches the app so it opens without signal and updates itself.
registerSW({ immediate: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HomeProvider>
      <App />
    </HomeProvider>
  </StrictMode>,
)
