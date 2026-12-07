import { useEffect, useState } from 'react'
import { useHome } from '../core/home'
import type { ModuleProps } from '../core/module'
import { hasSecondFactor } from '../core/mfa'
import { getBlack, getTheme, setBlack, setTheme, type Theme } from '../core/theme'
import { figureFor } from '../core/figure'
import { setDecor, useDecor } from '../core/holiday'
import { Avatar, Button, Card, COLOR_PALETTE, Icon, MASCOT_NAMES, NavRow, Segmented, Toggle } from '../ui'
import { AdminSheet } from './AdminSheet'
import { ColorSheet } from './ColorSheet'
import { FamiliesSheet } from './FamiliesSheet'
import { FigureSheet } from './FigureSheet'
import { MfaSheet } from './MfaSheet'
import { AREAS } from './modules'
import { visibleAreas } from './place'
import { NameSheet } from './NameSheet'
import { StatsSheet } from './StatsSheet'
import { useAdmin } from './useAdmin'
import { useIsOwner } from './useFamilies'

const THEMES: { value: Theme; label: string }[] = [
  { value: 'dark', label: 'Mørk' },
  { value: 'light', label: 'Lys' },
  { value: 'auto', label: 'Automatisk' },
]

type Open = 'name' | 'figure' | 'color' | 'mfa' | 'families' | 'stats' | { person: string } | 'add' | null

/** Opened from the Home Screen icon (iOS sets `navigator.standalone`; other browsers match the display mode). */
function isInstalled(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches
}

/**
 * Settings, grouped like iOS: who you are (name, figure, colour), the family, appearance, each module's compact card
 * (long lists open in sheets), then your account. Log out last. Opened in the browser instead of from the Home Screen,
 * it starts with how to install the app.
 */
export function SettingsPage({ householdId, onBack }: ModuleProps & { onBack: () => void }) {
  const { me, members, signOut, session, refreshMembers } = useHome()
  const [open, setOpen] = useState<Open>(null)
  // Each sheet closes only itself: a save that finishes after its sheet was dismissed must not close the next one.
  const closer = (which: Open) => () => setOpen((o) => (o === which ? null : o))
  const isOwner = useIsOwner(me?.user_id)
  const mfaOn = hasSecondFactor(session)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const isAdmin = me?.role === 'admin'
  const [theme, setThemeState] = useState<Theme>(getTheme)
  const [black, setBlackState] = useState(getBlack)
  const decor = useDecor()
  const [installed] = useState(isInstalled)

  // E-mails and last logins come from the admin function (about a second): fetch them as Settings opens, so they are
  // there when a person is tapped. The family itself is shown at once from the list already on the phone.
  const admin = useAdmin()
  const { load } = admin
  useEffect(() => {
    if (isAdmin) void load()
  }, [isAdmin, load])

  const colorName = me && COLOR_PALETTE.find((p) => p.color === me.color.toLowerCase())?.name
  const person = typeof open === 'object' && open ? open.person : null

  return (
    <>
      <main className="app-settings">
        <Button variant="ghost" size="sm" className="app-settings__back" onClick={onBack}>
          <Icon name="chevron-left" size={18} strokeWidth={2.2} />
          Tilbage
        </Button>

        {!installed && (
          <Card title="Installér Homie">
            <p className="small">Læg Homie på hjemmeskærmen. Så åbner den som en app i fuld skærm og husker dit login.</p>
            <ol className="app-install">
              <li>
                <Icon name="share" size={20} />
                <span>
                  Tryk på <b>Del</b> i Safari. Ser du den ikke, så tryk på <b>⋯</b> først.
                </span>
              </li>
              <li>
                <Icon name="add-square" size={20} />
                <span>
                  Vælg <b>Føj til hjemmeskærm</b>. Rul ned i listen, hvis den ikke står der.
                </span>
              </li>
              <li>
                <Icon name="check" size={20} />
                <span>
                  Tryk <b>Tilføj</b>, og åbn Homie fra det nye ikon.
                </span>
              </li>
            </ol>
          </Card>
        )}

        {me && (
          <header className="app-profile">
            <button type="button" className="app-profile__figure" aria-label="Skift figur" onClick={() => setOpen('figure')}>
              <Avatar member={{ ...me, display_name: '' }} size="xl" decorative />
            </button>
            <h2 className="app-profile__name">{me.display_name}</h2>
            <p className="muted small">{session?.user.email}</p>
          </header>
        )}

        <Card title="Dig" flush>
          <NavRow label="Navn" value={me?.display_name} onClick={() => setOpen('name')} />
          <NavRow
            label="Figur"
            value={me?.figure_sex && me.birth_year ? MASCOT_NAMES[figureFor(me.figure_sex, me.birth_year, new Date())] : 'Vælg'}
            onClick={() => setOpen('figure')}
          />
          <NavRow
            label="Farve"
            value={
              <span className="app-color-value">
                {colorName ? colorName.charAt(0).toUpperCase() + colorName.slice(1) : 'Egen'}
                {me && <Avatar member={{ ...me, display_name: '' }} size="sm" decorative />}
              </span>
            }
            onClick={() => setOpen('color')}
          />
        </Card>

        <Card
          title="Familie"
          flush
          hint={
            isAdmin
              ? 'Tryk på en person for at ændre e-mail, adgangskode eller rolle. Ændringer logges.'
              : 'Spørg administratoren, hvis noget skal ændres.'
          }
        >
          {members.map((m) => (
            <NavRow
              key={m.user_id}
              media={<Avatar member={m} size="lg" decorative />}
              label={
                <>
                  {m.display_name}
                  {m.user_id === me?.user_id && <span className="muted small"> (dig)</span>}
                </>
              }
              value={m.role === 'admin' ? <span className="app-admin-badge">Admin</span> : undefined}
              onClick={isAdmin ? () => setOpen({ person: m.user_id }) : undefined}
            />
          ))}
          {isAdmin && <NavRow icon="plus" label="Tilføj person" onClick={() => setOpen('add')} />}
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

        {visibleAreas(AREAS, me)
          .flatMap((a) => a.modules)
          .map((m) => m.Settings && <m.Settings key={m.id} householdId={householdId} />)}

        {/* Two-step login: anyone turns it on here; only an admin turns it off (the family list → a person). */}
        <Card title="Konto" flush>
          <NavRow icon="lock" label="Totrinsbekræftelse" value={mfaOn ? 'Til' : 'Fra'} onClick={() => setOpen('mfa')} />
          {isOwner && <NavRow icon="people" label="Alle familier" onClick={() => setOpen('families')} />}
          {isOwner && <NavRow icon="chart" label="Drift og brug" onClick={() => setOpen('stats')} />}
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
      {open === 'name' && <NameSheet onClose={closer('name')} />}
      {open === 'figure' && <FigureSheet onClose={closer('figure')} />}
      {open === 'color' && <ColorSheet onClose={closer('color')} />}
      {open === 'mfa' && <MfaSheet onClose={closer('mfa')} />}
      {open === 'families' && isOwner && me && (
        <FamiliesSheet meId={me.user_id} onOwnChanged={() => void refreshMembers()} onClose={closer('families')} />
      )}
      {open === 'stats' && isOwner && <StatsSheet onClose={closer('stats')} />}
      {(open === 'add' || person) && isAdmin && me && (
        <AdminSheet
          meId={me.user_id}
          admin={admin}
          start={person ? { kind: 'person', id: person } : { kind: 'add' }}
          onChanged={() => void refreshMembers()}
          onClose={closer(open)}
        />
      )}
    </>
  )
}
