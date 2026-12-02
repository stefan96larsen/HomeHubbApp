import { useState } from 'react'
import { useHome } from '../core/home'
import type { ModuleProps } from '../core/module'
import { hasSecondFactor } from '../core/mfa'
import { getBlack, getTheme, setBlack, setTheme, type Theme } from '../core/theme'
import { figureFor } from '../core/figure'
import { setDecor, useDecor } from '../core/holiday'
import { Avatar, Button, Card, Field, Icon, MASCOT_NAMES, MEMBER_COLORS, NavRow, Segmented, Sheet, Toggle } from '../ui'
import { AdminSheet } from './AdminSheet'
import { FamiliesSheet } from './FamiliesSheet'
import { useIsOwner } from './useFamilies'
import { FigureSheet } from './FigureSheet'
import { MfaSheet } from './MfaSheet'
import { MODULES } from './modules'

const THEMES: { value: Theme; label: string }[] = [
  { value: 'dark', label: 'Mørk' },
  { value: 'light', label: 'Lys' },
  { value: 'auto', label: 'Automatisk' },
]

/**
 * Settings, grouped like iOS: you, appearance, the family, then each module's compact card
 * (long lists open in sheets), then the app itself. Log out last.
 */
export function SettingsPage({ householdId, onBack }: ModuleProps & { onBack: () => void }) {
  const { me, members, updateMe, signOut, session, refreshMembers } = useHome()
  const [adminOpen, setAdminOpen] = useState(false)
  const [familiesOpen, setFamiliesOpen] = useState(false)
  const isOwner = useIsOwner(me?.user_id)
  const [installOpen, setInstallOpen] = useState(false)
  const [figureOpen, setFigureOpen] = useState(false)
  const [mfaOpen, setMfaOpen] = useState(false)
  const mfaOn = hasSecondFactor(session)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const isAdmin = me?.role === 'admin'
  // Only while typing; otherwise the field shows the saved name (it may change from the admin sheet).
  const [draft, setDraft] = useState<string | null>(null)
  const name = draft ?? me?.display_name ?? ''
  const [status, setStatus] = useState<string | null>(null)
  const [theme, setThemeState] = useState<Theme>(getTheme)
  const [black, setBlackState] = useState(getBlack)
  const decor = useDecor()

  const saveName = async () => {
    const trimmed = name.trim()
    setDraft(null)
    if (draft === null || !trimmed || trimmed === me?.display_name) return
    const err = await updateMe({ display_name: trimmed })
    setStatus(err ? `Kunne ikke gemme: ${err}` : 'Gemt')
  }

  return (
    <>
      <main className="app-settings">
        <Button variant="ghost" size="sm" className="app-settings__back" onClick={onBack}>
          <Icon name="chevron-left" size={18} strokeWidth={2.2} />
          Tilbage
        </Button>

        <Card title="Dig">
          <NavRow
            label="Din figur"
            value={me?.figure_sex && me.birth_year ? MASCOT_NAMES[figureFor(me.figure_sex, me.birth_year, new Date())] : 'Vælg'}
            onClick={() => setFigureOpen(true)}
          />
          <Field label="Dit navn" value={name} onChange={(e) => setDraft(e.target.value)} maxLength={40} onBlur={() => void saveName()} />
          <div className="app-swatches" role="radiogroup" aria-label="Din farve">
            {MEMBER_COLORS.map((c) => {
              // Everyone is a toast now, so the colour is what tells family members apart: one colour per person.
              const takenBy = members.find((m) => m.user_id !== me?.user_id && m.color.toLowerCase() === c)
              return (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={me?.color === c}
                  aria-label={takenBy ? `Farve ${c}, bruges af ${takenBy.display_name}` : `Farve ${c}`}
                  disabled={!!takenBy}
                  className={`app-swatch${me?.color === c ? ' is-active' : ''}${takenBy ? ' is-taken' : ''}`}
                  onClick={() => void updateMe({ color: c }).then((err) => setStatus(err ?? 'Gemt'))}
                >
                  <Avatar member={{ ...me, display_name: '', color: c }} size="lg" decorative />
                </button>
              )
            })}
          </div>
          {status && <p className="muted small">{status}</p>}
          <p className="muted small">Logget ind som {session?.user.email}</p>
        </Card>

        <Card title="Udseende">
          <Segmented
            label="Udseende"
            options={THEMES}
            value={theme}
            onChange={(t) => {
              setTheme(t)
              setThemeState(t)
            }}
          />
          {theme !== 'light' && (
            <Toggle
              label="Helt sort"
              hint="Ren sort baggrund i mørk tilstand. Sparer lidt strøm."
              checked={black}
              onChange={(on) => {
                setBlack(on)
                setBlackState(on)
              }}
            />
          )}
          <Toggle label="Højtidspynt" hint="Nissehue på toasterne i december. Kun på denne telefon." checked={decor} onChange={setDecor} />
        </Card>

        <Card title="Familie" hint={isAdmin ? undefined : 'Spørg administratoren, hvis noget skal ændres.'}>
          <ul className="app-members">
            {members.map((m) => (
              <li key={m.user_id}>
                <Avatar member={m} decorative />
                {m.display_name}
                {m.user_id === me?.user_id && <span className="muted small"> (dig)</span>}
                {m.role === 'admin' && <span className="app-admin-badge">Admin</span>}
              </li>
            ))}
          </ul>
          {isAdmin && (
            <Button wide onClick={() => setAdminOpen(true)}>
              <Icon name="people" size={18} />
              Administrér familien
            </Button>
          )}
          {isOwner && (
            <Button wide onClick={() => setFamiliesOpen(true)}>
              <Icon name="people" size={18} />
              Administrér familier
            </Button>
          )}
        </Card>

        {/* Two-step login: app owners only while it is being tested; anyone who has it on can still turn it off. */}
        {(isOwner || mfaOn) && (
          <Card title="Sikkerhed" flush>
            <NavRow icon="lock" label="Totrinsbekræftelse" value={mfaOn ? 'Til' : 'Fra'} onClick={() => setMfaOpen(true)} />
          </Card>
        )}

        {MODULES.map((m) => m.Settings && <m.Settings key={m.id} householdId={householdId} />)}

        <Card title="App" flush>
          <NavRow icon="external" label="Installér på iPhone" onClick={() => setInstallOpen(true)} />
        </Card>

        <Button variant="danger" wide onClick={() => void signOut().then(setSignOutError)}>
          Log ud
        </Button>
        {signOutError && (
          <p className="error small" role="alert">
            {signOutError}
          </p>
        )}
      </main>
      {mfaOpen && <MfaSheet onClose={() => setMfaOpen(false)} />}
      {figureOpen && <FigureSheet onClose={() => setFigureOpen(false)} />}
      {installOpen && (
        <Sheet title="Installér på iPhone" onClose={() => setInstallOpen(false)}>
          <ol className="app-install">
            <li>
              Åbn siden i <b>Safari</b>.
            </li>
            <li>
              Tryk på <b>Del</b> nederst på skærmen.
            </li>
            <li>
              Vælg <b>Føj til hjemmeskærm</b>, og åbn Homie fra det nye ikon.
            </li>
          </ol>
        </Sheet>
      )}
      {familiesOpen && isOwner && me && (
        <FamiliesSheet meId={me.user_id} onOwnChanged={() => void refreshMembers()} onClose={() => setFamiliesOpen(false)} />
      )}
      {adminOpen && isAdmin && me && (
        <AdminSheet meId={me.user_id} onChanged={() => void refreshMembers()} onClose={() => setAdminOpen(false)} />
      )}
    </>
  )
}
