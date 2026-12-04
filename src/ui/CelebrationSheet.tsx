import type { ReactNode } from 'react'
import { Button } from './Button'
import { Sheet } from './Sheet'
import { Toaster } from './Toaster'

/**
 * A finished list: the toast jumps out of the toaster cheering, a big "Godt gået" and one action (clear what's done).
 * Shown once, on the phone that ticked the last thing; pair it with `celebrate()` for confetti over the screen.
 */
export function CelebrationSheet({
  title,
  heading,
  children,
  actionLabel,
  onAction,
  onClose,
}: {
  /** The sheet's title ("Alt er i kurven"). */
  title: string
  /** The big line ("Godt gået, Mor"). */
  heading: string
  /** A short muted line below it. */
  children: ReactNode
  actionLabel: string
  onAction: () => void
  onClose: () => void
}) {
  return (
    <Sheet
      title={title}
      onClose={onClose}
      closeLabel="Ikke nu"
      footer={
        <Button variant="primary" wide onClick={onAction}>
          {actionLabel}
        </Button>
      }
    >
      <div className="ui-celebration">
        <Toaster mode="pop" />
        <p className="ui-celebration__title">{heading}</p>
        <p className="muted">{children}</p>
      </div>
    </Sheet>
  )
}
