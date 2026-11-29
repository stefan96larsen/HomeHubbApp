import { useState } from 'react'
import { useHome } from '../core/home'
import { Avatar, Button, Chips } from '../ui'
import { LoginPage } from './LoginPage'
import { MODULES } from './modules'
import { SettingsPage } from './SettingsPage'

export function App() {
  const { ready, session, household, me, setupError, signOut } = useHome()
  const [moduleId, setModuleId] = useState(MODULES[0].id)
  const [settingsOpen, setSettingsOpen] = useState(false)

  if (!ready) return <div className="app-splash" />
  if (!session) return <LoginPage />

  if (setupError && !household) {
    return (
      <main className="app-login">
        <h1>Almost there</h1>
        <p>{setupError}</p>
        <p className="muted small">Ask the admin to check the members table in Supabase.</p>
        <Button wide onClick={() => void signOut()}>
          Sign out
        </Button>
      </main>
    )
  }

  if (!household) {
    return (
      <div className="app-splash">
        <p className="muted">Loading…</p>
      </div>
    )
  }

  const active = MODULES.find((m) => m.id === moduleId) ?? MODULES[0]

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <h1>{settingsOpen ? 'Settings' : active.title}</h1>
        {!settingsOpen && (
          <button type="button" className="app-me" onClick={() => setSettingsOpen(true)} aria-label="Settings">
            {me ? <Avatar member={me} size="lg" /> : '⚙️'}
          </button>
        )}
      </header>

      {!settingsOpen && MODULES.length > 1 && (
        <Chips
          label="Section"
          value={active.id}
          onChange={setModuleId}
          options={MODULES.map((m) => ({ value: m.id, label: `${m.icon} ${m.title}` }))}
        />
      )}

      {settingsOpen ? (
        <SettingsPage key={me?.user_id ?? 'me'} householdId={household.id} onBack={() => setSettingsOpen(false)} />
      ) : (
        <active.Page key={household.id} householdId={household.id} />
      )}
    </div>
  )
}
