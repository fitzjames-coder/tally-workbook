import { useCallback, useEffect, useState } from 'react'
import { useLang } from './lib/i18n'
import { useAuth } from './AuthGate'
import { useKits } from './KitsContext'
import LangStrip from './components/LangStrip'
import { IconLock, IconPlus } from './components/Icons'
import About from './About'
import KitList from './KitList'
import KitView from './KitView'
import NewKit from './NewKit'
import RoadmapView from './RoadmapView'
import { IdeaView, NewIdea } from './Ideas'
import { isIdea } from './lib/ideaFormat'
import { isRoadmap } from './lib/roadmapFormat'

export default function App() {
  const { t } = useLang()
  const { logOut } = useAuth()
  const { kits, clearNotice } = useKits()
  const [openId, setOpenId] = useState(null) // the kit that is open, or null for the list
  const [fresh, setFresh] = useState(false)  // that kit was just updated
  const [roadUpdate, setRoadUpdate] = useState(false) // open the roadmap with its Update sheet
  const [about, setAbout] = useState(false)  // About lies over whatever is underneath
  const [tab, setTab] = useState('active')
  const [side, setSide] = useState('maps')   // the Roadmap tab's two sides: maps | ideas (Step 16)
  const [drawer, setDrawer] = useState(false) // rejected ideas: closed until tapped
  const ideas = tab === 'roadmap' && side === 'ideas'
  const [askLock, setAskLock] = useState(false)
  const [showNew, setShowNew] = useState(false) // the New kit screen
  const leaveNew = useCallback(() => { clearNotice(); setShowNew(false); window.scrollTo(0, 0) }, [clearNotice])
  // An updated kit opens straight away, so its changes are seen (4e).
  const doneNew = useCallback((updatedId, kind) => {
    setShowNew(false)
    if (typeof updatedId === 'string') { setFresh(true); setOpenId(updatedId) }
    else { setTab(kind === 'roadmap' || kind === 'idea' ? 'roadmap' : 'active'); if (kind === 'roadmap') setSide('maps'); window.scrollTo(0, 0) }
  }, [])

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

  // New kit stays in place underneath About, so a kit that was just read
  // is still there on the way back.
  if (showNew && !kit) {
    return (
      <>
        {about && <About onBack={() => setAbout(false)} />}
        <div hidden={about}>
          {ideas ? <NewIdea onAbout={() => setAbout(true)} onBack={leaveNew} onDone={doneNew} />
            : <NewKit roadmap={tab === 'roadmap'} onAbout={() => setAbout(true)} onBack={leaveNew} onDone={doneNew} />}
        </div>
      </>
    )
  }

  if (about) return <About onBack={() => setAbout(false)} />

  if (kit && isIdea(kit)) {
    return <IdeaView key={kit.id} idea={kit} onAbout={() => setAbout(true)} onBack={() => { clearNotice(); setFresh(false); setOpenId(null); window.scrollTo(0, 0) }} />
  }

  if (kit && isRoadmap(kit)) {
    return <RoadmapView key={kit.id} kit={kit} startUpdate={roadUpdate} onUpdateShown={() => setRoadUpdate(false)} onAbout={() => setAbout(true)} onBack={() => { clearNotice(); setFresh(false); setRoadUpdate(false); setOpenId(null); window.scrollTo(0, 0) }} />
  }

  if (kit) {
    return <KitView key={kit.id} kit={kit} fromUpdate={fresh} onAbout={() => setAbout(true)} onBack={() => { clearNotice(); setFresh(false); setOpenId(null); window.scrollTo(0, 0) }} />
  }

  return (
    <div className="app">
      <LangStrip onAbout={() => setAbout(true)} />
      <header className="bar">
        <h1 className="bar__title">TALLY Workbook</h1>
        <button type="button" className="bar__icon" onClick={() => setAskLock(true)} aria-label={t('lock')}><IconLock size={20} /></button>
        <button type="button" className="bar__new" onClick={() => { clearNotice(); setShowNew(true); window.scrollTo(0, 0) }}><IconPlus size={16} /> {ideas ? t('newIdea') : tab === 'roadmap' ? t('newRoadmap') : t('newKit')}</button>
      </header>
      <main className="body">
        <KitList tab={tab} onTab={(next) => { setDrawer(false); setTab(next) }} side={side} onSide={(next) => { setDrawer(false); setSide(next) }} drawer={drawer} onDrawer={setDrawer} onOpen={(k) => { clearNotice(); setFresh(false); setRoadUpdate(false); setOpenId(k.id) }}
          onUpdate={(k) => { clearNotice(); setFresh(false); setRoadUpdate(true); setOpenId(k.id) }} />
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
