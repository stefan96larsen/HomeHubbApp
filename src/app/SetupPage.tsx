import { useState } from 'react'
import { useHome } from '../core/home'
import { Button, Notice } from '../ui'
import { MfaSteps } from './MfaSteps'
import { useMfa } from './useMfa'

/**
 * Shown instead of the app when an admin requires two-step login and this person hasn't set it up yet.
 * When the first code is accepted the session has a verified factor and the app opens by itself.
 * Offline it can't be done, so the person may go on to the app (its offline copy) and set it up later.
 */
export function SetupPage({ onLater }: { onLater: () => void }) {
  const { session, signOut } = useHome()
  const { busy, setup, start, confirm } = useMfa(session?.user.id)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)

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
    })
  }

  return (
    <main className="app-login">
      <img src="/icons/icon-192.png" alt="" width={96} height={96} className="app-login__logo" />
      <h1>Totrinsbekræftelse</h1>
      <p className="muted">Din administrator har slået det til for din konto. Det tager et minut at sætte op.</p>
      <div className="app-login__form">
        {setup ? (
          <>
            <MfaSteps setup={setup} busy={busy} code={code} onCode={setCode} onSubmit={finish} onRestart={begin} onError={setError} />
            <Button variant="primary" wide disabled={busy || code.length !== 6} onClick={() => finish(code)}>
              {busy ? 'Tjekker…' : 'Bekræft'}
            </Button>
          </>
        ) : (
          <Button variant="primary" wide disabled={busy} onClick={begin}>
            {busy ? 'Starter…' : 'Kom i gang'}
          </Button>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      {!navigator.onLine && (
        <>
          <Notice mood="glad" title="Du er offline">
            Opsætningen kræver internet. Du kan bruge appen nu og sætte det op senere.
          </Notice>
          <Button wide onClick={onLater}>
            Fortsæt for nu
          </Button>
        </>
      )}
      <p className="muted small">Logget ind som {session?.user.email}</p>
      <Button variant="ghost" onClick={() => void signOut().then(setError)}>
        Log ud
      </Button>
    </main>
  )
}
