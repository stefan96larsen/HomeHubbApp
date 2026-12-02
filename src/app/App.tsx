import { useCallback, useState } from 'react'
import { useHome } from '../core/home'
import { requestRefresh } from '../core/refresh'
import { Avatar, Button, Icon, PageNav, PullToRefresh, SwipePages, Toaster } from '../ui'
import { LoginPage } from './LoginPage'
import { MODULES } from './modules'
import { SettingsPage } from './SettingsPage'

export function App() {
  const { ready, session, household, me, setupError, signOut } = useHome()
  const [moduleId, setModuleId] = useState(MODULES[0].id)
  /** Which way the last page change went (1 = next), so the new page and title slide in from that side. */
  const [dir, setDir] = useState<1 | -1 | null>(null)
  const goTo = useCallback((index: number, to: 1 | -1) => {
    setDir(to)
    setModuleId(MODULES[index].id) // SwipePages puts each page back where it was scrolled to
  }, [])
  const [settingsOpen, setSettingsOpen] = useState(false)

  if (!ready)
    return (
      <div className="app-splash">
        <Toaster mode="loading" caption="Rister…" />
      </div>
    )
  if (!session) return <LoginPage />

  if (setupError && !household) {
    return (
      <main className="app-login">
        <h1>Næsten klar</h1>
        <p>{setupError}</p>
        <p className="muted small">Bed den, der har sat Homie op, om at tjekke medlemstabellen i Supabase.</p>
        <Button wide onClick={() => void signOut()}>
          Log ud
        </Button>
      </main>
    )
  }

  if (!household) {
    return (
      <div className="app-splash">
        <Toaster mode="loading" caption="Rister…" />
      </div>
    )
  }

  const activeIndex = Math.max(
    0,
    MODULES.findIndex((m) => m.id === moduleId),
  )

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <span aria-hidden="true" />
        {settingsOpen ? (
          <h1 className="app-topbar__title">Indstillinger</h1>
        ) : (
          <PageNav titles={MODULES.map((m) => m.title)} index={activeIndex} onChange={goTo} dir={dir} />
        )}
        {settingsOpen ? (
          <span aria-hidden="true" />
        ) : (
          <button
            type="button"
            className="app-me"
            onClick={() => {
              setDir(null) // coming back from Settings: no slide
              setSettingsOpen(true)
            }}
            aria-label="Indstillinger"
          >
            {me ? <Avatar member={me} size="lg" /> : <Icon name="more" />}
          </button>
        )}
      </header>

      {settingsOpen ? (
        <SettingsPage key={me?.user_id ?? 'me'} householdId={household.id} onBack={() => setSettingsOpen(false)} />
      ) : (
        <PullToRefresh onRefresh={requestRefresh}>
          {/* Every page stays mounted, so swiping shows the neighbour at once (no reload while switching). */}
          <SwipePages
            pages={MODULES.map((m) => ({ key: `${m.id}:${household.id}`, node: <m.Page householdId={household.id} /> }))}
            index={activeIndex}
            onChange={goTo}
            dir={dir}
          />
        </PullToRefresh>
      )}
    </div>
  )
}
