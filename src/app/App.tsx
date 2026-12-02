import { useCallback, useMemo, useState } from 'react'
import { useHome } from '../core/home'
import { requestRefresh } from '../core/refresh'
import { Avatar, Button, Icon, PageNav, PullToRefresh, SwipePages, Toaster, type SwipePage } from '../ui'
import { CodePage } from './CodePage'
import { LoginPage } from './LoginPage'
import { MODULES } from './modules'
import { SettingsPage } from './SettingsPage'
import { SetupPage } from './SetupPage'
import { useLockOwnSecondFactor } from './useMfa'

export function App() {
  const { ready, session, household, me, setupError, signOut, needsCode, needsSetup } = useHome()
  const [moduleId, setModuleId] = useState(MODULES[0].id)
  /** Which way the last page change went (1 = next), so the new page and title slide in from that side. */
  const [dir, setDir] = useState<1 | -1 | null>(null)
  const goTo = useCallback((index: number, to: 1 | -1) => {
    setDir(to)
    setModuleId(MODULES[index].id) // SwipePages puts each page back where it was scrolled to
  }, [])
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** Set-up needs the internet: offline, "Fortsæt for nu" opens the app for that account until the app restarts. */
  const [setupLaterFor, setSetupLaterFor] = useState<string | null>(null)
  useLockOwnSecondFactor(session)
  const householdId = household?.id
  // Built once per family, so switching pages doesn't re-render every page.
  const pages = useMemo<SwipePage[]>(
    () => (householdId ? MODULES.map((m) => ({ key: `${m.id}:${householdId}`, node: <m.Page householdId={householdId} /> })) : []),
    [householdId],
  )

  if (!ready)
    return (
      <div className="app-splash">
        <Toaster mode="loading" caption="Rister…" />
      </div>
    )
  if (!session) return <LoginPage />
  if (needsCode) return <CodePage />
  if (needsSetup && setupLaterFor !== session.user.id) return <SetupPage onLater={() => setSetupLaterFor(session.user.id)} />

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
          {/* A page stays mounted once shown, so swiping shows the neighbour at once (no reload while switching). */}
          <SwipePages pages={pages} index={activeIndex} onChange={goTo} dir={dir} />
        </PullToRefresh>
      )}
    </div>
  )
}
