import { useState } from 'react'
import { useHome } from '../core/home'
import { Avatar, COLOR_PALETTE, ColorGrid, Sheet, TOO_CLOSE, colorDistance } from '../ui'

/** Danish possessive: "Bos", but "Jonas'". */
const genitive = (name: string) => (/[sxz]$/i.test(name.trim()) ? `${name.trim()}'` : `${name.trim()}s`)

/**
 * "Din farve": everyone is a toast, so the colour is what tells family members apart. Pick one of the palette's
 * colours or any colour from the phone's own picker; colours too close to someone else's can't be chosen
 * (the database also keeps colours unique per family, 0020).
 */
export function ColorSheet({ onClose }: { onClose: () => void }) {
  const { me, members, updateMe } = useHome()
  const [preview, setPreview] = useState<string | null>(null)
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null)
  // One save at a time (the grid and the sheet wait), so the last colour you picked is the one that is saved.
  const [busy, setBusy] = useState(false)
  if (!me) return null

  const others = members.filter((m) => m.user_id !== me.user_id)
  const closeTo = (color: string) => others.find((m) => colorDistance(m.color, color) < TOO_CLOSE)
  const taken = new Map(
    COLOR_PALETTE.flatMap((o) => {
      const by = closeTo(o.color)
      return by ? [[o.color, by.display_name] as const] : []
    }),
  )

  const save = (color: string) => {
    if (busy) return
    const c = color.toLowerCase()
    const by = closeTo(c)
    if (by) {
      setPreview(null)
      setStatus({ text: `Den ligner ${genitive(by.display_name)} farve for meget. Vælg en anden.`, error: true })
      return
    }
    if (c === me.color.toLowerCase()) return
    setPreview(c)
    setStatus(null)
    setBusy(true)
    void updateMe({ color: c }).then((err) => {
      setBusy(false)
      setPreview(null)
      setStatus(err ? { text: err, error: true } : { text: 'Gemt', error: false })
    })
  }

  return (
    <Sheet title="Din farve" locked={busy} onClose={onClose}>
      <div className="app-figure">
        <Avatar member={{ ...me, display_name: '', color: preview ?? me.color }} size="xl" decorative />
      </div>
      <ColorGrid
        label="Din farve"
        options={COLOR_PALETTE}
        value={preview ?? me.color}
        taken={taken}
        disabled={busy}
        onChange={save}
        onCustom={(color, done) => (done ? save(color) : setPreview(color.toLowerCase()))}
      />
      <p className={status?.error ? 'error small' : 'muted small'} role="status">
        {status?.text ?? 'Forbogstaver viser, hvem der har en farve. Tryk på + for at vælge din helt egen.'}
      </p>
    </Sheet>
  )
}
