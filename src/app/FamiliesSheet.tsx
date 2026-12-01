import { useEffect, useState } from 'react'
import { Button, Card, Field, Icon, NavRow, Sheet } from '../ui'
import { generatePassword } from './admin'
import { AdminSheet } from './AdminSheet'
import { useFamilies, type Family } from './useFamilies'

type View = { kind: 'list' } | { kind: 'family'; id: string } | { kind: 'create' } | { kind: 'delete'; id: string }
type Families = ReturnType<typeof useFamilies>

/**
 * Settings → Familier (app owners only): every family on Homie, by name and size. The owner can create a family
 * (with its first person as admin), open one to manage its people in the admin sheet, or delete it.
 * Other families' lists, meals and spending are never shown here (the database doesn't allow it either).
 */
export function FamiliesSheet({ meId, onOwnChanged, onClose }: { meId: string; onOwnChanged: () => void; onClose: () => void }) {
  const fam = useFamilies()
  const [view, setView] = useState<View>({ kind: 'list' })
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { load } = fam

  useEffect(() => {
    void load().then(setError)
  }, [load])

  const back = (note?: string) => {
    setNotice(note ?? null)
    setView({ kind: 'list' })
    void load().then(setError)
  }
  const family = view.kind === 'family' || view.kind === 'delete' ? fam.families?.find((f) => f.id === view.id) : undefined

  if (view.kind === 'family' && family) {
    return (
      <AdminSheet
        key={`family-${family.id}`}
        meId={meId}
        family={family.mine ? undefined : family}
        onChanged={family.mine ? onOwnChanged : () => undefined}
        onClose={() => back()}
        extra={
          !family.mine && (
            <Button variant="danger" wide onClick={() => setView({ kind: 'delete', id: family.id })}>
              <Icon name="trash" size={18} />
              Slet familie
            </Button>
          )
        }
      />
    )
  }
  if (view.kind === 'delete' && family && !family.mine) {
    return (
      <DeleteSheet
        key={`delete-${family.id}`}
        family={family}
        fam={fam}
        onDone={back}
        onBack={() => setView({ kind: 'family', id: family.id })}
      />
    )
  }
  if (view.kind === 'create') {
    return <CreateSheet key="create" fam={fam} onDone={back} onBack={() => setView({ kind: 'list' })} />
  }

  return (
    <Sheet
      key="list"
      title="Familier"
      tall
      onClose={onClose}
      footer={
        <Button variant="primary" wide onClick={() => setView({ kind: 'create' })}>
          <Icon name="plus" size={18} />
          Opret familie
        </Button>
      }
    >
      {error && <p className="error small">{error}</p>}
      {!fam.families && !error && <p className="muted small">Henter…</p>}
      {notice && (
        <p className="muted small" role="status">
          {notice}
        </p>
      )}
      <Card title="Alle familier" flush>
        {fam.families?.map((f) => (
          <NavRow
            key={f.id}
            icon="people"
            label={f.mine ? `${f.name} (din familie)` : f.name}
            value={f.members === 1 ? '1 person' : `${f.members} personer`}
            onClick={() => setView({ kind: 'family', id: f.id })}
          />
        ))}
      </Card>
      <p className="muted tiny">Homie viser dig kun familiernes navne, personer og logins, ikke deres lister, madplaner eller forbrug.</p>
    </Sheet>
  )
}

function CreateSheet({ fam, onDone, onBack }: { fam: Families; onDone: (note?: string) => void; onBack: () => void }) {
  const [family, setFamily] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState(() => generatePassword())
  const [error, setError] = useState<string | null>(null)
  // After creating: what was actually sent, so the owner can pass it on (it can't be shown again later).
  const [created, setCreated] = useState<{ family: string; name: string; email: string; password: string } | null>(null)

  if (created) {
    return (
      <Sheet
        title="Familien er oprettet"
        closeLabel="Færdig"
        onClose={() => onDone(`${created.family} er oprettet.`)}
        footer={
          <Button variant="primary" wide onClick={() => onDone(`${created.family} er oprettet.`)}>
            Færdig
          </Button>
        }
      >
        <div className="app-admin-form">
          <p>
            Giv <b>{created.name}</b> disse oplysninger. Adgangskoden vises ikke igen, men du kan altid sætte en ny.
          </p>
          <Field label="E-mail" value={created.email} readOnly />
          <Field label="Adgangskode" value={created.password} readOnly />
          <p className="muted tiny">Som administrator kan {created.name} selv tilføje resten af familien under Indstillinger.</p>
        </div>
      </Sheet>
    )
  }

  return (
    <Sheet
      title="Opret familie"
      tall
      closeLabel="Annuller"
      locked={fam.busy}
      onClose={onBack}
      footer={
        <Button
          variant="primary"
          wide
          disabled={fam.busy || !family.trim() || !name.trim() || !email.trim() || password.length < 8}
          onClick={() => {
            const sent = { family: family.trim(), name: name.trim(), email: email.trim().toLowerCase(), password }
            void fam.create(family, name, email, password).then((r) => {
              if ('error' in r) setError(r.error)
              else setCreated(sent)
            })
          }}
        >
          {fam.busy ? 'Opretter…' : 'Opret familie'}
        </Button>
      }
    >
      <fieldset className="app-admin-form app-fieldset" disabled={fam.busy}>
        <Field label="Familiens navn" value={family} maxLength={80} onChange={(e) => setFamily(e.target.value)} autoFocus />
        <p className="muted tiny">Familien får de faste kategorier og butikker. Resten starter tomt.</p>
        <Field label="Første person (bliver administrator)" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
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
        {error && <p className="error small">{error}</p>}
      </fieldset>
    </Sheet>
  )
}

function DeleteSheet({
  family,
  fam,
  onDone,
  onBack,
}: {
  family: Family
  fam: Families
  onDone: (note?: string) => void
  onBack: () => void
}) {
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const matches = typed.trim().toLocaleLowerCase('da') === family.name.trim().toLocaleLowerCase('da')

  return (
    <Sheet
      title="Slet familie"
      closeLabel="Annuller"
      locked={fam.busy}
      onClose={onBack}
      footer={
        <Button
          variant="danger"
          wide
          disabled={fam.busy || !matches}
          onClick={() =>
            void fam.remove(family.id, typed).then((r) => {
              if ('error' in r) setError(r.error)
              else onDone(r.note ?? `${family.name} er slettet.`)
            })
          }
        >
          {fam.busy ? 'Sletter…' : 'Slet for altid'}
        </Button>
      }
    >
      <div className="app-admin-form">
        <p>
          <b>{family.name}</b> og alt i den slettes: {family.members === 1 ? 'kontoen' : `alle ${family.members} konti`}, indkøbslister,
          madplaner, kvitteringer og billeder. Det kan ikke fortrydes.
        </p>
        <Field label="Skriv familiens navn for at bekræfte" value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
        {error && <p className="error small">{error}</p>}
      </div>
    </Sheet>
  )
}
