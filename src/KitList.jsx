import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from './lib/i18n'
import { LISTS, addSampleKit, deleteKit, loadKits, moveKit, progressOf, rememberKits } from './lib/kits'
import { SAMPLE_SOURCE } from './lib/sampleKit'
import { IconArchive, IconPin, IconRestore, IconTrash } from './components/Icons'

const TAB_LABEL = { active: 'tabActive', pinned: 'tabPinned', archived: 'tabArchived' }

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function KitCard({ kit, busy, onMove, onAskDelete }) {
  const { lang, t } = useLang()
  const p = progressOf(kit)
  const status = p.finished ? t('allDone') : p.started ? t('stepOf', { n: p.current, m: p.phases }) : t('notStarted')
  const source = kit.source === SAMPLE_SOURCE ? t('sourceSample') : kit.source ? t('fromSource', { source: kit.source }) : null
  const when = new Date(kit.updated_at)
  const updated = sameDay(when, new Date())
    ? t('updatedToday')
    : t('updatedOn', { date: when.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB') })
  const meta = [status, source, updated].filter(Boolean).join(' · ')

  return (
    <article className="kit">
      <div className="kit__head">
        <h2 className="kit__title">{kit.title}</h2>
        <span className={'pill ' + (p.started ? 'pill--amber' : 'pill--grey')}>v{kit.kit_version}</span>
      </div>
      <p className="kit__meta">{meta}</p>
      {p.total > 0 && (
        <>
          <div className="kit__bar" role="progressbar" aria-label={t('checksDone', { n: p.done, m: p.total })} aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.done}>
            <span style={{ width: Math.round((p.done / p.total) * 100) + '%' }} />
          </div>
          <p className="kit__checks">{t('checksDone', { n: p.done, m: p.total })}</p>
        </>
      )}
      <div className="kit__acts">
        {kit.list === 'active' && <button type="button" className="act" disabled={busy} onClick={() => onMove(kit, 'pinned')}><IconPin size={16} /> {t('pin')}</button>}
        {kit.list === 'pinned' && <button type="button" className="act" disabled={busy} onClick={() => onMove(kit, 'active')}><IconPin size={16} /> {t('unpin')}</button>}
        {kit.list !== 'archived' && <button type="button" className="act" disabled={busy} onClick={() => onMove(kit, 'archived')}><IconArchive size={16} /> {t('archive')}</button>}
        {kit.list === 'archived' && <button type="button" className="act" disabled={busy} onClick={() => onMove(kit, 'active')}><IconRestore size={16} /> {t('restore')}</button>}
        <button type="button" className="act act--red" disabled={busy} onClick={() => onAskDelete(kit)}><IconTrash size={16} /> {t('del')}</button>
      </div>
    </article>
  )
}

export default function KitList({ showNew, onCloseNew }) {
  const { t } = useLang()
  const [kits, setKits] = useState([])
  const [state, setState] = useState('loading') // loading | ready | error
  const [saved, setSaved] = useState(false)     // true: list comes from this device, no connection
  const [tab, setTab] = useState('active')
  const [busyId, setBusyId] = useState(null)
  const [notice, setNotice] = useState(null)    // a key of the strings table
  const [askDelete, setAskDelete] = useState(null)
  const latest = useRef([])  // the list as it stands now, for work that finishes later
  const loadNo = useRef(0)   // only the newest load may fill the list

  const show = useCallback((next) => { latest.current = next; setKits(next) }, [])

  // quiet: re-read without swapping the list for "Loading…", and keep what
  // is on screen if the re-read fails. Never rejects.
  const load = useCallback(async (quiet = false) => {
    const mine = ++loadNo.current
    if (!quiet) { setState('loading'); setNotice(null) }
    try {
      const { kits: list, saved: fromDevice } = await loadKits()
      if (loadNo.current !== mine) return
      show(list)
      setSaved(fromDevice)
      setState('ready')
    } catch {
      if (loadNo.current === mine && !quiet) setState('error')
    }
  }, [show])

  useEffect(() => {
    load()
    return () => { loadNo.current += 1 } // a load still on its way is dropped
  }, [load])

  // While the saved copy is on screen, look again by itself as soon as the
  // connection is back or the app returns to the front.
  useEffect(() => {
    if (!saved) return undefined
    const again = () => { if (document.visibilityState === 'visible') load(true) }
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.removeEventListener('online', again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [saved, load])

  // Escape closes whichever check or sheet is open, the same as Cancel.
  const sheetOpen = showNew || askDelete !== null
  useEffect(() => {
    if (!sheetOpen) return undefined
    const onKey = (e) => { if (e.key === 'Escape') { setAskDelete(null); onCloseNew() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheetOpen, onCloseNew])

  // One change at a time: every action is switched off until this settles.
  async function act(id, work, change) {
    setNotice(null)
    setBusyId(id)
    try {
      const result = await work()
      const next = change(latest.current, result)
      show(next)
      rememberKits(next)
      return true
    } catch {
      setNotice('errSave')
      await load(true) // show what the server really holds
      return false
    } finally {
      setBusyId(null)
    }
  }

  const move = (kit, list) =>
    act(kit.id, () => moveKit(kit.id, list), (all) => all.map(k => (k.id === kit.id ? { ...k, list } : k)))

  async function confirmDelete() {
    const kit = askDelete
    setAskDelete(null)
    await act(kit.id, () => deleteKit(kit.id), (all) => all.filter(k => k.id !== kit.id))
  }

  async function addSample() {
    const ok = await act('new', () => addSampleKit(), (all, row) => [row, ...all])
    if (ok) setTab('active')
    onCloseNew()
  }

  const count = (list) => kits.filter(k => k.list === list).length
  const shown = kits.filter(k => k.list === tab)
  const haveSample = kits.some(k => k.source === SAMPLE_SOURCE)
  const locked = saved || busyId !== null // no changes while offline or while one is being saved

  return (
    <>
      {saved && state === 'ready' && <p className="note" role="status">{t('offlineSaved')} <button type="button" className="note__btn" onClick={() => load()}>{t('retry')}</button></p>}
      {notice && <p className="note note--red" role="alert">{t(notice)}</p>}

      <div className="tabs">
        {LISTS.map(list => (
          <button key={list} type="button" aria-pressed={tab === list}
            className={'tab' + (tab === list ? ' is-on' : '')} onClick={() => setTab(list)}>
            {t(TAB_LABEL[list])} {count(list)}
          </button>
        ))}
      </div>

      {state === 'loading' && <p className="hint">{t('loading')}</p>}
      {state === 'error' && (
        <div className="card">
          <p className="card__meta" role="alert">{t('errLoad')}</p>
          <button type="button" className="btn btn--line" style={{ marginTop: 10 }} onClick={() => load()}>{t('retry')}</button>
        </div>
      )}
      {state === 'ready' && kits.length === 0 && (
        <div className="card">
          <p className="card__title">{t('homeEmptyTitle')}</p>
          <p className="card__meta">{t('homeEmptyBody')}</p>
        </div>
      )}
      {state === 'ready' && kits.length > 0 && shown.length === 0 && <p className="hint">{t('listEmpty')}</p>}
      {state === 'ready' && shown.map(kit => (
        <KitCard key={kit.id} kit={kit} busy={locked} onMove={move} onAskDelete={setAskDelete} />
      ))}

      {askDelete && (
        <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) setAskDelete(null) }}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="delete-title">
            <p className="sheet__title" id="delete-title">{t('deleteTitle')}</p>
            <p className="sheet__body">{t('deleteBody')}</p>
            <div className="sheet__row">
              <button type="button" className="btn btn--cream" autoFocus onClick={() => setAskDelete(null)}>{t('cancel')}</button>
              <button type="button" className="btn btn--red" onClick={confirmDelete}>{t('del')}</button>
            </div>
          </div>
        </div>
      )}

      {showNew && (
        <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) onCloseNew() }}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="new-title">
            <p className="sheet__title" id="new-title">{t('sampleTitle')}</p>
            <p className="sheet__body">{haveSample ? t('sampleHave') : t('sampleBody')}</p>
            <div className="sheet__row">
              <button type="button" className="btn btn--cream" autoFocus onClick={onCloseNew}>{haveSample ? t('close') : t('cancel')}</button>
              {!haveSample && <button type="button" className="btn btn--amber" disabled={locked || state !== 'ready'} onClick={addSample}>{t('sampleAdd')}</button>}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
