import { useRef, useState } from 'react'
import { useLang } from './lib/i18n'
import { useKits } from './KitsContext'
import { MAX_KIT_CHARS, readKit, rowFromKit } from './lib/kitFormat'
import { SAMPLE_KIT, SAMPLE_SOURCE } from './lib/sampleKit'
import LangStrip from './components/LangStrip'
import { IconBack, IconFile, IconImport, IconPaste } from './components/Icons'

// New kit: Import by paste or by file, and the built-in sample.
// "From another AI" and "Ask the bot" join this screen in later steps.

const LANG_LABEL = { en: 'langEn', de: 'langDe' }

export default function NewKit({ onBack, onAbout, onDone }) {
  const { t } = useLang()
  const { kits, state, saved, busyId, notice, addKit, clearNotice } = useKits()
  const [typing, setTyping] = useState(false) // the box for pasting by hand is open
  const [typed, setTyped] = useState('')
  const [found, setFound] = useState(null)     // { kit, facts }: read and ready to import
  const [problem, setProblem] = useState(null) // { error, vars }: why the text was turned down
  const filePicker = useRef(null)

  const locked = saved || busyId !== null || state !== 'ready' // nothing is added while offline or busy
  const haveSample = kits.some(k => k.source === SAMPLE_SOURCE)

  function take(raw) {
    clearNotice()
    const result = readKit(raw)
    if (!result.ok) { setFound(null); setProblem(result); return }
    // The kit names itself. Bringing in a newer version of a kit you
    // already have belongs to kit versions, a later step.
    const twin = kits.find(k => k.content?.id === result.kit.id)
    if (twin) { setFound(null); setProblem({ error: 'errKitHave', vars: { title: twin.title } }); return }
    setProblem(null)
    setTyping(false)
    setFound(result)
  }

  // Takes the kit straight from the clipboard where the phone allows it;
  // otherwise opens a box to paste into by hand.
  async function onPaste() {
    setProblem(null)
    setFound(null)
    let clip = ''
    try { clip = await navigator.clipboard.readText() } catch { clip = '' }
    if (clip.trim()) take(clip)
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

  async function onImport() {
    if (!found) return
    const ok = await addKit(rowFromKit(found.kit))
    if (ok) onDone()
  }

  async function onAddSample() {
    const ok = await addKit(rowFromKit(SAMPLE_KIT))
    if (ok) onDone()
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
