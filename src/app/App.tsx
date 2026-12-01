import { useState } from 'react'
import { useHome } from '../core/home'
import { requestRefresh } from '../core/refresh'
import { useGreeting } from '../core/greeting'
import { Avatar, Button, Chips, Icon, PullToRefresh, Toaster, isIconName } from '../ui'
import { LoginPage } from './LoginPage'
import { MODULES } from './modules'
import { SettingsPage } from './SettingsPage'

export function App() {
  const { ready, session, household, me, setupError, signOut } = useHome()
  const [moduleId, setModuleId] = useState(MODULES[0].id)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const hello = useGreeting()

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

  const active = MODULES.find((m) => m.id === moduleId) ?? MODULES[0]

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <div className="app-topbar__titles">
          {!settingsOpen && me && (
            <p className="app-topbar__hello">
              {hello}, {me.display_name.trim().split(/\s+/)[0]}
            </p>
          )}
          <h1>{settingsOpen ? 'Indstillinger' : active.title}</h1>
        </div>
        {!settingsOpen && (
          <button type="button" className="app-me" onClick={() => setSettingsOpen(true)} aria-label="Indstillinger">
            {me ? <Avatar member={me} size="lg" /> : <Icon name="more" />}
          </button>
        )}
      </header>

      {!settingsOpen && MODULES.length > 1 && (
        <Chips
          label="Sektion"
          value={active.id}
          onChange={setModuleId}
          options={MODULES.map((m) => ({ value: m.id, label: m.title, icon: isIconName(m.icon) ? m.icon : undefined }))}
        />
      )}

      {settingsOpen ? (
        <SettingsPage key={me?.user_id ?? 'me'} householdId={household.id} onBack={() => setSettingsOpen(false)} />
      ) : (
        <PullToRefresh onRefresh={requestRefresh}>
          <active.Page key={household.id} householdId={household.id} />
        </PullToRefresh>
      )}
    </div>
  )
}
