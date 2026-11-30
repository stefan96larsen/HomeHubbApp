import { useState } from 'react'
import { useHome } from '../core/home'
import { Button, Field } from '../ui'

export function LoginPage() {
  const { signIn } = useHome()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <main className="app-login">
      <img src="/icons/icon-192.png" alt="" width={96} height={96} className="app-login__logo" />
      <h1>Velkommen hjem</h1>
      <p className="muted">Homie holder styr på familiens indkøb</p>
      <form
        className="app-login__form"
        onSubmit={(e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          void signIn(email, password).then((err) => {
            setBusy(false)
            setError(err)
          })
        }}
      >
        <Field
          label="E-mail"
          type="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <Field
          label="Adgangskode"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {error && <p className="error">{error}</p>}
        <Button type="submit" variant="primary" wide disabled={busy}>
          {busy ? 'Logger ind…' : 'Log ind'}
        </Button>
      </form>
      <p className="muted small">Bed den, der har sat Homie op, om at oprette en konto til dig.</p>
    </main>
  )
}
