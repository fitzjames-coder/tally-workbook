import { useEffect, useState } from 'react'
import { useLang } from './lib/i18n'
import { useKits } from './KitsContext'
import { LISTS, progressOf } from './lib/kits'
import { SAMPLE_SOURCE } from './lib/sampleKit'
import { IconArchive, IconPin, IconRestore, IconTrash } from './components/Icons'

const TAB_LABEL = { active: 'tabActive', pinned: 'tabPinned', archived: 'tabArchived' }

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function KitCard({ kit, busy, onOpen, onMove, onAskDelete }) {
  const { lang, t } = useLang()
  const p = progressOf(kit)
  const status = p.finished ? t('allDone') : p.started ? t('stepOf', { n: p.current, m: p.phases }) : t('notStarted')
  const source = kit.source === SAMPLE_SOURCE ? t('sourceSample') : kit.source ? t('fromSource', { source: kit.source }) : null
  const when = new Date(kit.updated_at)
  const updated = sameDay(when, new Date())
    ? t('updatedToday')
    : t('updatedOn', { date: when.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB') })
  const meta = [status, source, updated].filter(Boolean).join(' · ')
  const checks = t('checksDone', { n: p.done, m: p.total })

  return (
    <article className="kit">
      {/* The upper part of the card opens the kit. */}
      <button type="button" className="kit__open" onClick={() => onOpen(kit)}>
        <span className="kit__head">
          <span className="kit__title">{kit.title}</span>
          <span className={'pill ' + (p.started ? 'pill--amber' : 'pill--grey')}>v{kit.kit_version}</span>
        </span>
        <span className="kit__meta">{meta}</span>
        {p.total > 0 && (
          <>
            <span className="kit__bar" aria-hidden="true">
              <span style={{ width: Math.round((p.done / p.total) * 100) + '%' }} />
            </span>
            <span className="kit__checks">{checks}</span>
          </>
        )}
      </button>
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

export default function KitList({ tab, onTab, onOpen, showNew, onCloseNew }) {
  const { t } = useLang()
  const { kits, state, saved, busyId, notice, load, move, remove, addSample } = useKits()
  const [askDelete, setAskDelete] = useState(null)

  // Escape closes whichever check or sheet is open, the same as Cancel.
  const sheetOpen = showNew || askDelete !== null
  useEffect(() => {
    if (!sheetOpen) return undefined
    const onKey = (e) => { if (e.key === 'Escape') { setAskDelete(null); onCloseNew() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheetOpen, onCloseNew])

  function confirmDelete() {
    const kit = askDelete
    setAskDelete(null)
    remove(kit)
  }

  async function onAddSample() {
    const ok = await addSample()
    if (ok) onTab('active')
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
            className={'tab' + (tab === list ? ' is-on' : '')} onClick={() => onTab(list)}>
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
        <KitCard key={kit.id} kit={kit} busy={locked} onOpen={onOpen} onMove={move} onAskDelete={setAskDelete} />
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
              {!haveSample && <button type="button" className="btn btn--amber" disabled={locked || state !== 'ready'} onClick={onAddSample}>{t('sampleAdd')}</button>}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
