import { useState } from 'react'
import { useHome } from '../core/home'
import { hasSecondFactor } from '../core/mfa'
import { Button, Field, Notice, Sheet } from '../ui'
import { useMfa } from './useMfa'

/**
 * Settings → Totrinsbekræftelse. On iPhone the code lives in the built-in Passwords app:
 * "Tilføj til Adgangskoder" opens it with the otpauth link, and iOS then fills the code in at login.
 */
export function MfaSheet({ onClose }: { onClose: () => void }) {
  const { session } = useHome()
  const { busy, setup: saved, start, confirm, turnOff } = useMfa(session?.user.id)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  /** Set right after turning on/off, until the stored session catches up. */
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const on = enabled ?? hasSecondFactor(session)
  const setup = on ? null : saved

  const begin = () => {
    setError(null)
    setCode('')
    void start().then((res) => setError('error' in res ? res.error : null))
  }

  const finish = (value: string) => {
    if (!setup || busy || value.length !== 6) return
    setError(null)
    void confirm(value).then((res) => {
      setCode('')
      if ('error' in res) setError(res.error)
      else setEnabled(true)
    })
  }

  let footer
  if (on)
    footer = (
      <Button
        variant="danger"
        wide
        disabled={busy}
        onClick={() => {
          if (!window.confirm('Slå totrinsbekræftelse fra? Så er adgangskoden nok til at logge ind.')) return
          setError(null)
          void turnOff().then((res) => {
            if ('error' in res) setError(res.error)
            else setEnabled(false)
          })
        }}
      >
        {busy ? 'Slår fra…' : 'Slå fra'}
      </Button>
    )
  else if (setup)
    footer = (
      <Button variant="primary" wide disabled={busy || code.length !== 6} onClick={() => finish(code)}>
        {busy ? 'Tjekker…' : 'Bekræft'}
      </Button>
    )
  else
    footer = (
      <Button variant="primary" wide disabled={busy} onClick={begin}>
        {busy ? 'Starter…' : 'Slå til'}
      </Button>
    )

  return (
    <Sheet title="Totrinsbekræftelse" onClose={onClose} locked={busy} footer={footer}>
      {on ? (
        <Notice title="Slået til">Når du logger ind på en ny telefon, skal du også taste koden fra Adgangskoder.</Notice>
      ) : setup ? (
        <div className="app-mfa">
          <p>
            <b>1.</b> Læg koden i iPhonens Adgangskoder. Vælg din Homie-adgangskode, hvis den spørger, så udfylder iPhonen koden af sig
            selv.
          </p>
          <Button wide onClick={() => window.location.assign(setup.uri)}>
            Tilføj til Adgangskoder
          </Button>
          <p className="muted small">Bruger du en anden app, så scan koden eller kopiér nøglen.</p>
          <div className="app-mfa__qr">
            <img src={setup.qr} alt="QR-kode til totrinsbekræftelse" width={160} height={160} />
          </div>
          <Button
            size="sm"
            onClick={() =>
              void navigator.clipboard.writeText(setup.secret).then(
                () => setCopied(true),
                () => setError('Kunne ikke kopiere. Skriv nøglen af: ' + setup.secret),
              )
            }
          >
            {copied ? 'Kopieret' : 'Kopiér nøgle'}
          </Button>
          <p>
            <b>2.</b> Skriv den 6-cifrede kode, som Adgangskoder viser.
          </p>
          <Field
            label="Kode"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 6)
              setCode(digits)
              if (digits.length === 6) finish(digits)
            }}
          />
          <Button variant="ghost" size="sm" disabled={busy} onClick={begin}>
            Start forfra
          </Button>
          <p className="muted small">Passer koden ikke, så tryk Start forfra og tilføj den til Adgangskoder igen.</p>
        </div>
      ) : (
        <div className="app-mfa">
          <p>Ud over adgangskoden skal du taste en 6-cifret kode, når du logger ind på en ny telefon. iPhonens Adgangskoder laver koden.</p>
          <p className="muted small">
            Dine andre telefoner bliver logget ud, når du slår det til. Kun du kan se denne indstilling, mens vi tester.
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
