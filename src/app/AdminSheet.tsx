import { useEffect, useState, type ReactNode } from 'react'
import { useHome } from '../core/home'
import { Avatar, Button, Field, Icon, Sheet, Toggle } from '../ui'
import { generatePassword, lastSeen } from './admin'
import { useAdmin, type Person } from './useAdmin'

const MFA_LABEL: Record<Person['mfa'], string> = { on: 'Til', pending: 'Venter på opsætning', off: 'Fra' }

type View = { kind: 'list' } | { kind: 'person'; id: string } | { kind: 'add' }
type Admin = ReturnType<typeof useAdmin>
/** A person in the sheet; `loading` while only the family list is known (no e-mail or last login yet). */
type Row = Person & { loading?: boolean }

/**
 * Settings → Familie (admins only): names, e-mail, passwords, roles, add/remove.
 * Settings passes its own `admin` (fetched when Settings opens) and opens straight at a person (`start`) or at
 * "Tilføj person"; the sheet then closes from there instead of going back to the list. Until the admin function
 * answers, your own family is shown from the family list already on the phone, so nothing waits on the network.
 * With `family` (app owners, from Settings → Alle familier) the same sheet manages another family; `extra` adds
 * content under the list there (e.g. "Slet familie").
 */
export function AdminSheet({
  meId,
  family,
  admin: given,
  start,
  extra,
  onChanged,
  onClose,
}: {
  meId: string
  family?: { id: string; name: string }
  admin?: Admin
  start?: Exclude<View, { kind: 'list' }>
  extra?: ReactNode
  onChanged: () => void
  onClose: () => void
}) {
  const own = useAdmin(family?.id)
  const admin = given ?? own
  // The admin function's list has no figure fields: take each person's figure from the family list.
  const { members } = useHome()
  const [view, setView] = useState<View>(start ?? { kind: 'list' })
  const [error, setError] = useState<string | null>(null)
  const { load } = admin
  const back = start ? onClose : () => setView({ kind: 'list' })

  useEffect(() => {
    void load().then(setError)
  }, [load])

  // Your own family: names, colours and roles from the family list (kept live), e-mail and last login added from the
  // admin function once it answers. Another family (app owners) only has the admin function's list.
  const people: Row[] | null = family
    ? admin.people
    : members.map((m) => {
        const p = admin.people?.find((x) => x.user_id === m.user_id)
        return {
          user_id: m.user_id,
          display_name: m.display_name,
          color: m.color,
          role: m.role ?? p?.role ?? 'member',
          email: p?.email ?? null,
          last_sign_in_at: p?.last_sign_in_at ?? null,
          mfa: p?.mfa ?? 'off',
          loading: !p && !error,
        }
      })
  const person = view.kind === 'person' ? people?.find((p) => p.user_id === view.id) : undefined

  if (view.kind === 'person' && person) {
    return (
      <PersonSheet
        key={`person-${person.user_id}`}
        person={person}
        isMe={person.user_id === meId}
        // RLS lets you rename yourself, and family admins rename their own family (not another family).
        canRename={!family && (person.user_id === meId || members.find((m) => m.user_id === meId)?.role === 'admin')}
        admin={admin}
        loadError={error}
        onChanged={onChanged}
        onBack={back}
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
          back()
        }}
        onBack={back}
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
      {!people && !error && <p className="muted small">Henter…</p>}
      <ul className="app-admin-list">
        {people?.map((p) => (
          <li key={p.user_id}>
            <button type="button" className="app-admin-row" onClick={() => setView({ kind: 'person', id: p.user_id })}>
              <Avatar member={{ ...members.find((m) => m.user_id === p.user_id), ...p }} size="lg" decorative />
              <span className="spacer">
                <b>
                  {p.display_name}
                  {p.user_id === meId && <span className="muted small"> (dig)</span>}
                </b>
                <span className="muted small">{p.loading ? 'Henter…' : (p.email ?? 'Ingen e-mail')}</span>
                {!p.loading && <span className="muted tiny">Sidst logget ind: {lastSeen(p.last_sign_in_at, new Date())}</span>}
                {!p.loading && <span className="muted tiny">Totrinsbekræftelse: {MFA_LABEL[p.mfa]}</span>}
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

function PersonSheet({
  person,
  isMe,
  canRename,
  admin,
  loadError,
  onChanged,
  onBack,
}: {
  person: Row
  isMe: boolean
  canRename: boolean
  admin: Admin
  loadError: string | null
  onChanged: () => void
  onBack: () => void
}) {
  // Drafts only while typing; otherwise the saved values (the name can change elsewhere, the e-mail arrives later).
  const [nameDraft, setName] = useState<string | null>(null)
  const name = nameDraft ?? person.display_name
  const [emailDraft, setEmail] = useState<string | null>(null)
  const email = emailDraft ?? person.email ?? ''
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null)

  const report = (res: { error: string } | { ok: true }, done: string) => {
    setStatus('error' in res ? { text: res.error, error: true } : { text: done, error: false })
    if (!('error' in res)) onChanged()
  }

  return (
    <Sheet title={person.display_name} tall closeLabel="Tilbage" locked={admin.busy} onClose={onBack}>
      <div className="app-admin-form">
        {loadError && <p className="error small">{loadError}</p>}
        <Field
          label="Navn"
          value={name}
          maxLength={40}
          readOnly={!canRename}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (!canRename || nameDraft === null) return
            if (!name.trim() || name.trim() === person.display_name) return setName(null)
            void admin.rename(person.user_id, name).then((r) => {
              report(r, 'Navnet er gemt')
              if (!('error' in r)) setName(null)
            })
          }}
        />

        <form
          className="app-admin-pair"
          onSubmit={(e) => {
            e.preventDefault()
            void admin.setEmail(person.user_id, email).then((r) => {
              // Keep showing the new address: the refreshed list that would confirm it may have failed.
              report(r, 'E-mailen er skiftet. Brug den nye ved næste login.')
            })
          }}
        >
          <Field
            label="E-mail (bruges til login)"
            type="email"
            inputMode="email"
            autoComplete="off"
            value={email}
            placeholder={person.loading ? 'Henter…' : loadError ? 'Kunne ikke hente e-mailen' : undefined}
            disabled={person.loading}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button
            type="submit"
            disabled={admin.busy || person.loading || !email.trim() || email.trim().toLowerCase() === (person.email ?? '')}
          >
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

        {!person.loading && (
          <Toggle
            label="Totrinsbekræftelse"
            hint={
              person.mfa === 'on'
                ? 'Slået til. Slår du det fra, slettes koden, og der logges ind med kun adgangskode.'
                : person.mfa === 'pending'
                  ? `Kræves. ${isMe ? 'Du' : person.display_name} bliver bedt om at sætte det op ved næste åbning.`
                  : `Kræv en kode fra Adgangskoder ved login. ${isMe ? 'Du' : person.display_name} bliver bedt om at sætte det op.`
            }
            checked={person.mfa !== 'off'}
            onChange={(on) => {
              if (
                !on &&
                !window.confirm(
                  `Slå totrinsbekræftelse fra for ${person.display_name}? Koden slettes, og der logges ind med kun adgangskode.`,
                )
              )
                return
              void admin
                .setMfa(person.user_id, on)
                .then((r) => report(r, on ? 'Totrinsbekræftelse kræves nu' : 'Totrinsbekræftelse er slået fra'))
            }}
          />
        )}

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
      locked={admin.busy}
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
