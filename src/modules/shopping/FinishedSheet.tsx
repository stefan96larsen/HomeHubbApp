import { CelebrationSheet } from '../../ui'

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
    <CelebrationSheet
      title="Alt er i kurven"
      heading={`Godt gået${name ? `, ${name}` : ''}`}
      actionLabel="Ryd købte"
      onAction={onClear}
      onClose={onClose}
    >
      {count} {count === 1 ? 'vare' : 'varer'} klaret. Ryd de købte, så listen er klar til næste tur.
    </CelebrationSheet>
  )
}
