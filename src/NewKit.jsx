import { useEffect, useRef, useState } from 'react'
import { rememberedGroups } from './lib/groupMemory'
import { useLang } from './lib/i18n'
import { useKits } from './KitsContext'
import { MAX_KIT_CHARS, readKit, rowFromKit } from './lib/kitFormat'
import { sameGroupAs } from './lib/kits'
import { compareVersions, updateKit as mergeVersion } from './lib/kitUpdate'
import { LEVELS, PROMPT_MARK, formatPrompt } from './lib/aiPrompt'
import { copyText } from './lib/copy'
import { SAMPLE_KIT, SAMPLE_SOURCE } from './lib/sampleKit'
import LangStrip from './components/LangStrip'
import { IconBack, IconCopy, IconFile, IconImport, IconPaste } from './components/Icons'

// New kit: Import by paste or by file, and the built-in sample.
// "From another AI" and "Ask the bot" join this screen in later steps.

// The row id made for a kit, kept for as long as the app stays open. If
// the same kit is read again after a try whose answer was lost, the same
// row is sent again and never a second one.
const rowIds = new Map()
function rowIdFor(kitId) {
  if (!rowIds.has(kitId)) rowIds.set(kitId, crypto.randomUUID())
  return rowIds.get(kitId)
}

const LANG_LABEL = { en: 'langEn', de: 'langDe' }

export default function NewKit({ onBack, onAbout, onDone }) {
  const { t } = useLang()
  const { kits, state, saved, busyId, notice, addKit, addProgress, updateKit, clearNotice } = useKits()
  const [typing, setTyping] = useState(false) // the box for pasting by hand is open
  const [typed, setTyped] = useState('')
  const [found, setFound] = useState(null)     // { kit, facts, rowId, update? }: read and ready to import or to update
  const [problem, setProblem] = useState(null) // { error, vars }: why the text was turned down
  const filePicker = useRef(null)
  const sent = useRef(null)     // the id of the row this screen last asked to add
  const sampleId = useRef(null) // one id for the sample, however often it is asked for
  const updating = useRef(null) // { id, version }: the update this screen last asked for
  const carry = useRef(null)    // { id, progress }: a shared kit's ticks and notes, sent once the kit is in
  const alive = useRef(true)    // false once this screen has closed
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const locked = saved || busyId !== null || state !== 'ready' // nothing is added while offline or busy
  const haveSample = kits.some(k => k.source === SAMPLE_SOURCE)

  // A kit that reached the server counts as added, even when the answer
  // to the request was lost and the screen first said "not saved": as soon
  // as it shows up in the list, this screen is done.
  useEffect(() => {
    if (sent.current && kits.some(k => k.id === sent.current)) {
      const id = sent.current
      sent.current = null
      clearNotice()
      const c = carry.current
      if (c && c.id === id) {
        // A shared kit: its ticks and notes follow, then the screen is done.
        // If that fails, the box stays, and Import tries again.
        carry.current = null
        addProgress(id, c.progress).then(ok => { if (ok) { if (alive.current) onDone() } else carry.current = c })
      } else onDone()
    }
    // The same for an update: once the list holds the new version, it got there.
    const u = updating.current
    if (u && kits.some(k => k.id === u.id && k.kit_version === u.version)) {
      updating.current = null
      clearNotice()
      onDone(u.id)
    }
  }, [kits, clearNotice, onDone, addProgress])

  // The kit names itself, so a newer version of a kit you already have
  // replaces it (4e), keeping your ticks and notes. The same version again,
  // or an older one, is turned down.
  const twinOf = (kit) => kits.find(k => typeof k.content?.id === 'string' && k.content.id.toLowerCase() === kit.id)

  // byHand: the text came out of the clipboard, so when it cannot be read
  // it is put into the box, where it can be looked at and replaced.
  // null when the kit can be imported or updated; otherwise why not.
  function versionProblem(kit, twin) {
    const order = compareVersions(kit.version, twin.kit_version)
    if (order === 0) return { error: 'errKitSame', vars: { title: twin.title, version: twin.kit_version } }
    if (order < 0) return { error: 'errKitOlder', vars: { title: twin.title, have: twin.kit_version, file: kit.version } }
    return null
  }

  function take(raw, byHand = false) {
    // The format prompt itself, still on the clipboard: not the AI's answer.
    if (typeof raw === 'string' && raw.includes(PROMPT_MARK)) { setFound(null); setProblem({ error: 'errKitIsPrompt' }); return }
    clearNotice()
    sent.current = null // an earlier try no longer decides when this screen is done
    updating.current = null
    carry.current = null
    const result = readKit(raw)
    if (!result.ok) {
      setFound(null)
      setProblem(result)
      if (byHand) { setTyped(raw.length > MAX_KIT_CHARS ? '' : raw); setTyping(true) }
      return
    }
    const twin = twinOf(result.kit)
    const turnedDown = twin && versionProblem(result.kit, twin)
    if (turnedDown) { setFound(null); setProblem(turnedDown); return }
    setProblem(null)
    setTyping(false)
    setFound({ ...result, rowId: rowIdFor(result.kit.id), update: twin ? { twin, ...mergeVersion(twin.content, result.kit) } : null })
  }

  // Takes the kit straight from the clipboard where the phone allows it;
  // otherwise opens a box to paste into by hand.
  async function onPaste() {
    setProblem(null)
    setFound(null)
    let clip = ''
    try { clip = await navigator.clipboard.readText() } catch { clip = '' }
    if (clip.trim()) take(clip, true)
    else setTyping(true)
  }

  async function onFile(e) {
    const file = e.target.files?.[0]
    e.target.value = '' // the same file can be chosen again
    if (!file) return
    setTyping(false)
    setFound(null)
    // The limit counts characters; a file's size counts bytes, up to 4 per character.
    if (file.size > MAX_KIT_CHARS * 4) { setProblem({ error: 'errKitTooBig' }); return }
    let raw
    try { raw = await file.text() } catch { setProblem({ error: 'errKitFile' }); return }
    take(raw)
  }

  async function onImport() {
    if (!found) return
    const twin = twinOf(found.kit) // the list may have changed since the kit was read
    // This screen's own import got in, but the shared ticks and notes didn't:
    // tapping Import again sends just those.
    if (twin && found.progress && !found.update && twin.id === found.rowId && compareVersions(found.kit.version, twin.kit_version) === 0) {
      clearNotice()
      if (await addProgress(twin.id, found.progress) && alive.current) onDone()
      return
    }
    if (twin || found.update) {
      if (!twin) { setFound(null); setProblem({ error: 'errKitGone' }); return }
      const turnedDown = versionProblem(found.kit, twin)
      if (turnedDown) { setFound(null); setProblem(turnedDown); return }
      const row = rowFromKit(found.kit)
      row.content = mergeVersion(twin.content, found.kit).content
      if (!row.source && twin.source) row.source = twin.source // the built-in sample stays the sample
      updating.current = { id: twin.id, version: row.kit_version }
      const ok = await updateKit(twin, row)
      if (ok && updating.current?.id === twin.id) { updating.current = null; onDone(twin.id) }
      return
    }
    carry.current = found.progress ? { id: found.rowId, progress: found.progress } : null
    sent.current = found.rowId
    const row = rowFromKit(found.kit)
    // A kit file that names a group joins the group of that name you already have,
    // an empty one kept on the phone included.
    row.group_name = sameGroupAs(row.group_name, [...kits.map(k => k.group_name).filter(Boolean), ...rememberedGroups()])
    addKit(row, found.rowId)
  }

  function onAddSample() {
    if (!sampleId.current) sampleId.current = crypto.randomUUID()
    carry.current = null
    sent.current = sampleId.current
    addKit(rowFromKit(SAMPLE_KIT), sampleId.current)
  }

  const facts = found && [
    t('kitFacts', found.facts),
    found.kit.source ? t('fromSource', { source: found.kit.source }) : null,
    LANG_LABEL[found.kit.language] ? t(LANG_LABEL[found.kit.language]) : found.kit.language.toUpperCase(),
  ].filter(Boolean).join(' · ')

  return (
    <div className="app">
      <LangStrip onAbout={onAbout} />
      <header className="bar">
        <button type="button" className="bar__icon bar__icon--lead" onClick={onBack} aria-label={t('back')}><IconBack size={22} /></button>
        <h1 className="bar__title">{t('newKit')}</h1>
      </header>
      <main className="body">
        {saved && <p className="note" role="status">{t('importOffline')}</p>}
        {notice && <p className="note note--red" role="alert">{t(notice)}</p>}

        <section className="card way" aria-labelledby="import-title">
          <h2 className="card__title" id="import-title"><IconImport size={18} /> {t('importTitle')}</h2>
          <p className="card__meta">{t('importBody')}</p>
          <div className="way__row">
            <button type="button" className="btn btn--navy" disabled={locked} onClick={onPaste}><IconPaste size={18} /> {t('paste')}</button>
            <button type="button" className="btn btn--line" disabled={locked} onClick={() => filePicker.current?.click()}><IconFile size={18} /> {t('chooseFile')}</button>
          </div>
          {/* Opened by the button above; kept out of the way of keyboards and screen readers. */}
          <input ref={filePicker} type="file" className="way__file" accept=".json,.txt,application/json,text/plain"
            aria-hidden="true" tabIndex={-1} onChange={onFile} />

          {typing && (
            <div className="way__type">
              <label className="notes__label" htmlFor="kit-text">{t('pasteLabel')}</label>
              <textarea id="kit-text" className="notes__box way__box" rows={5} value={typed} placeholder={t('pasteHere')}
                autoCapitalize="off" autoCorrect="off" spellCheck={false}
                onChange={(e) => { setTyped(e.target.value); setProblem(null) }} />
              <button type="button" className="btn btn--navy" disabled={locked || typed.trim() === ''} onClick={() => take(typed)}>{t('readKit')}</button>
            </div>
          )}

          {problem && <p className="note note--red way__problem" role="alert">{t(problem.error, problem.vars)}</p>}

          {found && (
            <div className="found" role="status">
              <p className="found__label">{found.update ? t('kitNewer') : t('kitFound')}</p>
              <p className="found__head">
                <span className="kit__title">{found.kit.title}</span>
                {found.update
                  ? <span className="pill pill--amber">{t('versionStep', { from: found.update.twin.kit_version, to: found.kit.version })}</span>
                  : <span className="pill pill--amber">v{found.kit.version}</span>}
              </p>
              <p className="found__facts">{found.update ? t('updateCounts', found.update.counts) : facts}</p>
              {found.update && <p className="found__facts">{t('updateKeeps')}</p>}
              {found.progress && <p className="found__facts">{found.update ? t('progressNotOnUpdate') : t('progressFacts', { ticks: found.progress.ticks.length, notes: Object.keys(found.progress.notes).length })}</p>}
              <div className="sheet__row">
                <button type="button" className="btn btn--cream" onClick={() => setFound(null)}>{t('cancel')}</button>
                <button type="button" className="btn btn--amber" disabled={locked} onClick={onImport}>{found.update ? t('updateKitBtn') : t('importKit')}</button>
              </div>
            </div>
          )}
        </section>

        <OtherAi />

        {!haveSample && (
          <section className="card way" aria-labelledby="sample-title">
            <h2 className="card__title" id="sample-title">{t('sampleTitle')}</h2>
            <p className="card__meta">{t('sampleBody')}</p>
            <div className="way__row">
              <button type="button" className="btn btn--line" disabled={locked} onClick={onAddSample}>{t('sampleAdd')}</button>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

// From another AI (Step 6b, brief L8 and L9, Screen 5): pick a level, copy
// the format prompt, paste it into ChatGPT with your question, and import
// what comes back above. The level you pick is kept on this phone.
const LEVEL_KEY = 'workbook-ai-level'
const LEVEL_LABEL = { simple: 'levelSimple', concise: 'levelConcise', detailed: 'levelDetailed' }
function savedLevel() {
  try { const v = localStorage.getItem(LEVEL_KEY); return LEVELS.includes(v) ? v : 'concise' } catch { return 'concise' }
}
function OtherAi() {
  const { t } = useLang()
  const [level, setLevel] = useState(savedLevel)
  const [state, setState] = useState('idle') // idle | done | failed
  function pick(v) {
    setLevel(v)
    setState('idle')
    try { localStorage.setItem(LEVEL_KEY, v) } catch { /* kept for this visit only */ }
  }
  async function onCopy() {
    setState((await copyText(formatPrompt(level))) ? 'done' : 'failed')
  }
  // Arrow keys move the choice, as in any radio group.
  function onKey(e) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = LEVELS[(LEVELS.indexOf(level) + step + LEVELS.length) % LEVELS.length]
    pick(next)
    e.currentTarget.querySelector('[data-level="' + next + '"]')?.focus()
  }
  return (
    <section className="card way" aria-labelledby="ai-title">
      <h2 className="card__title" id="ai-title"><IconCopy size={18} /> {t('aiTitle')}</h2>
      <p className="card__meta">{t('aiBody')}</p>
      <div className="levels" role="radiogroup" aria-label={t('aiLevel')} onKeyDown={onKey}>
        {LEVELS.map(v => (
          <button key={v} type="button" role="radio" aria-checked={level === v} tabIndex={level === v ? 0 : -1} data-level={v}
            className={'btn levels__btn' + (level === v ? ' btn--navy' : ' btn--line')} onClick={() => pick(v)}>{t(LEVEL_LABEL[v])}</button>
        ))}
      </div>
      <p className="levels__hint">{t('aiHint_' + level)}</p>
      <button type="button" className="btn btn--line way__wide" onClick={onCopy}>{t('aiCopy')}</button>
      {state === 'done' && <p className="note note--green" role="status">{t('aiCopied')}</p>}
      {state === 'failed' && <p className="note note--red" role="alert">{t('aiCopyFailed')}</p>}
    </section>
  )
}
