import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLang } from './lib/i18n'
import { useKits } from './KitsContext'
import { GROUP_MAX } from './lib/kitShape'
import { LISTS, groupName, progressOf, sameGroupAs } from './lib/kits'
import { SAMPLE_SOURCE } from './lib/sampleKit'
import { IconArchive, IconFolder, IconPin, IconPlus, IconRestore, IconSort, IconTrash } from './components/Icons'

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

function KitCard({ kit, busy, onOpen, onMove, onGroup, onAskDelete }) {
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
        {/* The group pill shares the bottom row, so the card keeps its height. */}
        {kit.group_name
          ? <button type="button" className="gpill" disabled={busy} onClick={() => onGroup(kit)} aria-label={t('groupPillAria', { name: kit.group_name })}><IconFolder size={14} /> <span className="gpill__name">{kit.group_name}</span></button>
          : <button type="button" className="gpill gpill--add" disabled={busy} onClick={() => onGroup(kit)} aria-label={t('groupAddAria')}><IconPlus size={14} /> <span className="gpill__name">{t('group')}</span></button>}
        {kit.list === 'active' && <button type="button" className="act" disabled={busy} onClick={() => onMove(kit, 'pinned')}><IconPin size={16} /> {t('pin')}</button>}
        {kit.list === 'pinned' && <button type="button" className="act" disabled={busy} onClick={() => onMove(kit, 'active')}><IconPin size={16} /> {t('unpin')}</button>}
        {kit.list !== 'archived' && <button type="button" className="act" disabled={busy} onClick={() => onMove(kit, 'archived')}><IconArchive size={16} /> {t('archive')}</button>}
        {kit.list === 'archived' && <button type="button" className="act" disabled={busy} onClick={() => onMove(kit, 'active')}><IconRestore size={16} /> {t('restore')}</button>}
        <button type="button" className="act act--red" disabled={busy} onClick={() => onAskDelete(kit)}><IconTrash size={16} /> {t('del')}</button>
      </div>
    </article>
  )
}

// The "Move to a group" box: pick one of your groups, no group, or type a
// new one (brief L24, Screen 8). A group with no kits left is gone by
// itself, because a group is only the name its kits carry.
function GroupSheet({ kit, names, onSave, onClose }) {
  const { t } = useLang()
  const [pick, setPick] = useState(kit.group_name || '') // '' is no group; NEW is the box below
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState(false)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function save(e) {
    e?.preventDefault() // Return on the keyboard saves too
    let group = pick === NEW ? groupName(typed) : (pick || null)
    if (pick === NEW && !group) { setProblem(true); return }
    group = sameGroupAs(group, names)
    if (group === (kit.group_name || null)) { onClose(); return }
    onSave(kit, group)
  }

  const choice = (value, label) => (
    <label key={'g-' + value} className="gopt">
      <input type="radio" name="group" checked={pick === value} autoFocus={pick === value}
        onChange={() => { setPick(value); setProblem(false) }} />
      <span>{label}</span>
    </label>
  )
  return (
    <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className="sheet sheet--tall" role="dialog" aria-modal="true" aria-labelledby="group-title" onSubmit={save}>
        <p className="sheet__title" id="group-title">{t('moveTitle')}</p>
        <p className="sheet__body" id="group-kit">{kit.title}</p>
        <div role="radiogroup" aria-labelledby="group-kit">
          {names.map(name => choice(name, name))}
          {choice('', t('noGroup'))}
          {choice(NEW, t('newGroup'))}
        </div>
        <input type="text" className="gname" value={typed} maxLength={GROUP_MAX} placeholder={t('newGroupPh')} aria-label={t('newGroup')}
          onFocus={() => setPick(NEW)} onChange={(e) => { setTyped(e.target.value); setPick(NEW); setProblem(false) }} />
        {problem && <p className="gproblem" role="alert">{t('errGroupName')}</p>}
        <div className="sheet__row">
          <button type="button" className="btn btn--cream" onClick={onClose}>{t('cancel')}</button>
          <button type="submit" className="btn btn--amber">{t('save')}</button>
        </div>
      </form>
    </div>
  )
}
const NEW = '\u0000new' // cannot be a group name: names are cleaned text

export default function KitList({ tab, onTab, onOpen }) {
  const { t } = useLang()
  const { kits, state, saved, busyId, notice, load, move, regroup, remove } = useKits()
  const [askDelete, setAskDelete] = useState(null)
  const [grouping, setGrouping] = useState(null) // the kit whose group is being chosen
  const closeGroup = useCallback(() => setGrouping(null), [])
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

  // Every group you have, in any list, for the "Move to a group" box.
  const names = useMemo(() => [...new Set(kits.map(k => k.group_name).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b)), [kits])
  // The cards of this list under their group's name, in the order of the
  // sort: a group sits where its first kit falls. Kits without a group come
  // last. With no groups at all, the list has no headings.
  const sections = useMemo(() => {
    if (!shown.some(k => k.group_name)) return [{ name: null, kits: shown }]
    const order = []
    const byName = new Map()
    for (const k of shown) {
      const name = k.group_name || null
      if (!byName.has(name)) { byName.set(name, []); if (name) order.push(name) }
      byName.get(name).push(k)
    }
    const out = order.map(name => ({ name, kits: byName.get(name) }))
    if (byName.has(null)) out.push({ name: '', kits: byName.get(null) })
    return out
  }, [shown])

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
      {state === 'ready' && sections.map(sec => (
        <section key={'s-' + (sec.name ?? 'all')} className="gsec" aria-label={sec.name === null ? undefined : (sec.name || t('noGroup'))}>
          {sec.name !== null && (
            <h2 className="ghead"><span>{t(sec.kits.length === 1 ? 'groupOne' : 'groupMany', { name: sec.name || t('noGroup'), n: sec.kits.length })}</span><i aria-hidden="true" /></h2>
          )}
          {sec.kits.map(kit => (
            <KitCard key={kit.id} kit={kit} busy={locked} onOpen={onOpen} onMove={move} onGroup={setGrouping} onAskDelete={setAskDelete} />
          ))}
        </section>
      ))}

      {grouping && (
        <GroupSheet kit={grouping} names={names} onClose={closeGroup}
          onSave={(kit, group) => { setGrouping(null); regroup(kit, group) }} />
      )}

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
