import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { withTimeout, ONLINE_TIMEOUT_MS } from './lib/withTimeout'
import { supabase } from './lib/supabaseClient'
import { clearStoredLogin, hasStoredLogin } from './lib/session'
import { clearKitCache } from './lib/kits'
import { useLang } from './lib/i18n'
import LoginScreen from './LoginScreen'

// Same approach as TALLY Logbook's AuthGate: a saved login on this device
// keeps the app open while OFFLINE, even with an expired token; it renews
// once online.

const AuthContext = createContext({ logOut: () => {} })
export function useAuth() {
  return useContext(AuthContext)
}

export default function AuthGate({ children }) {
  const { t } = useLang()
  const [state, setState] = useState('checking') // checking | in | out | config
  const locked = useRef(false) // true while a log out is still being tidied up

  useEffect(() => {
    // Unlike Logbook, missing settings never let anyone in.
    if (!supabase) { setState('config'); return }
    let alive = true
    // A hanging token refresh would hold the whole app on its loading
    // screen; after the deadline we trust the stored session.
    withTimeout(supabase.auth.getSession(), ONLINE_TIMEOUT_MS)
      .then(({ data }) => {
        if (!alive || locked.current) return
        if (data?.session) setState('in')
        else if (!navigator.onLine && hasStoredLogin()) setState('in')
        else setState('out')
      })
      .catch(() => { if (alive && !locked.current) setState(hasStoredLogin() ? 'in' : 'out') })
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (session) { if (!locked.current) setState('in') }
      else if (event === 'SIGNED_OUT') { clearKitCache(); setState('out') }
    })
    return () => { alive = false; sub?.subscription?.unsubscribe() }
  }, [])

  // Closes the door at once. Offline with an expired token the library
  // retries for many seconds before it lets go, so the screen does not wait
  // for it. 'local' ends the login on this device only.
  const logOut = useCallback(() => {
    locked.current = true
    clearStoredLogin()
    clearKitCache() // the saved kit list belongs to the account that just left
    setState('out')
    Promise.resolve(supabase?.auth.signOut({ scope: 'local' }))
      .catch(() => {})
      .finally(() => { clearStoredLogin(); locked.current = false })
  }, [])

  const auth = useMemo(() => ({ logOut }), [logOut])

  if (state === 'checking') return <div className="login-page" aria-busy="true" />
  if (state === 'config') return <div className="login-page"><p className="login-page__foot" role="alert">{t('errConfig')}</p></div>
  if (state === 'out') return <LoginScreen />
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>
}
