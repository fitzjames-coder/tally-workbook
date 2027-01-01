import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from './lib/i18n'
import { useKits } from './KitsContext'
import { GROUP_MAX } from './lib/kitShape'
import { LISTS, groupName, progressOf, sameGroupAs } from './lib/kits'
import { SAMPLE_SOURCE } from './lib/sampleKit'
import { IconArchive, IconCopy, IconEdit, IconFolder, IconLock, IconPin, IconPlus, IconRestore, IconSort, IconTrash } from './components/Icons'
import { isWebPhoto, pictureSrc } from './lib/pictures'
import { rememberedGroups } from './lib/groupMemory'
import { IdeaList } from './Ideas'
import { ideaState, isIdea } from './lib/ideaFormat'
import { isRoadmap, roadmapProgress } from './lib/roadmapFormat'

const TAB_LABEL = { active: 'tabActive', pinned: 'tabPinned', archived: 'tabArchived', roadmap: 'tabRoadmap' }
// The Roadmap tab (Step 9) sits after the three kit lists. Roadmaps never
// show among the kits, and kits never show under Roadmap.
const TABS = [...LISTS, 'roadmap']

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

function RoadmapCard({ kit, busy, onOpen, onUpdate, onMove, onAskDelete }) {
  const { t } = useLang()
  const p = roadmapProgress(kit)
  const meta = [t('roadWord'), 'v' + kit.kit_version, p.finished ? t('roadComplete') : kit.source ? t('fromSource', { source: kit.source }) : null].filter(Boolean).join(' · ')
  return (
    <article className={'road' + (p.finished ? ' road--done' : '') + (kit.list === 'archived' ? ' road--archived' : '')}>
      <button type="button" className="road__open" onClick={() => onOpen(kit)}>
        <span className="road__meta">{meta}</span>
        <span className="road__title">{kit.title}</span>
        <span className="road__pg" aria-hidden="true"><b style={{ width: Math.round(p.share * 100) + '%' }} /></span>
        <span className="road__count">{p.finished ? t('roadAllDone', { b: p.features }) : t('roadFeatureOf', { n: p.current || p.features, m: p.features })} · {t('roadBuildsDone', { n: p.buildsDone, m: p.builds })}</span>
      </button>
      <div className="road__acts">
        <button type="button" className="ract" onClick={() => onUpdate(kit)}><IconCopy size={16} /> {t('roadUpdate')}</button>
        {kit.list !== 'archived'
          ? <button type="button" className="ract" disabled={busy} onClick={() => onMove(kit, 'archived')}><IconArchive size={16} /> {t('archive')}</button>
          : <button type="button" className="ract" disabled={busy} onClick={() => onMove(kit, 'active')}><IconRestore size={16} /> {t('restore')}</button>}
        <button type="button" className="ract ract--del" disabled={busy} onClick={() => onAskDelete(kit)}><IconTrash size={16} /> {t('del')}</button>
      </div>
    </article>
  )
}

// Step 12: the kit's cover picture, small on the card's left. It came
// inside the kit file and is only ever an <img>, as in the kit itself.
function Cover({ kit }) {
  const name = kit.content?.cover
  const pics = kit.content?.pictures
  const pic = typeof name === 'string' && pics && typeof pics === 'object' && Object.prototype.hasOwnProperty.call(pics, name) ? pics[name] : null
  const src = useMemo(() => pictureSrc(pic), [pic])
  const [broken, setBroken] = useState(null)
  if (!src || broken === src) return null
  return <img className="kit__cover" src={src} alt="" aria-hidden="true" loading="lazy" decoding="async"
    referrerPolicy={isWebPhoto(pic) ? 'no-referrer' : undefined} onError={() => setBroken(src)} />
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
  const kept = kit.content?.kept === true
  const lastRun = kept && typeof kit.content?.last_run === 'string' && !Number.isNaN(Date.parse(kit.content.last_run))
    ? t('lastRun', { date: new Date(kit.content.last_run).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB') }) : null
  const meta = [status, lastRun || source, lastRun ? null : updated].filter(Boolean).join(' · ')
  const checks = t('checksDone', { n: p.done, m: p.total })
  // The coloured edge says the same as the status words, at a glance:
  // red not started, amber under way, green done.
  const edge = p.finished ? 'done' : p.started ? 'going' : 'new'

  return (
    <article className={'kit kit--' + edge}>
      {/* The upper part of the card opens the kit. */}
      <button type="button" className={'kit__open' + (kit.content?.cover ? ' kit__open--cover' : '')} onClick={() => onOpen(kit)}>
        <Cover kit={kit} />
        <span className="kit__main">
        <span className="kit__head">
          {kept && <span className="kit__kept" title={t('keptTag')}><IconLock size={14} /><span className="sr-only">{t('keptTag')}</span></span>}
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
        </span>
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
        {kept
          ? <button type="button" className="act act--kept" onClick={() => onOpen(kit)} aria-label={t('keptOpenAria')}><IconLock size={16} /> {t('keptTag')}</button>
          : <button type="button" className="act act--red" disabled={busy} onClick={() => onAskDelete(kit)}><IconTrash size={16} /> {t('del')}</button>}
      </div>
    </article>
  )
}

// The "Move to a group" box: pick one of your groups, no group, or type a
// new one (brief L24, Screen 8). "Edit groups" renames or deletes a group
// name (4g). Group names are kept on the phone too, so an empty group stays
// on offer until you delete it.
function GroupSheet({ kit, names, counts, locked, notice, onSave, onRename, onDelete, onClose }) {
  const { t } = useLang()
  const [mode, setMode] = useState('pick') // pick | edit
  const [pick, setPick] = useState(kit.group_name || '') // '' is no group; NEW is the box below
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState(false)
  const [editing, setEditing] = useState(null) // { name, kind: 'rename' | 'delete', text }
  const title = useRef(null)
  const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
  // Escape closes an open Rename or Delete row first, then the box.
  const editingRef = useRef(null)
  editingRef.current = editing
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (editingRef.current) { setEditing(null); setProblem(false) } else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  // When the button you pressed goes away (Edit groups, Done, a row's
  // buttons), the place moves to the box's title, not to the page behind.
  const before = useRef({ mode, editing })
  useEffect(() => {
    const was = before.current
    before.current = { mode, editing }
    if (was.mode !== mode || (was.editing && !editing)) title.current?.focus()
  }, [mode, editing])
  const countOf = (name) => counts.get(name.toLowerCase()) || 0

  function save() {
    let group = pick === NEW ? groupName(typed) : (pick || null)
    if (pick === NEW && !group) { setProblem(true); return }
    group = sameGroupAs(group, names)
    if (group === (kit.group_name || null)) { onClose(); return }
    onSave(kit, group)
  }

  // The choice in the box changes only once the server has the change.
  async function rename() {
    const from = editing.name
    const to = groupName(editing.text)
    if (!to) { setProblem(true); return }
    // A new spelling of the same name is allowed; a name you already have elsewhere joins that group.
    const final = sameGroupAs(to, names.filter(n => n !== from))
    setProblem(false)
    if (final === from) { setEditing(null); return }
    if (!(await onRename(from, final))) return
    if (same(pick, from)) setPick(final)
    setEditing(null)
  }

  async function remove(name) {
    if (!(await onDelete(name))) return
    // A choice of the deleted group goes back to where the kit is now.
    if (same(pick, name)) setPick(kit.group_name && !same(kit.group_name, name) ? kit.group_name : '')
    setEditing(null)
  }

  // Return on the keyboard saves in both modes.
  function onSubmit(e) {
    e.preventDefault()
    if (locked) return
    if (mode === 'pick') save()
    else if (editing?.kind === 'rename') rename()
  }

  const choice = (value, label) => (
    <label key={'g-' + value} className="gopt">
      <input type="radio" name="group" checked={pick === value} autoFocus={pick === value}
        onChange={() => { setPick(value); setProblem(false) }} />
      <span>{label}</span>
    </label>
  )

  const row = (name) => {
    if (editing?.name === name && editing.kind === 'rename') {
      return (
        <li key={name} className="grow grow--open">
          <input type="text" className="gname" value={editing.text} maxLength={GROUP_MAX} autoFocus aria-label={t('renameAria', { name })}
            onChange={(e) => { setEditing({ ...editing, text: e.target.value }); setProblem(false) }} />
          {problem && <p className="gproblem" role="alert">{t('errGroupName')}</p>}
          <div className="sheet__row">
            <button type="button" className="btn btn--cream" onClick={() => { setEditing(null); setProblem(false) }}>{t('cancel')}</button>
            <button type="submit" className="btn btn--amber" disabled={locked}>{t('save')}</button>
          </div>
        </li>
      )
    }
    if (editing?.name === name && editing.kind === 'delete') {
      const n = countOf(name)
      return (
        <li key={name} className="grow grow--open">
          <p className="grow__q">{n > 1 ? t('groupDelSome', { name, n }) : n === 1 ? t('groupDelOne', { name }) : t('groupDelNone', { name })}</p>
          <div className="sheet__row">
            <button type="button" className="btn btn--cream" autoFocus onClick={() => setEditing(null)}>{t('cancel')}</button>
            <button type="button" className="btn btn--red" disabled={locked}
              onClick={() => remove(name)}>{t('del')}</button>
          </div>
        </li>
      )
    }
    return (
      <li key={name} className="grow">
        <span className="grow__name">{name}</span>
        <button type="button" className="gact" disabled={locked} onClick={() => setEditing({ name, kind: 'rename', text: name })}
          aria-label={t('renameAria', { name })}><IconEdit size={16} /> {t('rename')}</button>
        <button type="button" className="gact" disabled={locked} onClick={() => setEditing({ name, kind: 'delete' })}
          aria-label={t('deleteGroupAria', { name })}><IconTrash size={16} /> {t('del')}</button>
      </li>
    )
  }

  return (
    <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className="sheet sheet--tall" role="dialog" aria-modal="true" aria-labelledby="group-title" onSubmit={onSubmit}>
        {mode === 'pick' ? (
          <>
            <p className="sheet__title" id="group-title" ref={title} tabIndex={-1}>{t('moveTitle')}</p>
            <p className="sheet__body" id="group-kit">{kit.title}</p>
            <div role="radiogroup" aria-labelledby="group-kit">
              {names.map(name => choice(name, name))}
              {choice('', t('noGroup'))}
              {choice(NEW, t('newGroup'))}
            </div>
            <input type="text" className="gname" value={typed} maxLength={GROUP_MAX} placeholder={t('newGroupPh')} aria-label={t('newGroup')}
              onFocus={() => setPick(NEW)} onChange={(e) => { setTyped(e.target.value); setPick(NEW); setProblem(false) }} />
            {problem && <p className="gproblem" role="alert">{t('errGroupName')}</p>}
            {names.length > 0 && (
              <button type="button" className="gedit" onClick={() => { setMode('edit'); setProblem(false) }}><IconEdit size={16} /> {t('editGroups')}</button>
            )}
            <div className="sheet__row">
              <button type="button" className="btn btn--cream" onClick={onClose}>{t('cancel')}</button>
              <button type="submit" className="btn btn--amber" disabled={locked}>{t('save')}</button>
            </div>
          </>
        ) : (
          <>
            <p className="sheet__title" id="group-title" ref={title} tabIndex={-1}>{t('editGroups')}</p>
            <p className="sheet__body">{t('editGroupsBody')}</p>
            {notice && <p className="gproblem" role="alert">{t(notice)}</p>}
            {names.length > 0
              ? <ul className="glist">{names.map(row)}</ul>
              : <p className="sheet__body">{t('noGroupsYet')}</p>}
            <div className="sheet__row">
              <button type="button" className="btn btn--amber" onClick={() => { setMode('pick'); setEditing(null); setProblem(false) }}>{t('doneEditing')}</button>
            </div>
          </>
        )}
      </form>
    </div>
  )
}
const NEW = '\u0000new' // cannot be a group name: names are cleaned text

export default function KitList({ tab, onTab, side, onSide, drawer, onDrawer, onOpen, onUpdate }) {
  const { t } = useLang()
  const { kits: everything, state, saved, busyId, notice, waiting, groupsNo, load, move, regroup, renameGroup, remove } = useKits()
  // Kits and roadmaps share one table; each list shows only its own kind.
  const kits = useMemo(() => everything.filter(k => !isRoadmap(k) && !isIdea(k)), [everything])
  const roadmaps = useMemo(() => {
    const all = everything.filter(isRoadmap)
    return [...all.filter(k => k.list !== 'archived'), ...all.filter(k => k.list === 'archived')]
  }, [everything])
  const ideas = useMemo(() => everything.filter(isIdea), [everything])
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

  const count = (list) => list === 'roadmap' ? roadmaps.filter(k => k.list !== 'archived').length : kits.filter(k => k.list === list).length
  // The list arrives newest change first. The other two orders go by how
  // much is done; kits that are equally far keep their newest-first order.
  const shown = useMemo(() => {
    const inTab = kits.filter(k => k.list === tab)
    // Kept kits (Step 12) come first in their list; the sort applies within each part.
    const keptFirst = (list) => [...list.filter(k => k.content?.kept === true), ...list.filter(k => k.content?.kept !== true)]
    if (sort === 'newest') return keptFirst(inTab)
    const share = new Map(inTab.map(k => [k.id, shareDone(k)]))
    const way = sort === 'least' ? 1 : -1
    return keptFirst([...inTab].sort((a, b) => way * (share.get(a.id) - share.get(b.id))))
  }, [kits, tab, sort])

  // Every group you have, in any list, for the "Move to a group" box.
  // and every name kept on this phone, so an empty group stays on offer.
  // Read fresh each time the kits or the kept names change, so a screen
  // opened again while a change is saving shows where it ends up.
  const names = useMemo(() => {
    const all = []
    for (const n of [...kits.map(k => k.group_name).filter(Boolean), ...rememberedGroups()]) {
      if (!all.some(x => x.toLowerCase() === n.toLowerCase())) all.push(n)
    }
    return all.sort((a, b) => a.localeCompare(b))
  }, [kits, groupsNo]) // eslint-disable-line react-hooks/exhaustive-deps
  // Kits per group, capitals not counting.
  const counts = useMemo(() => {
    const c = new Map()
    for (const k of kits) if (k.group_name) c.set(k.group_name.toLowerCase(), (c.get(k.group_name.toLowerCase()) || 0) + 1)
    return c
  }, [kits])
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
      {saved && state === 'ready' && <p className="note" role="status">{waiting ? t('offlineSavedWaiting', { n: waiting }) : t('offlineSaved')} <button type="button" className="note__btn" onClick={() => load()}>{t('retry')}</button></p>}
      {notice && <p className="note note--red" role="alert">{t(notice)}</p>}

      <div className="tabs tabs--four">
        {TABS.map(list => (
          <button key={list} type="button" aria-pressed={tab === list}
            className={'tab' + (list === 'roadmap' ? ' tab--road' : '') + (tab === list ? ' is-on' : '')} onClick={() => onTab(list)}>
            {t(TAB_LABEL[list])} {count(list)}
          </button>
        ))}
      </div>

      {tab === 'roadmap' && state === 'loading' && <p className="hint">{t('loading')}</p>}
      {tab === 'roadmap' && state === 'error' && <div className="card"><p className="card__meta" role="alert">{t('errLoad')}</p><button type="button" className="btn btn--line" style={{ marginTop: 10 }} onClick={() => load()}>{t('retry')}</button></div>}
      {tab === 'roadmap' && state === 'ready' && (
        <div className="rside">
          {['maps', 'ideas'].map(s => (
            <button key={s} type="button" aria-pressed={side === s} className={'rside__btn' + (side === s ? ' is-on' : '')} onClick={() => onSide(s)}>
              {s === 'maps' ? t('roadSideMaps') : t('roadSideIdeas', { n: ideas.filter(k => ideaState(k) !== 'rejected').length })}
            </button>
          ))}
        </div>
      )}
      {tab === 'roadmap' && side === 'ideas' && state === 'ready' && <IdeaList ideas={ideas} drawer={drawer} onDrawer={onDrawer} onOpen={onOpen} />}
      {tab === 'roadmap' && side !== 'ideas' && state === 'ready' && (
        roadmaps.length === 0
          ? <div className="card"><p className="card__title">{t('roadEmptyTitle')}</p><p className="card__meta">{t('roadEmptyBody')}</p></div>
          : roadmaps.map((k, i) => (
            <div key={k.id}>
              {k.list === 'archived' && (i === 0 || roadmaps[i - 1].list !== 'archived') && <h2 className="ghead"><span>{t('roadArchived')}</span><i aria-hidden="true" /></h2>}
              <RoadmapCard kit={k} busy={locked} onOpen={onOpen} onUpdate={onUpdate} onMove={move} onAskDelete={setAskDelete} />
            </div>
          ))
      )}
      {tab !== 'roadmap' && <>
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
      </>}

      {grouping && (
        <GroupSheet kit={kits.find(k => k.id === grouping.id) || grouping} names={names} counts={counts} locked={locked} notice={notice} onClose={closeGroup}
          onSave={(kit, group) => { setGrouping(null); regroup(kit, group) }}
          onRename={(from, to) => renameGroup(from, to)}
          onDelete={(name) => renameGroup(name, null)} />
      )}

      {askDelete && (
        <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) setAskDelete(null) }}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="delete-title">
            <p className="sheet__title" id="delete-title">{isRoadmap(askDelete) ? t('roadDeleteTitle') : t('deleteTitle')}</p>
            <p className="sheet__body">{isRoadmap(askDelete) ? t('roadDeleteBody') : t('deleteBody')}</p>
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
