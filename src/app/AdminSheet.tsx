import { useEffect, useState, type ReactNode } from 'react'
import { useHome } from '../core/home'
import { Avatar, Button, Field, Icon, Sheet, Toggle } from '../ui'
import { generatePassword, lastSeen } from './admin'
import { useAdmin, type Person } from './useAdmin'

type View = { kind: 'list' } | { kind: 'person'; id: string } | { kind: 'add' }

/**
 * Settings → Administrér familien (admins only): names, e-mail, passwords, roles, add/remove.
 * With `family` (app owners, from Settings → Familier) the same sheet manages another family; `extra` adds
 * content under the list there (e.g. "Slet familie").
 */
export function AdminSheet({
  meId,
  family,
  extra,
  onChanged,
  onClose,
}: {
  meId: string
  family?: { id: string; name: string }
  extra?: ReactNode
  onChanged: () => void
  onClose: () => void
}) {
  const admin = useAdmin(family?.id)
  // The admin function's list has no figure fields: take each person's figure from the family list.
  const { members } = useHome()
  const [view, setView] = useState<View>({ kind: 'list' })
  const [error, setError] = useState<string | null>(null)
  const { load } = admin

  useEffect(() => {
    void load().then(setError)
  }, [load])

  const person = view.kind === 'person' ? admin.people?.find((p) => p.user_id === view.id) : undefined

  if (view.kind === 'person' && person) {
    return (
      <PersonSheet
        key={`person-${person.user_id}`}
        person={person}
        isMe={person.user_id === meId}
        // RLS lets you rename yourself, and family admins rename their own family (not another family).
        canRename={!family && (person.user_id === meId || members.find((m) => m.user_id === meId)?.role === 'admin')}
        admin={admin}
        onChanged={onChanged}
        onBack={() => setView({ kind: 'list' })}
      />
    )
  }
  if (view.kind === 'add') {
    return (
      <AddSheet
        key="add"
        admin={admin}
        onDone={() => {
          onChanged()
          setView({ kind: 'list' })
        }}
        onBack={() => setView({ kind: 'list' })}
      />
    )
  }

  return (
    <Sheet
      key="list"
      title={family?.name ?? 'Familien'}
      closeLabel={family ? 'Tilbage' : undefined}
      tall
      onClose={onClose}
      footer={
        <Button variant="primary" wide onClick={() => setView({ kind: 'add' })}>
          <Icon name="plus" size={18} />
          Tilføj person
        </Button>
      }
    >
      {error && <p className="error small">{error}</p>}
      {!admin.people && !error && <p className="muted small">Henter…</p>}
      <ul className="app-admin-list">
        {admin.people?.map((p) => (
          <li key={p.user_id}>
            <button type="button" className="app-admin-row" onClick={() => setView({ kind: 'person', id: p.user_id })}>
              <Avatar member={{ ...members.find((m) => m.user_id === p.user_id), ...p }} size="lg" decorative />
              <span className="spacer">
                <b>
                  {p.display_name}
                  {p.user_id === meId && <span className="muted small"> (dig)</span>}
                </b>
                <span className="muted small">{p.email ?? 'Ingen e-mail'}</span>
                <span className="muted tiny">Sidst logget ind: {lastSeen(p.last_sign_in_at, new Date())}</span>
              </span>
              {p.role === 'admin' && <span className="app-admin-badge">Admin</span>}
              <Icon name="chevron-right" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <p className="muted tiny">Ændringer her gemmes med det samme og logges.</p>
      {extra}
    </Sheet>
  )
}

type Admin = ReturnType<typeof useAdmin>

function PersonSheet({
  person,
  isMe,
  canRename,
  admin,
  onChanged,
  onBack,
}: {
  person: Person
  isMe: boolean
  canRename: boolean
  admin: Admin
  onChanged: () => void
  onBack: () => void
}) {
  const [name, setName] = useState(person.display_name)
  const [email, setEmail] = useState(person.email ?? '')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null)

  const report = (res: { error: string } | { ok: true }, done: string) => {
    setStatus('error' in res ? { text: res.error, error: true } : { text: done, error: false })
    if (!('error' in res)) onChanged()
  }

  return (
    <Sheet title={person.display_name} tall closeLabel="Tilbage" onClose={onBack}>
      <div className="app-admin-form">
        <Field
          label="Navn"
          value={name}
          maxLength={40}
          readOnly={!canRename}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (!canRename) return
            if (name.trim() && name.trim() !== person.display_name)
              void admin.rename(person.user_id, name).then((r) => report(r, 'Navnet er gemt'))
          }}
        />

        <form
          className="app-admin-pair"
          onSubmit={(e) => {
            e.preventDefault()
            void admin.setEmail(person.user_id, email).then((r) => report(r, 'E-mailen er skiftet. Brug den nye ved næste login.'))
          }}
        >
          <Field
            label="E-mail (bruges til login)"
            type="email"
            inputMode="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" disabled={admin.busy || !email.trim() || email.trim().toLowerCase() === (person.email ?? '')}>
            Gem e-mail
          </Button>
        </form>

        <form
          className="app-admin-pair"
          onSubmit={(e) => {
            e.preventDefault()
            void admin.setPassword(person.user_id, password).then((r) => {
              report(r, isMe ? 'Din adgangskode er skiftet.' : `Ny adgangskode sat. Giv den til ${person.display_name}.`)
              if (!('error' in r)) setShowPassword(true)
            })
          }}
        >
          <Field
            label="Ny adgangskode (mindst 8 tegn)"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className="row">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setPassword(generatePassword())
                setShowPassword(true)
              }}
            >
              Lav en
            </Button>
            <Button type="submit" disabled={admin.busy || password.length < 8}>
              Sæt adgangskode
            </Button>
          </div>
        </form>

        <Toggle
          label="Administrator"
          hint="Kan ændre navne, e-mails og adgangskoder og tilføje eller fjerne personer."
          checked={person.role === 'admin'}
          onChange={(on) =>
            void admin
              .setRole(person.user_id, on ? 'admin' : 'member')
              .then((r) => report(r, on ? 'Er nu administrator' : 'Er ikke længere administrator'))
          }
        />

        {status && (
          <p className={status.error ? 'error small' : 'muted small'} role="status">
            {status.text}
          </p>
        )}

        {!isMe && (
          <Button
            variant="danger"
            wide
            disabled={admin.busy}
            onClick={() => {
              if (
                !window.confirm(
                  `Fjern ${person.display_name} fra familien? Kontoen slettes og kan ikke gendannes. Varer og kvitteringer bliver liggende.`,
                )
              )
                return
              void admin.remove(person.user_id).then((r) => {
                if ('error' in r) setStatus({ text: r.error, error: true })
                else {
                  onChanged()
                  onBack()
                }
              })
            }}
          >
            Fjern fra familien
          </Button>
        )}
      </div>
    </Sheet>
  )
}

function AddSheet({ admin, onDone, onBack }: { admin: Admin; onDone: () => void; onBack: () => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState(() => generatePassword())
  const [error, setError] = useState<string | null>(null)

  return (
    <Sheet
      title="Tilføj person"
      tall
      closeLabel="Annuller"
      onClose={onBack}
      footer={
        <Button
          variant="primary"
          wide
          disabled={admin.busy || !name.trim() || !email.trim() || password.length < 8}
          onClick={() =>
            void admin.create(name, email, password).then((r) => {
              if ('error' in r) setError(r.error)
              else onDone()
            })
          }
        >
          {admin.busy ? 'Opretter…' : 'Opret'}
        </Button>
      }
    >
      <div className="app-admin-form">
        <Field label="Navn" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
        <Field
          label="E-mail (bruges til login)"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <div className="app-admin-pair">
          <Field
            label="Adgangskode"
            type="text"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button type="button" variant="ghost" onClick={() => setPassword(generatePassword())}>
            Lav en ny
          </Button>
        </div>
        <p className="muted tiny">
          Giv personen e-mail og adgangskode. De kan logge ind med det samme. Du kan give dem en ny adgangskode her, når som helst.
        </p>
        {error && <p className="error small">{error}</p>}
      </div>
    </Sheet>
  )
}
