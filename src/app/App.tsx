import { useCallback, useEffect, useMemo, useState } from 'react'
import { useHome } from '../core/home'
import { requestRefresh } from '../core/refresh'
import { load, save } from '../core/storage'
import { Avatar, Button, Icon, IconButton, PageNav, PullToRefresh, SwipePages, Toaster, type SwipePage } from '../ui'
import { CodePage } from './CodePage'
import { HomePage } from './HomePage'
import { LoginPage } from './LoginPage'
import { AREAS } from './modules'
import { moveTo, resolvePlace, visibleAreas } from './place'
import { SettingsPage } from './SettingsPage'
import { SetupPage } from './SetupPage'
import { useLockOwnSecondFactor } from './useMfa'

export function App() {
  const { ready, session, household, me, setupError, signOut, needsCode, needsSetup } = useHome()
  const areas = useMemo(() => visibleAreas(AREAS, me), [me])
  /** Where the app was left (area + page per area), so it opens there again; stored on the phone. */
  const [place, setPlace] = useState<unknown>(() => load<unknown>('place', null))
  const { area, index: activeIndex } = resolvePlace(place, areas)
  /** Which way the last page change went (1 = next), so the new page and title slide in from that side. */
  const [dir, setDir] = useState<1 | -1 | null>(null)
  const goTo = useCallback(
    (index: number, to: 1 | -1) => {
      setDir(to)
      setPlace((p: unknown) => moveTo(p, area.id, area.modules[index].id)) // SwipePages puts each page back where it was scrolled to
    },
    [area],
  )
  useEffect(() => {
    if (place) save('place', place)
  }, [place])
  /** Hjem: the area tiles. Only for someone who sees more than one area. */
  const [homeOpen, setHomeOpen] = useState(false)
  const openArea = (id: string) => {
    const next = areas.find((a) => a.id === id)
    if (!next) return
    setDir(null)
    setPlace((p: unknown) => moveTo(p, next.id, next.modules[resolvePlace(p, [next]).index].id))
    setHomeOpen(false)
  }
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** Set-up needs the internet: offline, "Fortsæt for nu" opens the app for that account until the app restarts. */
  const [setupLaterFor, setSetupLaterFor] = useState<string | null>(null)
  useLockOwnSecondFactor(session)
  const householdId = household?.id
  // Built once per family, so switching pages doesn't re-render every page.
  const pagesByArea = useMemo(
    () =>
      new Map<string, SwipePage[]>(
        areas.map((a) => [
          a.id,
          householdId
            ? a.modules.map((m) => ({ key: `${m.id}:${householdId}`, keep: m.keepMounted, node: <m.Page householdId={householdId} /> }))
            : [],
        ]),
      ),
    [householdId, areas],
  )
  const showHome = homeOpen && areas.length > 1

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

  return (
    <div className="app-shell">
      <header className="app-topbar">
        {!settingsOpen && !showHome && areas.length > 1 ? (
          <IconButton label="Hjem" className="app-home-btn" onClick={() => setHomeOpen(true)}>
            <Icon name="grid" />
          </IconButton>
        ) : (
          <span aria-hidden="true" />
        )}
        {settingsOpen ? (
          <h1 className="app-topbar__title">Indstillinger</h1>
        ) : showHome ? (
          <h1 className="app-topbar__title">Hjem</h1>
        ) : (
          <PageNav titles={area.modules.map((m) => m.title)} index={activeIndex} onChange={goTo} dir={dir} />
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
        showHome && <HomePage areas={areas} me={me} onOpen={openArea} />
      )}
      <PullToRefresh onRefresh={requestRefresh} disabled={settingsOpen || showHome}>
        {/* A page stays mounted once shown, so swiping shows the neighbour at once (no reload while switching); so
            does every area, hidden behind Hjem, Settings or the area on screen (pages marked keepMounted from the
            start, so Liste sends offline changes wherever the app opens). */}
        {areas.map((a) => (
          <SwipePages
            key={a.id}
            pages={pagesByArea.get(a.id) ?? []}
            index={a.id === area.id ? activeIndex : resolvePlace(place, [a]).index}
            onChange={goTo}
            dir={dir}
            hidden={settingsOpen || showHome || a.id !== area.id}
          />
        ))}
      </PullToRefresh>
    </div>
  )
}
