import { useCallback, useEffect, useRef, useState } from 'react'
import { useKits } from './KitsContext'
import { useLang } from './lib/i18n'
import { partsOf } from './lib/kitShape'
import { MAX_KIT_CHARS } from './lib/kitFormat'
import { compareVersions } from './lib/kitUpdate'
import { END_MODES, endOfBuildText, featureTick, readRoadmap, roadmapChanges, roadmapProgress, roadmapUpdateText, rowFromRoadmap, withChanges } from './lib/roadmapFormat'
import LangStrip from './components/LangStrip'
import { IconBack, IconCopy, IconFile, IconPaste } from './components/Icons'
import { PhaseNotes } from './KitView'
import { CopyRow, Sheet } from './CopySheets'
import { noteDraft } from './lib/kits'

// What the last update changed, at the top of the roadmap, until the next one.
function ChangeBand({ kit }) {
  const { t } = useLang()
  const raw = kit.content.changes
  if (!raw || raw.to !== kit.kit_version) return null
  const c = { ...raw, added: partsOf(raw.added), removed: partsOf(raw.removed), renamed: partsOf(raw.renamed) }
  const names = (list) => list.map(x => (x.feature ? t('roadFeatureWord') + ' ' : '') + x.key + ' ' + x.title).join(' · ')
  return (
    <div className="rchange" role="status">
      <p className="rchange__head">{t('roadChanged', { from: c.from, to: c.to })}</p>
      {c.added.length > 0 && <p><b>{t('roadAdded')}</b> {names(c.added)}</p>}
      {c.renamed.length > 0 && <p><b>{t('roadRenamed')}</b> {c.renamed.map(x => (x.feature ? t('roadFeatureWord') + ' ' : '') + x.key + ' ' + x.title + (x.was ? ' (' + t('roadWas', { title: x.was }) + ')' : '')).join(' · ')}</p>}
      {c.removed.length > 0 && <p><b>{t('roadRemoved')}</b> {names(c.removed)}</p>}
      {!c.added.length && !c.renamed.length && !c.removed.length && <p>{t('roadNoLineChange')}</p>}
    </div>
  )
}

// Update (9b): copy the roadmap with ticks and notes for the conversation,
// then bring its answer back as text or as a file.
function UpdateSheet({ kit, onClose }) {
  const { t } = useLang()
  const { saved, busyId, updateKit, notice } = useKits()
  const [tried, setTried] = useState(false)
  const [typing, setTyping] = useState(false)
  const [typed, setTyped] = useState('')
  const [found, setFound] = useState(null)
  const [problem, setProblem] = useState(null)
  const [busy, setBusy] = useState(false)
  const picker = useRef(null)
  const text = roadmapUpdateText(kit, (key) => {
    const draft = noteDraft(kit.id, key)
    if (draft !== null) return draft
    const n = kit.notes || {}
    return Object.prototype.hasOwnProperty.call(n, key) ? n[key] : ''
  })
  const getText = useCallback(() => text, [text])
  const locked = saved || busyId !== null || busy

  function take(raw) {
    setFound(null)
    setTried(false)
    const r = readRoadmap(raw)
    if (!r.ok) { setProblem(r); return false }
    if (!fits(r.kit)) return true
    setProblem(null)
    setTyping(false)
    setFound({ rm: r.kit, changes: roadmapChanges(kit.content, r.kit) })
    return true
  }
  // Same roadmap, and newer than what is held now (checked again at the tap,
  // since the roadmap can change while the sheet is open).
  function fits(rm) {
    if (rm.id !== kit.content.id) { setProblem({ error: 'errRoadOther', vars: { title: rm.title } }); return false }
    const order = compareVersions(rm.version, kit.kit_version)
    if (order === 0) { setProblem({ error: 'errKitSame', vars: { title: kit.title, version: kit.kit_version } }); return false }
    if (order < 0) { setProblem({ error: 'errRoadOlder', vars: { title: kit.title, have: kit.kit_version, file: rm.version } }); return false }
    return true
  }
  async function onPaste() {
    setProblem(null); setFound(null); setTried(false)
    let clip = ''
    try { clip = await navigator.clipboard.readText() } catch { clip = '' }
    if (!clip.trim()) { setTyping(true); return }
    const readable = take(clip)
    if (!readable) { setTyped(clip.length > MAX_KIT_CHARS ? '' : clip); setTyping(true) }
  }
  async function onFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setTyping(false)
    if (file.size > MAX_KIT_CHARS * 4) { setProblem({ error: 'errKitTooBig' }); return }
    let raw
    try { raw = await file.text() } catch { setProblem({ error: 'errKitFile' }); return }
    take(raw)
  }
  async function onUpdate() {
    if (!found) return
    if (!fits(found.rm)) { setFound(null); return }
    setBusy(true)
    setTried(true)
    const row = rowFromRoadmap(withChanges(found.rm, kit.content))
    if (!row.source && kit.source) row.source = kit.source
    const ok = await updateKit(kit, row)
    setBusy(false)
    if (ok) onClose()
  }
  const c = found?.changes
  return (
    <Sheet id="rupdate-title" title={t('roadUpdateTitle')} body={t('roadUpdateBody')} onClose={onClose} hold={busy}>
      <p className="rsheet__step">{t('roadUpdateStep1')}</p>
      <pre className="copybox copybox--short">{text}</pre>
      <CopyRow key={text} getText={getText} onClose={onClose} />
      <p className="rsheet__step">{t('roadUpdateStep2')}</p>
      <div className="way__row">
        <button type="button" className="btn btn--navy" disabled={locked} onClick={onPaste}><IconPaste size={18} /> {t('roadImportText')}</button>
        <button type="button" className="btn btn--line" disabled={locked} onClick={() => picker.current?.click()}><IconFile size={18} /> {t('roadImportFile')}</button>
      </div>
      <input ref={picker} type="file" className="way__file" accept=".json,.txt,.md,application/json,text/plain,text/markdown" aria-hidden="true" tabIndex={-1} onChange={onFile} />
      {typing && (
        <div className="way__type">
          <label className="notes__label" htmlFor="road-text">{t('roadPasteLabel')}</label>
          <textarea id="road-text" className="notes__box way__box" rows={5} value={typed} placeholder={t('roadPasteHere')}
            autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => { setTyped(e.target.value); setProblem(null) }} />
          <button type="button" className="btn btn--navy" disabled={locked || typed.trim() === ''} onClick={() => take(typed)}>{t('roadRead')}</button>
        </div>
      )}
      {tried && !busy && notice && <p className="note note--red way__problem" role="alert">{t(notice)}</p>}
      {problem && <p className="note note--red way__problem" role="alert">{t(problem.error, problem.vars)}</p>}
      {found && (
        <div className="found" role="status">
          <p className="found__label">{t('roadNewer')}</p>
          <p className="found__head"><span className="kit__title">{found.rm.title}</span><span className="pill pill--amber">{t('versionStep', { from: kit.kit_version, to: found.rm.version })}</span></p>
          <p className="found__facts">{t('roadChangeCounts', { a: c.added.length, r: c.removed.length, n: c.renamed.length })}</p>
          <p className="found__facts">{t('roadUpdateKeeps')}</p>
          <div className="sheet__row">
            <button type="button" className="btn btn--cream" onClick={() => setFound(null)}>{t('cancel')}</button>
            <button type="button" className="btn btn--amber" disabled={locked} onClick={onUpdate}>{t('roadUpdateBtn')}</button>
          </div>
        </div>
      )}
    </Sheet>
  )
}

// End of build (Step 10, Annex B): pick how the build ended, copy the
// roadmap with ticks and notes, and the conversation draws the card.
function EndSheet({ kit, onClose }) {
  const { t } = useLang()
  const [mode, setMode] = useState('completed')
  const noteOf = (key) => {
    const draft = noteDraft(kit.id, key)
    if (draft !== null) return draft
    const n = kit.notes || {}
    return Object.prototype.hasOwnProperty.call(n, key) ? n[key] : ''
  }
  const text = endOfBuildText(kit, mode, noteOf)
  const getText = useCallback(() => text, [text])
  return (
    <Sheet id="rend-title" title={t('roadEndTitle')} body={t('roadEndBody')} onClose={onClose}>
      <div className="rmodes" role="group" aria-label={t('roadEndMode')}>
        {END_MODES.map(m => (
          <button key={m} type="button" aria-pressed={mode === m} data-v={m}
            className={'rmode rmode--' + m + (mode === m ? ' is-on' : '')} onClick={() => setMode(m)}>{t('roadEnd_' + m)}</button>
        ))}
      </div>
      <pre className="copybox copybox--short">{text}</pre>
      <CopyRow key={text} getText={getText} onClose={onClose} />
    </Sheet>
  )
}

// One open roadmap (Step 9): the big features in build order, each with its
// small builds. Ticks and notes work as in a kit and are kept the same way,
// offline included. Ticking is by hand: roadmaps are not linked to kits.
export default function RoadmapView({ kit, onBack, onAbout, startUpdate = false, onUpdateShown }) {
  const { t } = useLang()
  const { saved, waiting, notice, load, toggleTick } = useKits()
  const [updating, setUpdating] = useState(startUpdate)
  // The card's Update opens the sheet once; coming back from About must not reopen it.
  useEffect(() => { if (startUpdate && onUpdateShown) onUpdateShown() }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  const closeUpdate = useCallback(() => setUpdating(false), [])
  const [ending, setEnding] = useState(false)
  const closeEnd = useCallback(() => setEnding(false), [])
  const rm = kit.content
  const ticked = new Set(kit.ticks || [])
  const p = roadmapProgress(kit)
  const features = partsOf(rm.features)
  let number = 0
  const two = (n) => String(n).padStart(2, '0')

  return (
    <div className="app">
      <LangStrip onAbout={onAbout} />
      <header className="bar bar--road">
        <button type="button" className="bar__icon bar__icon--lead" onClick={onBack} aria-label={t('back')}><IconBack size={22} /></button>
        <h1 className="bar__title bar__title--kit">{kit.title}</h1>
        <button type="button" className="bar__icon" onClick={() => setUpdating(true)} aria-label={t('roadUpdate')}><IconCopy size={20} /></button>
        <span className="road__ver">v{kit.kit_version}</span>
      </header>
      <main className="body body--road">
        {saved && <p className="note" role="status">{waiting ? t('offlineKitWaiting', { n: waiting }) : t('offlineKit')} <button type="button" className="note__btn" onClick={() => load(true)}>{t('retry')}</button></p>}
        {notice && <p className="note note--red" role="alert">{t(notice)}</p>}
        <ChangeBand kit={kit} />
        <section className="rhead" aria-label={kit.title}>
          {rm.goal && <p className="rhead__goal">{rm.goal}</p>}
          <p className="rhead__meta">{[rm.source && t('fromSource', { source: rm.source }), rm.origin].filter(Boolean).join(' · ')}</p>
          <p className="rhead__count">{t('roadCount', { a: p.featuresDone, b: p.features, c: p.buildsDone, d: p.builds })}</p>
        </section>
        {features.map((f, slot) => {
          const optional = !!f.only_if
          if (!optional) number += 1
          const fKey = featureTick(f.key)
          const builds = partsOf(f.builds)
          const counted = builds.filter(b => !b.only_if)
          const done = counted.filter(b => ticked.has(b.key)).length
          const fOn = ticked.has(fKey)
          const label = optional ? t('roadOptional') : two(number)
          return (
            <section key={f.key} className={'rfeat' + (fOn ? ' is-done' : '')} aria-label={f.title}>
              <label className="rfeat__bar">
                <input type="checkbox" className="rbox rbox--feat" checked={fOn} onChange={() => toggleTick(kit.id, fKey)}
                  aria-label={optional ? t('roadOnlyIf', { title: f.title }) : t('roadFeatureAria', { n: label, title: f.title })} />
                <span className="rfeat__no">{label}</span>
                <span className="rfeat__text">
                  <span className="rfeat__title">{f.title}</span>
                  {f.why && <span className="rfeat__why">{f.why}</span>}
                  {counted.length > 0 && <span className="rfeat__count">{t('roadBuilds', { n: done, m: counted.length })}</span>}
                </span>
              </label>
              {builds.map(b => (
                <label key={b.key} className={'rbuild' + (b.only_if ? ' rbuild--opt' : '')}>
                  <input type="checkbox" className="rbox" checked={ticked.has(b.key)} onChange={() => toggleTick(kit.id, b.key)}
                    aria-label={b.key + ' ' + b.title} />
                  <span className="rbuild__key">{b.key}</span>
                  <span className="rbuild__title">{b.only_if ? t('roadOnlyIf', { title: b.title }) : b.title}</span>
                </label>
              ))}
              <div className="rnotes">
                <PhaseNotes kit={kit} phase={f} slot={'r' + slot} off={saved} label={t('roadNotesFor', { n: label })} />
              </div>
            </section>
          )
        })}
        <button type="button" className="rupdate" onClick={() => setUpdating(true)}><IconCopy size={18} /> {t('roadUpdate')}</button>
        <button type="button" className="rupdate rupdate--end" onClick={() => setEnding(true)}><IconCopy size={18} /> {t('roadEnd')}</button>
      </main>
      {updating && <UpdateSheet kit={kit} onClose={closeUpdate} />}
      {ending && <EndSheet kit={kit} onClose={closeEnd} />}
    </div>
  )
}
