import { useState } from 'react'
import { useHome } from '../core/home'
import { hasSecondFactor } from '../core/mfa'
import { Button, Notice, Sheet } from '../ui'
import { MfaSteps } from './MfaSteps'
import { useMfa } from './useMfa'

/**
 * Settings → Sikkerhed → Totrinsbekræftelse: anyone can turn it on. Only an admin can turn it off
 * (Administrér familien), so once it is on this sheet only says so.
 */
export function MfaSheet({ onClose }: { onClose: () => void }) {
  const { session } = useHome()
  const { busy, setup, start, confirm } = useMfa(session?.user.id)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  /** Set right after turning it on, until the stored session catches up. */
  const [enabled, setEnabled] = useState(false)
  const on = enabled || hasSecondFactor(session)
  const steps = on ? null : setup

  const begin = () => {
    setError(null)
    setCode('')
    void start().then((res) => setError('error' in res ? res.error : null))
  }

  const finish = (value: string) => {
    if (!steps || busy || value.length !== 6) return
    setError(null)
    void confirm(value).then((res) => {
      setCode('')
      if ('error' in res) setError(res.error)
      else setEnabled(true)
    })
  }

  const footer = on ? undefined : steps ? (
    <Button variant="primary" wide disabled={busy || code.length !== 6} onClick={() => finish(code)}>
      {busy ? 'Tjekker…' : 'Bekræft'}
    </Button>
  ) : (
    <Button variant="primary" wide disabled={busy} onClick={begin}>
      {busy ? 'Starter…' : 'Slå til'}
    </Button>
  )

  return (
    <Sheet title="Totrinsbekræftelse" onClose={onClose} locked={busy} footer={footer}>
      {on ? (
        <Notice title="Slået til">
          Når du logger ind på en ny telefon, skal du også taste koden fra Adgangskoder. Kun en administrator kan slå det fra.
        </Notice>
      ) : steps ? (
        <MfaSteps setup={steps} busy={busy} code={code} onCode={setCode} onSubmit={finish} onRestart={begin} onError={setError} />
      ) : (
        <div className="app-mfa">
          <p>Ud over adgangskoden skal du taste en 6-cifret kode, når du logger ind på en ny telefon. iPhonens Adgangskoder laver koden.</p>
          <p className="muted small">
            Når det først er slået til, kan kun en administrator slå det fra igen. Dine andre telefoner bliver logget ud.
          </p>
        </div>
      )}
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </Sheet>
  )
}
