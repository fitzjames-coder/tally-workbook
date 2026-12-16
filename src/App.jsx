import { useEffect, useState } from 'react'
import { useLang } from './lib/i18n'
import { useAuth } from './AuthGate'
import { useKits } from './KitsContext'
import LangStrip from './components/LangStrip'
import { IconLock, IconPlus } from './components/Icons'
import About from './About'
import KitList from './KitList'
import KitView from './KitView'
import NewKit from './NewKit'

export default function App() {
  const { t } = useLang()
  const { logOut } = useAuth()
  const { kits, clearNotice } = useKits()
  const [openId, setOpenId] = useState(null) // the kit that is open, or null for the list
  const [about, setAbout] = useState(false)  // About lies over whatever is underneath
  const [tab, setTab] = useState('active')
  const [askLock, setAskLock] = useState(false)
  const [showNew, setShowNew] = useState(false) // the New kit screen

  // Escape closes the lock check, the same as Cancel.
  useEffect(() => {
    if (!askLock) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setAskLock(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [askLock])

  // A kit that is gone (deleted on another device) falls back to the list.
  const kit = openId ? kits.find(k => k.id === openId) : null
  useEffect(() => {
    if (openId && !kit) setOpenId(null)
  }, [openId, kit])

  if (about) return <About onBack={() => setAbout(false)} />

  if (kit) {
    return <KitView kit={kit} onAbout={() => setAbout(true)} onBack={() => { clearNotice(); setOpenId(null); window.scrollTo(0, 0) }} />
  }

  if (showNew) {
    return (
      <NewKit onAbout={() => setAbout(true)}
        onBack={() => { clearNotice(); setShowNew(false); window.scrollTo(0, 0) }}
        onDone={() => { setShowNew(false); setTab('active'); window.scrollTo(0, 0) }} />
    )
  }

  return (
    <div className="app">
      <LangStrip onAbout={() => setAbout(true)} />
      <header className="bar">
        <h1 className="bar__title">TALLY Workbook</h1>
        <button type="button" className="bar__icon" onClick={() => setAskLock(true)} aria-label={t('lock')}><IconLock size={20} /></button>
        <button type="button" className="bar__new" onClick={() => { clearNotice(); setShowNew(true); window.scrollTo(0, 0) }}><IconPlus size={16} /> {t('newKit')}</button>
      </header>
      <main className="body">
        <KitList tab={tab} onTab={setTab} onOpen={(k) => { clearNotice(); setOpenId(k.id) }} />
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
