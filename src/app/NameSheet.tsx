import { useState } from 'react'
import { useHome } from '../core/home'
import { Button, Field, Sheet } from '../ui'

/** "Dit navn": what the family sees on lists, meals and receipts. */
export function NameSheet({ onClose }: { onClose: () => void }) {
  const { me, updateMe } = useHome()
  const [name, setName] = useState(me?.display_name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmed = name.trim()

  const save = async () => {
    if (!trimmed || trimmed === me?.display_name) return onClose()
    setBusy(true)
    const err = await updateMe({ display_name: trimmed })
    setBusy(false)
    if (err) setError(`Kunne ikke gemme: ${err}`)
    else onClose()
  }

  return (
    <Sheet
      title="Dit navn"
      closeLabel="Annullér"
      locked={busy}
      onClose={onClose}
      footer={
        <Button variant="primary" wide disabled={busy || !trimmed} onClick={() => void save()}>
          {busy ? 'Gemmer…' : 'Gem'}
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label="Navn" value={name} maxLength={40} autoFocus enterKeyHint="done" onChange={(e) => setName(e.target.value)} />
      </form>
      <p className="muted small">Det navn, familien ser på listen, madplanen og kvitteringerne.</p>
      {error && <p className="error small">{error}</p>}
    </Sheet>
  )
}
