import { Button, Sheet, Toaster } from '../../ui'

/** "Alt er i kurven": shown once on the phone that ticked the last item (with confetti over the screen). */
export function FinishedSheet({
  name,
  count,
  onClear,
  onClose,
}: {
  name: string | null
  count: number
  onClear: () => void
  onClose: () => void
}) {
  return (
    <Sheet
      title="Alt er i kurven"
      onClose={onClose}
      closeLabel="Ikke nu"
      footer={
        <Button variant="primary" wide onClick={onClear}>
          Ryd købte
        </Button>
      }
    >
      <div className="shopping-finished">
        <Toaster mode="pop" />
        <p className="shopping-finished__title">Godt gået{name ? `, ${name}` : ''}</p>
        <p className="muted">
          {count} {count === 1 ? 'vare' : 'varer'} klaret. Ryd de købte, så listen er klar til næste tur.
        </p>
      </div>
    </Sheet>
  )
}
