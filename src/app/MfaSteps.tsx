import { useState } from 'react'
import { Button, Field } from '../ui'
import type { MfaSetup } from './useMfa'

/**
 * The two set-up steps (add the code to Passwords, type the first code), shared by Settings and the set-up screen
 * an admin can require. The first code submits itself at 6 digits.
 */
export function MfaSteps({
  setup,
  busy,
  code,
  onCode,
  onSubmit,
  onRestart,
  onError,
}: {
  setup: MfaSetup
  busy: boolean
  code: string
  onCode: (code: string) => void
  onSubmit: (code: string) => void
  onRestart: () => void
  onError: (message: string) => void
}) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="app-mfa">
      <p>
        <b>1.</b> Læg koden i iPhonens Adgangskoder. Vælg din Homie-adgangskode, hvis den spørger, så udfylder iPhonen koden af sig selv.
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
            () => onError('Kunne ikke kopiere. Skriv nøglen af: ' + setup.secret),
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
          onCode(digits)
          if (digits.length === 6) onSubmit(digits)
        }}
      />
      <Button variant="ghost" size="sm" disabled={busy} onClick={onRestart}>
        Start forfra
      </Button>
      <p className="muted small">Passer koden ikke, så tryk Start forfra og tilføj den til Adgangskoder igen.</p>
    </div>
  )
}
