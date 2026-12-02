import { useState } from 'react'
import { useHome } from '../core/home'
import { Button, Field } from '../ui'

/**
 * Second login step for people with two-step login on: the 6-digit code from the iPhone's
 * Passwords app. iOS offers the code above the keyboard; it submits itself at 6 digits.
 */
export function CodePage() {
  const { verifyCode, signOut, session } = useHome()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = (value: string) => {
    if (busy || value.length !== 6) return
    setBusy(true)
    setError(null)
    void verifyCode(value).then((err) => {
      setBusy(false)
      setError(err)
      if (err) setCode('')
    })
  }

  return (
    <main className="app-login">
      <img src="/icons/icon-192.png" alt="" width={96} height={96} className="app-login__logo" />
      <h1>Indtast kode</h1>
      <p className="muted">Tryk på koden over tastaturet, eller hent den i appen Adgangskoder.</p>
      <form
        className="app-login__form"
        onSubmit={(e) => {
          e.preventDefault()
          submit(code)
        }}
      >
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
            if (digits.length === 6) submit(digits)
          }}
          required
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" wide disabled={busy || code.length !== 6}>
          {busy ? 'Tjekker…' : 'Log ind'}
        </Button>
      </form>
      <p className="muted small">Logget ind som {session?.user.email}</p>
      <Button variant="ghost" onClick={() => void signOut().then(setError)}>
        Log ud
      </Button>
    </main>
  )
}
