import { useEffect, useState } from 'react'
import { supabase } from './lib/supabaseClient'
import { storedEmail } from './lib/session'
import { useLang } from './lib/i18n'
import { useAuth } from './AuthGate'
import LangStrip from './components/LangStrip'
import { IconBack, IconLogout } from './components/Icons'

/* global __APP_VERSION__ */

export default function About({ onBack }) {
  const { lang, setLang, t } = useLang()
  const { logOut } = useAuth()
  // Starts from the saved login, so the address shows offline as well.
  const [email, setEmail] = useState(storedEmail)

  useEffect(() => {
    let alive = true
    supabase?.auth.getSession().then(({ data }) => {
      const fresh = data?.session?.user?.email
      if (alive && fresh) setEmail(fresh)
    }).catch(() => {})
    return () => { alive = false }
  }, [])

  return (
    <div className="app">
      <LangStrip />
      <header className="bar">
        <button type="button" className="bar__icon bar__icon--lead" onClick={onBack} aria-label={t('back')}><IconBack size={22} /></button>
        <h1 className="bar__title">{t('about')}</h1>
      </header>
      <main className="body">
        <div className="arow"><span className="arow__label">{t('appVersion')}</span><span className="arow__value">{__APP_VERSION__}</span></div>
        <div className="arow"><span className="arow__label">{t('signedInAs')}</span><span className="arow__value">{email}</span></div>
        <div className="arow">
          <span className="arow__label">{t('language')}</span>
          <span className="seg">
            <button type="button" className={'seg__btn' + (lang === 'en' ? ' is-on' : '')} aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
            <button type="button" className={'seg__btn' + (lang === 'de' ? ' is-on' : '')} aria-pressed={lang === 'de'} onClick={() => setLang('de')}>Deutsch</button>
          </span>
        </div>
        <button type="button" className="btn btn--line" style={{ marginTop: 14 }} onClick={logOut}><IconLogout /> {t('logOut')}</button>
      </main>
    </div>
  )
}
