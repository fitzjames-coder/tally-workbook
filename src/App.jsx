import { useCallback, useEffect, useState } from 'react'
import { useLang } from './lib/i18n'
import { useAuth } from './AuthGate'
import LangStrip from './components/LangStrip'
import { IconLock, IconPlus } from './components/Icons'
import About from './About'
import KitList from './KitList'

export default function App() {
  const { t } = useLang()
  const { logOut } = useAuth()
  const [view, setView] = useState('home') // home | about
  const [askLock, setAskLock] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const closeNew = useCallback(() => setShowNew(false), [])

  // Escape closes the lock check, the same as Cancel.
  useEffect(() => {
    if (!askLock) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setAskLock(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [askLock])

  if (view === 'about') return <About onBack={() => setView('home')} />

  return (
    <div className="app">
      <LangStrip onAbout={() => setView('about')} />
      <header className="bar">
        <h1 className="bar__title">TALLY Workbook</h1>
        <button type="button" className="bar__icon" onClick={() => setAskLock(true)} aria-label={t('lock')}><IconLock size={20} /></button>
        <button type="button" className="bar__new" onClick={() => setShowNew(true)}><IconPlus size={16} /> {t('newKit')}</button>
      </header>
      <main className="body">
        <KitList showNew={showNew} onCloseNew={closeNew} />
      </main>
      {askLock && (
        <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) setAskLock(false) }}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="lock-title">
            <p className="sheet__title" id="lock-title">{t('lockTitle')}</p>
            <p className="sheet__body">{t('lockBody')}</p>
            <div className="sheet__row">
              <button type="button" className="btn btn--cream" autoFocus onClick={() => setAskLock(false)}>{t('cancel')}</button>
              <button type="button" className="btn btn--amber" onClick={logOut}>{t('lock')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
