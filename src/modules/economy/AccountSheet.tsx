import { useState } from 'react'
import type { EconomyAccount } from '../../core/economy'
import type { Member } from '../../core/types'
import { Button, Chips, Field, Sheet } from '../../ui'
import type { AccountDraft } from './useEconomy'

/** The joint owner in the owner chips (a person is their user id). */
const JOINT = 'joint'

interface Props {
  /** The account to edit; none = a new one. */
  account?: EconomyAccount
  /** The adults: who can own an account. */
  adults: Member[]
  members: Member[]
  /** `id` is the account's own (editing) or one made for this sheet (a new one), so a second tap can't add it twice. */
  onSave: (id: string, draft: AccountDraft) => Promise<string | null>
  onDelete?: () => Promise<string | null>
  onClose: () => void
}

/** Add, rename, re-own or delete an account (Fælles or one adult's; the adults see and change them all). */
export function AccountSheet({ account, adults, members, onSave, onDelete, onClose }: Props) {
  const [id] = useState(() => account?.id ?? crypto.randomUUID())
  const [name, setName] = useState(account?.name ?? '')
  const [owner, setOwner] = useState<string>(account?.owner_id ?? JOINT)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  const owners = [{ value: JOINT, label: 'Fælles' }, ...adults.map((m) => ({ value: m.user_id, label: m.display_name }))]
  // An owner who is no longer an adult keeps their chip, so opening the account doesn't quietly change it.
  if (owner !== JOINT && !owners.some((o) => o.value === owner))
    owners.push({ value: owner, label: members.find((m) => m.user_id === owner)?.display_name ?? 'Tidligere voksen' })
  const valid = name.trim().length > 0

  const run = async (action: () => Promise<string | null>) => {
    setBusy(true)
    const message = await action()
    setBusy(false)
    if (message) setError(message)
    else onClose()
  }
  const save = () => {
    if (valid) void run(() => onSave(id, { name: name.trim(), owner_id: owner === JOINT ? null : owner }))
  }

  return (
    <Sheet
      title={account ? 'Ret konto' : 'Ny konto'}
      closeLabel="Annuller"
      locked={busy}
      onClose={onClose}
      footer={
        confirming && onDelete ? (
          <>
            <Button onClick={() => setConfirming(false)}>Fortryd</Button>
            <span className="spacer" />
            <Button variant="danger" disabled={busy} onClick={() => void run(onDelete)}>
              Slet {account?.name ?? 'kontoen'}
            </Button>
          </>
        ) : (
          <>
            {onDelete && (
              <Button variant="ghost" onClick={() => setConfirming(true)}>
                Slet
              </Button>
            )}
            <Button variant="primary" wide disabled={!valid || busy} onClick={save}>
              {busy ? 'Gemmer…' : 'Gem'}
            </Button>
          </>
        )
      }
    >
      <form
        className="economy-form"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Field
          label="Navn"
          placeholder="Fx Opsparing"
          value={name}
          maxLength={30}
          onChange={(e) => setName(e.target.value)}
          autoFocus={!account}
        />
        <div className="economy-form__group">
          <span className="economy-form__label">Ejer</span>
          <Chips label="Ejer" layout="wrap" options={owners} value={owner} onChange={setOwner} />
        </div>
        {confirming && <p className="economy-form__hint">En konto kan kun slettes, når den ikke har nogen poster.</p>}
        {error && (
          <p className="error small" role="alert">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  )
}
