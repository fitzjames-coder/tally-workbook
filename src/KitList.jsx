import { useEffect, useMemo, useState } from 'react'
import { useLang } from './lib/i18n'
import { useKits } from './KitsContext'
import { LISTS, progressOf } from './lib/kits'
import { SAMPLE_SOURCE } from './lib/sampleKit'
import { IconArchive, IconPin, IconRestore, IconSort, IconTrash } from './components/Icons'

const TAB_LABEL = { active: 'tabActive', pinned: 'tabPinned', archived: 'tabArchived' }

// The order of the cards. One button steps through the three, and the
// phone remembers the choice. Sorting never hides a kit.
const SORTS = ['newest', 'least', 'most']
const SORT_LABEL = { newest: 'sortNewest', least: 'sortLeast', most: 'sortMost' }
const SORT_KEY = 'workbook-sort'
let chosenSort = null // the choice made since the app was opened, for a phone that blocks storage
function savedSort() {
  if (chosenSort) return chosenSort
  try {
    const saved = localStorage.getItem(SORT_KEY)
    return SORTS.includes(saved) ? saved : 'newest'
  } catch { return 'newest' }
}
// How much of a kit is done, from 0 to 1.
function shareDone(kit) {
  const p = progressOf(kit)
  return p.total > 0 ? p.done / p.total : 0
}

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
  // The coloured edge says the same as the status words, at a glance:
  // red not started, amber under way, green done.
  const edge = p.finished ? 'done' : p.started ? 'going' : 'new'

  return (
    <article className={'kit kit--' + edge}>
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

export default function KitList({ tab, onTab, onOpen }) {
  const { t } = useLang()
  const { kits, state, saved, busyId, notice, load, move, remove } = useKits()
  const [askDelete, setAskDelete] = useState(null)
  const [sort, setSort] = useState(savedSort)

  // Escape closes the delete check, the same as Cancel.
  const asking = askDelete !== null
  useEffect(() => {
    if (!asking) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setAskDelete(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [asking])

  function confirmDelete() {
    const kit = askDelete
    setAskDelete(null)
    remove(kit)
  }

  const count = (list) => kits.filter(k => k.list === list).length
  // The list arrives newest change first. The other two orders go by how
  // much is done; kits that are equally far keep their newest-first order.
  const shown = useMemo(() => {
    const inTab = kits.filter(k => k.list === tab)
    if (sort === 'newest') return inTab
    const share = new Map(inTab.map(k => [k.id, shareDone(k)]))
    const way = sort === 'least' ? 1 : -1
    return [...inTab].sort((a, b) => way * (share.get(a.id) - share.get(b.id)))
  }, [kits, tab, sort])

  function nextSort() {
    const next = SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length]
    setSort(next)
    chosenSort = next
    try { localStorage.setItem(SORT_KEY, next) } catch { /* storage blocked: the choice lasts until the app closes */ }
  }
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

      {state === 'ready' && kits.length > 0 && (
        <div className="sortrow">
          <button type="button" className="sort" onClick={nextSort} aria-label={t('sortAria', { how: t(SORT_LABEL[sort]) })}>
            <IconSort size={16} /> {t(SORT_LABEL[sort])}
          </button>
        </div>
      )}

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
    </>
  )
}
