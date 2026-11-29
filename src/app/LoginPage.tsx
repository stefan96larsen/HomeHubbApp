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
      <h1>HomeHubb</h1>
      <p className="muted">Our family&apos;s shopping list</p>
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
          label="Email"
          type="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {error && <p className="error">{error}</p>}
        <Button type="submit" variant="primary" wide disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="muted small">Ask whoever set up HomeHubb to create an account for you.</p>
    </main>
  )
}
