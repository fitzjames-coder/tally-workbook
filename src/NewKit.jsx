import { useEffect, useRef, useState } from 'react'
import { rememberedGroups } from './lib/groupMemory'
import { useLang } from './lib/i18n'
import { useKits } from './KitsContext'
import { MAX_KIT_CHARS, readKit, rowFromKit } from './lib/kitFormat'
import { sameGroupAs } from './lib/kits'
import { SAMPLE_KIT, SAMPLE_SOURCE } from './lib/sampleKit'
import LangStrip from './components/LangStrip'
import { IconBack, IconFile, IconImport, IconPaste } from './components/Icons'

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
  const { kits, state, saved, busyId, notice, addKit, clearNotice } = useKits()
  const [typing, setTyping] = useState(false) // the box for pasting by hand is open
  const [typed, setTyped] = useState('')
  const [found, setFound] = useState(null)     // { kit, facts, rowId }: read and ready to import
  const [problem, setProblem] = useState(null) // { error, vars }: why the text was turned down
  const filePicker = useRef(null)
  const sent = useRef(null)     // the id of the row this screen last asked to add
  const sampleId = useRef(null) // one id for the sample, however often it is asked for

  const locked = saved || busyId !== null || state !== 'ready' // nothing is added while offline or busy
  const haveSample = kits.some(k => k.source === SAMPLE_SOURCE)

  // A kit that reached the server counts as added, even when the answer
  // to the request was lost and the screen first said "not saved": as soon
  // as it shows up in the list, this screen is done.
  useEffect(() => {
    if (sent.current && kits.some(k => k.id === sent.current)) {
      sent.current = null
      clearNotice()
      onDone()
    }
  }, [kits, clearNotice, onDone])

  // The kit names itself. Bringing in a newer version of a kit you already
  // have belongs to kit versions, a later step.
  const twinOf = (kit) => kits.find(k => typeof k.content?.id === 'string' && k.content.id.toLowerCase() === kit.id)

  // byHand: the text came out of the clipboard, so when it cannot be read
  // it is put into the box, where it can be looked at and replaced.
  function take(raw, byHand = false) {
    clearNotice()
    sent.current = null // an earlier try no longer decides when this screen is done
    const result = readKit(raw)
    if (!result.ok) {
      setFound(null)
      setProblem(result)
      if (byHand) { setTyped(raw.length > MAX_KIT_CHARS ? '' : raw); setTyping(true) }
      return
    }
    const twin = twinOf(result.kit)
    if (twin) { setFound(null); setProblem({ error: 'errKitHave', vars: { title: twin.title } }); return }
    setProblem(null)
    setTyping(false)
    setFound({ ...result, rowId: rowIdFor(result.kit.id) })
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
    if (file.size > MAX_KIT_CHARS) { setProblem({ error: 'errKitTooBig' }); return }
    let raw
    try { raw = await file.text() } catch { setProblem({ error: 'errKitFile' }); return }
    take(raw)
  }

  function onImport() {
    if (!found) return
    const twin = twinOf(found.kit) // the list may have changed since the kit was read
    if (twin) { setFound(null); setProblem({ error: 'errKitHave', vars: { title: twin.title } }); return }
    sent.current = found.rowId
    const row = rowFromKit(found.kit)
    // A kit file that names a group joins the group of that name you already have,
    // an empty one kept on the phone included.
    row.group_name = sameGroupAs(row.group_name, [...kits.map(k => k.group_name).filter(Boolean), ...rememberedGroups()])
    addKit(row, found.rowId)
  }

  function onAddSample() {
    if (!sampleId.current) sampleId.current = crypto.randomUUID()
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
              <p className="found__label">{t('kitFound')}</p>
              <p className="found__head">
                <span className="kit__title">{found.kit.title}</span>
                <span className="pill pill--amber">v{found.kit.version}</span>
              </p>
              <p className="found__facts">{facts}</p>
              <div className="sheet__row">
                <button type="button" className="btn btn--cream" onClick={() => setFound(null)}>{t('cancel')}</button>
                <button type="button" className="btn btn--amber" disabled={locked} onClick={onImport}>{t('importKit')}</button>
              </div>
            </div>
          )}
        </section>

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
