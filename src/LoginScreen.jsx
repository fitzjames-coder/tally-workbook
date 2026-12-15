import { useState } from 'react'
import { supabase } from './lib/supabaseClient'
import { withTimeout } from './lib/withTimeout'
import { useLang } from './lib/i18n'
import LangStrip from './components/LangStrip'
import './LoginScreen.css'

const SIGN_IN_TIMEOUT_MS = 15000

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
      const { error: err } = await withTimeout(
        supabase.auth.signInWithPassword({ email: email.trim(), password }),
        SIGN_IN_TIMEOUT_MS
      )
      // Only a refused login is a wrong password. Anything else (no route
      // to the server, a server fault) must not blame what was typed.
      if (err) setError(err.status === 400 || err.code === 'invalid_credentials' ? 'errWrong' : 'errNetwork')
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
