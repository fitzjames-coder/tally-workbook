import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from './lib/i18n'
import { useKits } from './KitsContext'
import { dropNoteDraft, isUnreachable, keepNoteDraft, noteDraft, phaseKeys, progressOf, saveNote } from './lib/kits'
import LangStrip from './components/LangStrip'
import { IconBack } from './components/Icons'

// One open kit. The instructions are read-only: the only things that
// change here are the ticks and the notes box under each big step.

const NOTE_WAIT_MS = 900 // a note is sent this long after the last keystroke

function PhaseNotes({ kit, phase, number, off }) {
  const { t } = useLang()
  const { noteSaved, lostConnection, flag } = useKits()
  const onServer = kit.notes?.[phase.key] || ''
  // Text typed earlier that never reached the server comes back first.
  const [unsent] = useState(() => noteDraft(kit.id, phase.key))
  const [text, setText] = useState(unsent ?? onServer)
  const [status, setStatus] = useState(unsent === null ? 'idle' : 'error') // idle | saving | saved | error
  const latest = useRef(unsent ?? onServer) // what the box holds right now
  const unsaved = useRef(unsent !== null)   // the box holds text the server does not have yet
  const saving = useRef(false)              // one save at a time, and always of the newest text
  const timer = useRef(null)
  const alive = useRef(true)
  const box = useRef(null)

  const send = useCallback(async () => {
    clearTimeout(timer.current)
    timer.current = null
    if (!unsaved.current || saving.current) return // a save that is running picks up newer text itself
    saving.current = true
    let failed = false
    // Goes round again while there is newer text and the typing has stopped.
    while (unsaved.current && !failed && timer.current === null) {
      const body = latest.current
      unsaved.current = false
      if (alive.current) setStatus('saving')
      try {
        await saveNote(kit.id, phase.key, body)
        dropNoteDraft(kit.id, phase.key, body)
        noteSaved(kit.id, phase.key, body)
      } catch (err) {
        unsaved.current = true // whatever the box holds by now still has to go
        failed = true
        if (isUnreachable(err)) lostConnection()
        if (!alive.current) flag('errNoteLater') // the kit is closed: say so on the list
      }
    }
    saving.current = false
    if (alive.current) setStatus(failed ? 'error' : unsaved.current ? 'idle' : 'saved')
  }, [kit.id, phase.key, noteSaved, lostConnection, flag])

  // Leaving the kit or the app sends whatever is still waiting.
  useEffect(() => {
    alive.current = true
    const onHide = () => { if (document.visibilityState === 'hidden') send() }
    const onLeave = () => { send() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onLeave)
    return () => {
      alive.current = false
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onLeave)
      send()
    }
  }, [send])

  // Text that never arrived is tried again without being asked: on opening
  // the kit, and when the connection comes back.
  useEffect(() => {
    if (!off && unsaved.current) send()
  }, [off, send])

  // A newer copy from the server replaces the box only when nothing typed
  // here is unsaved or on its way.
  useEffect(() => {
    if (unsaved.current || saving.current) return
    latest.current = onServer
    setText(onServer)
  }, [onServer])

  // The box grows with its text, and is measured again when its width changes.
  useEffect(() => {
    const fit = () => {
      const el = box.current
      if (!el) return
      el.style.height = 'auto'
      el.style.height = el.scrollHeight + 2 + 'px'
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [text])

  function onChange(e) {
    const next = e.target.value
    setText(next)
    latest.current = next
    unsaved.current = true
    keepNoteDraft(kit.id, phase.key, next)
    setStatus('idle')
    clearTimeout(timer.current)
    timer.current = setTimeout(send, NOTE_WAIT_MS)
  }

  const id = 'notes-' + number // one kit is open at a time, so the number is unique
  return (
    <div className="notes">
      <label className="notes__label" htmlFor={id}>{t('notesFor', { n: number })}</label>
      <textarea id={id} ref={box} className="notes__box" rows={2} value={text} readOnly={off}
        placeholder={off ? '' : t('notesPlaceholder')} onChange={onChange} onBlur={() => send()} />
      <p className="notes__state" aria-live="polite">
        {status === 'saving' && t('noteSaving')}
        {status === 'saved' && t('noteSaved')}
        {status === 'error' && <button type="button" className="note__btn" onClick={() => send()}>{t('noteError')}</button>}
      </p>
    </div>
  )
}

function Phase({ kit, phase, number, count, off }) {
  const { t } = useLang()
  const { toggleTick } = useKits()
  const ticked = new Set(kit.ticks)
  const keys = phaseKeys(phase)
  const done = keys.filter(k => ticked.has(k)).length
  const label = t('stepOf', { n: number, m: count }) + (phase.tool ? ' · ' + phase.tool : '')

  return (
    <section className={'phase phase--' + ((number - 1) % 3)} id={'phase-' + number} aria-label={label}>
      <header className="phase__head">
        <div className="phase__names">
          <p className="phase__label">{label}</p>
          <h2 className="phase__title">{phase.title}</h2>
        </div>
        {keys.length > 0 && <span className="phase__count">{done}/{keys.length}</span>}
      </header>
      <div className="phase__body">
        {(phase.steps || []).map(step => (
          <div key={step.key} className="step">
            <label className="step__row">
              <input type="checkbox" className="tick" checked={ticked.has(step.key)} disabled={off}
                onChange={() => toggleTick(kit.id, step.key)} />
              <span className="chip">{step.key}</span>
              <span className="step__text">{step.text}</span>
            </label>
            {step.cmd && <p className="cmd"><b>{step.cmd.label}</b>{' '}{step.cmd.text}</p>}
          </div>
        ))}
        {phase.checkpoint && (
          <label className="band band--green">
            <input type="checkbox" className="tick tick--light" checked={ticked.has(phase.checkpoint.key)} disabled={off}
              onChange={() => toggleTick(kit.id, phase.checkpoint.key)} />
            <span><b>{t('checkpoint', { n: number })}</b>{' '}{phase.checkpoint.text}</span>
          </label>
        )}
        {phase.watch && <p className="band band--amber"><b>{t('watchOut')}</b>{' '}{phase.watch}</p>}
        {phase.stop && <p className="band band--red"><b>{t('stop')}</b>{' '}{phase.stop}</p>}
        <PhaseNotes kit={kit} phase={phase} number={number} off={off} />
      </div>
    </section>
  )
}

export default function KitView({ kit, onBack, onAbout }) {
  const { t } = useLang()
  const { saved, notice, load } = useKits()
  const phases = kit.content?.phases || []

  // Opens at the big step you are on, not at the top every time.
  const startAt = useRef(progressOf(kit).current)
  useEffect(() => {
    if (startAt.current > 1) document.getElementById('phase-' + startAt.current)?.scrollIntoView({ block: 'start' })
    else window.scrollTo(0, 0)
  }, [])

  return (
    <div className="app">
      <LangStrip onAbout={onAbout} />
      <header className="bar">
        <button type="button" className="bar__icon bar__icon--lead" onClick={onBack} aria-label={t('back')}><IconBack size={22} /></button>
        <h1 className="bar__title bar__title--kit">{kit.title}</h1>
        <span className="pill pill--amber">v{kit.kit_version}</span>
      </header>
      <main className="body">
        {saved && <p className="note" role="status">{t('offlineKit')} <button type="button" className="note__btn" onClick={() => load(true)}>{t('retry')}</button></p>}
        {notice && <p className="note note--red" role="alert">{t(notice)}</p>}
        {phases.map((phase, i) => (
          <Phase key={phase.key} kit={kit} phase={phase} number={i + 1} count={phases.length} off={saved} />
        ))}
      </main>
    </div>
  )
}
