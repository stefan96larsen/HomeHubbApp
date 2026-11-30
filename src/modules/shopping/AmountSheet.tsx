import { useState } from 'react'
import { Button, Sheet, TextInput, Toggle } from '../../ui'
import { QUICK_AMOUNTS, normaliseAmount } from '../../core/amount'

interface Props {
  name: string
  /** Amount already on the list (when changing it), else null. */
  current: string | null
  /** The remembered default for this item, if any. */
  savedDefault: string | null
  onPick: (quantity: string, remember: boolean) => void
  /** Switching "Husk antal" off forgets the default right away. */
  onForgetDefault: () => void
  onClose: () => void
}

/** "Hvor mange?" — one tap on 1–5, or type another amount. */
export function AmountSheet({ name, current, savedDefault, onPick, onForgetDefault, onClose }: Props) {
  const [remember, setRemember] = useState(savedDefault !== null)
  const [custom, setCustom] = useState('')
  const selected = normaliseAmount(current)
  const customAmount = normaliseAmount(custom)

  return (
    <Sheet title={name} onClose={onClose} closeLabel="Annuller">
      <div className="shopping-amounts" role="group" aria-label="Antal">
        {QUICK_AMOUNTS.map((n) => (
          <Button
            key={n}
            variant={selected === n ? 'primary' : 'secondary'}
            className="shopping-amounts__btn"
            aria-pressed={selected === n}
            onClick={() => onPick(n, remember)}
          >
            {n}
          </Button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (customAmount) onPick(customAmount, remember)
        }}
      >
        <TextInput
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Andet antal, fx 500 g"
          aria-label="Andet antal"
          inputMode="text"
          enterKeyHint="done"
          maxLength={40}
        />
        <Button type="submit" variant={customAmount ? 'primary' : 'secondary'} disabled={!customAmount}>
          Vælg
        </Button>
      </form>
      <Toggle
        label="Husk antal"
        hint={
          remember
            ? savedDefault
              ? `Tilføjes som ${savedDefault} uden at spørge. Slå fra for at blive spurgt igen.`
              : 'Næste gang tilføjes varen med det antal, du vælger nu.'
            : 'Du bliver spurgt hver gang.'
        }
        checked={remember}
        onChange={(on) => {
          setRemember(on)
          if (!on && savedDefault !== null) onForgetDefault()
        }}
      />
    </Sheet>
  )
}
