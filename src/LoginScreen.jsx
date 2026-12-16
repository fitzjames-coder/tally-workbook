import { useState } from 'react'
import { supabase } from './lib/supabaseClient'
import { withTimeout } from './lib/withTimeout'
import { heardFromServer, wakeConnection } from './lib/connection'
import { useLang } from './lib/i18n'
import LangStrip from './components/LangStrip'
import './LoginScreen.css'

const SIGN_IN_TIMEOUT_MS = 15000
const SIGN_IN_TRIES = 3
const SIGN_IN_WAIT_MS = 700

// Which message fits a failed login. Only a refused login is a wrong
// password; no answer at all is a connection matter; anything else the
// server said (too many tries, a fault on its side) is neither.
function reasonFor(err) {
  if (err.status === 400 || err.code === 'invalid_credentials') return 'errWrong'
  if (err.name === 'TimeoutError' || err.name === 'AuthRetryableFetchError' || !err.status) return 'errNetwork'
  return 'errServer'
}

// Settles with null when logged in, otherwise with the error.
// A login is never sent on an untested connection: a harmless read goes
// first (see connection.js). If the login still gets no answer it is sent
// again; being logged in twice by the server does no harm.
async function logIn(email, password) {
  for (let tries = 1; ; tries++) {
    const awake = await wakeConnection()
    let error = null
    try {
      ({ error } = await withTimeout(supabase.auth.signInWithPassword({ email, password }), SIGN_IN_TIMEOUT_MS))
    } catch (err) {
      return err // ran out of time: do not keep the user waiting for more tries
    }
    if (!error) { heardFromServer(); return null }
    const noAnswer = error.status === 0 || error.name === 'AuthRetryableFetchError'
    if (!noAnswer || !awake || tries >= SIGN_IN_TRIES) return error
    await new Promise(resolve => setTimeout(resolve, SIGN_IN_WAIT_MS))
  }
}

// Same approach as TALLY Logbook's LoginScreen, in Workbook's colours.
// There is no "create account" link on purpose.
export default function LoginScreen() {
  const { t } = useLang()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null) // a key of the strings table
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    if (!navigator.onLine) { setError('errOffline'); return }
    setBusy(true)
    try {
      const err = await logIn(email.trim(), password)
      // Only a refused login is a wrong password. Anything else (no answer
      // from the server, a server fault) must not blame what was typed.
      if (err) setError(reasonFor(err))
    } catch {
      setError('errNetwork')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-wrap">
      <LangStrip />
      <main className="login-page">
        <h1 className="login-page__mark">
          <img src="/tally-logo.png" alt="TALLY" width="1200" height="175" />
          <span>Workbook</span>
        </h1>
        <form className="login-card" onSubmit={handleSubmit}>
          <label htmlFor="login-email">{t('email')}</label>
          <input id="login-email" className="login-card__field" type="email" autoComplete="username"
            inputMode="email" autoCapitalize="none" value={email} onChange={e => setEmail(e.target.value)} required />
          <label htmlFor="login-password">{t('password')}</label>
          <input id="login-password" className="login-card__field" type="password" autoComplete="current-password"
            value={password} onChange={e => setPassword(e.target.value)} required />
          {error && <div className="login-card__error" role="alert">{t(error)}</div>}
          <button className="login-card__btn" type="submit" disabled={busy}>{busy ? t('loggingIn') : t('logIn')}</button>
        </form>
        <p className="login-page__foot">{t('staysLoggedIn')}</p>
      </main>
    </div>
  )
}
