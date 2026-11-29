import { useState } from 'react'
import { useHome } from '../core/home'
import type { ModuleProps } from '../core/module'
import { getTheme, setTheme, type Theme } from '../core/theme'
import { Avatar, Button, Card, Field, MEMBER_COLORS, Segmented } from '../ui'
import { MODULES } from './modules'

const THEMES: { value: Theme; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'auto', label: 'Automatic' },
]

/** General settings, followed by each module's own settings cards. */
export function SettingsPage({ householdId, onBack }: ModuleProps & { onBack: () => void }) {
  const { me, members, updateMe, signOut, session } = useHome()
  const [name, setName] = useState(me?.display_name ?? '')
  const [status, setStatus] = useState<string | null>(null)
  const [theme, setThemeState] = useState<Theme>(getTheme)

  const saveName = async () => {
    const trimmed = name.trim()
    if (!trimmed || trimmed === me?.display_name) return
    const err = await updateMe({ display_name: trimmed })
    setStatus(err ? `Could not save: ${err}` : 'Saved')
  }

  return (
    <main className="app-settings">
      <Button variant="ghost" size="sm" className="app-settings__back" onClick={onBack}>
        ‹ Back
      </Button>

      <Card title="You">
        <Field label="Your name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} onBlur={() => void saveName()} />
        <div className="app-swatches" role="radiogroup" aria-label="Your colour">
          {MEMBER_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={me?.color === c}
              aria-label={`Colour ${c}`}
              className={`app-swatch${me?.color === c ? ' is-active' : ''}`}
              onClick={() => void updateMe({ color: c }).then((err) => setStatus(err ?? 'Saved'))}
            >
              <Avatar member={{ display_name: ' ', color: c }} size="lg" />
            </button>
          ))}
        </div>
        {status && <p className="muted small">{status}</p>}
        <p className="muted small">Signed in as {session?.user.email}</p>
      </Card>

      <Card title="Appearance">
        <Segmented
          label="Appearance"
          options={THEMES}
          value={theme}
          onChange={(t) => {
            setTheme(t)
            setThemeState(t)
          }}
        />
      </Card>

      <Card title="Family" hint="New family members are added in the Supabase dashboard (see the README).">
        <ul className="app-members">
          {members.map((m) => (
            <li key={m.user_id}>
              <Avatar member={m} />
              {m.display_name}
              {m.user_id === me?.user_id && <span className="muted small"> (you)</span>}
            </li>
          ))}
        </ul>
      </Card>

      {MODULES.map((m) => m.Settings && <m.Settings key={m.id} householdId={householdId} />)}

      <Card title="Install on iPhone">
        <p className="small">
          Open this page in <b>Safari</b>, tap <b>Share</b> → <b>Add to Home Screen</b>, then open HomeHubb from the new icon.
        </p>
      </Card>

      <Button variant="danger" wide onClick={() => void signOut()}>
        Sign out
      </Button>
    </main>
  )
}
