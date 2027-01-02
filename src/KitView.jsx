import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang, wordsIn } from './lib/i18n'
import { useKits } from './KitsContext'
import { countedKeys, dropNoteDraft, isUnreachable, keepNoteDraft, listOf, noteDraft, noteSendDone, partsOf, progressOf, saveNote } from './lib/kits'
import { SAMPLE_SOURCE } from './lib/sampleKit'
import Rich from './lib/richText'
import LangStrip from './components/LangStrip'
import { IconAsk, IconBack, IconBot, IconCopy, IconFolder, IconLock, IconShare } from './components/Icons'
import { copyText } from './lib/copy'
import { AskSheet, BotSheet, ExportSheet, ShareSheet } from './CopySheets'
import { listenForAppend } from './lib/noteAppend'
import { FileButtons, FilesBox } from './Files'
import ModelTile from './ModelTile'
import Picture from './Picture'
import Listen, { useStopOnLeave } from './Listen'
import { headWords, phaseWords, plain as plainText } from './lib/speak'
import { lineTag, linesInOrder, linesOfGonePhase, phasesInOrder } from './lib/kitUpdate'

// One open kit, laid out from the kit format (docs/kit-format.md).
// The instructions are read-only: the only things that change here are
// the ticks and the notes box under each big step.

const NOTE_WAIT_MS = 900 // a note is sent this long after the last keystroke
const LANG_LABEL = { en: 'langEn', de: 'langDe' }
const LEVEL_LABEL = { simple: 'levelSimple', concise: 'levelConcise', detailed: 'levelDetailed' }
const isWebLink = (url) => /^https?:\/\//i.test(url || '')

// slot: this big step's place on the screen. label: what the box is called.
export function PhaseNotes({ kit, phase, slot, label, off }) {
  const { t } = useLang()
  const { noteSaved, lostConnection, flag, hasKit, recount, syncNo } = useKits()
  // Looked up as the kit's own entry only, whatever the big step is called.
  const kept = Object.prototype.hasOwnProperty.call(kit.notes || {}, phase.key) ? kit.notes[phase.key] : ''
  const onServer = typeof kept === 'string' ? kept : ''
  // Text typed earlier that never reached the server comes back first.
  const [unsent] = useState(() => noteDraft(kit.id, phase.key))
  const [text, setText] = useState(unsent ?? onServer)
  // idle | saving | saved | error | waiting (no connection: kept on the phone, sent when back)
  const [status, setStatus] = useState(unsent === null ? 'idle' : off ? 'waiting' : 'error')
  const offNow = useRef(off)
  offNow.current = off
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
    // No connection: the text stays on the phone and goes once the
    // connection is back (P14). Nothing is tried, so nothing fails.
    if (offNow.current) { if (alive.current) setStatus('waiting'); return }
    saving.current = true
    // A background send of this very note goes first, so the newer text here lands last.
    await noteSendDone(kit.id, phase.key)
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
        recount()
      } catch (err) {
        unsaved.current = true // whatever the box holds by now still has to go
        failed = true
        if (isUnreachable(err)) { lostConnection(); offNow.current = true; if (alive.current) setStatus('waiting'); failed = false; break }
        // The kit is closed: say so on the list, unless the kit itself was deleted meanwhile.
        if (!alive.current && hasKit(kit.id)) flag('errNoteLater')
      }
    }
    saving.current = false
    if (alive.current) setStatus(failed ? 'error' : unsaved.current ? (offNow.current ? 'waiting' : 'idle') : 'saved')
  }, [kit.id, phase.key, noteSaved, lostConnection, flag, hasKit, recount])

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
  }, [off, send, syncNo])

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

  // A bot answer kept as a note (Step 7) is added at the end of the box and
  // saved straight away, through the same path as typing.
  useEffect(() => listenForAppend(kit.id, phase.key, (add) => {
    const now = latest.current
    const next = now.trim() ? now.replace(/\s+$/, '') + '\n\n' + add : add
    setText(next)
    latest.current = next
    unsaved.current = true
    keepNoteDraft(kit.id, phase.key, next)
    recount()
    setStatus('idle')
    send()
  }), [kit.id, phase.key, send, recount])

  function onChange(e) {
    const next = e.target.value
    setText(next)
    latest.current = next
    unsaved.current = true
    keepNoteDraft(kit.id, phase.key, next)
    recount()
    setStatus(offNow.current ? 'waiting' : 'idle')
    clearTimeout(timer.current)
    timer.current = setTimeout(send, NOTE_WAIT_MS)
  }

  const id = 'notes-' + slot // one kit is open at a time, so the place is unique
  return (
    <div className="notes">
      <label className="notes__label" htmlFor={id}>{label}</label>
      <textarea id={id} ref={box} className="notes__box" rows={2} value={text}
        placeholder={t('notesPlaceholder')} onChange={onChange} onBlur={() => send()} />
      <p className="notes__state" aria-live="polite">
        {status === 'saving' && t('noteSaving')}
        {status === 'saved' && t('noteSaved')}
        {status === 'error' && <button type="button" className="note__btn" onClick={() => send()}>{t('noteError')}</button>}
        {status === 'waiting' && t('noteWaiting')}
      </p>
    </div>
  )
}

// The opening part of a kit: where it came from, what it is for, what you
// need, and anything that holds for the whole kit.
function KitHead({ kit }) {
  const { t } = useLang()
  const c = kit.content || {}
  const facts = [
    kit.source === SAMPLE_SOURCE ? t('sourceSample') : kit.source ? t('fromSource', { source: kit.source }) : null,
    LANG_LABEL[kit.language] ? t(LANG_LABEL[kit.language]) : null,
    LEVEL_LABEL[c.level] ? t(LEVEL_LABEL[c.level]) : null,
  ].filter(Boolean).join(' · ')
  const needs = listOf(c.needs)
  const notes = listOf(c.notes)
  if (!kit.group_name && !facts && !c.summary && needs.length === 0 && notes.length === 0 && !c.watch && !c.stop) return null
  return (
    <section className="khead" aria-label={kit.title}>
      <Listen id="head" lang={kit.language} label={t('listenHead')} words={() => headWords(kit, wordsIn(kit.language))} />
      {kit.group_name && <p className="khead__group"><span className="gpill gpill--static"><IconFolder size={14} /> {kit.group_name}</span></p>}
      {facts && <p className="khead__facts">{facts}</p>}
      {c.summary && <p className="khead__sum"><Rich text={c.summary} /></p>}
      {needs.length > 0 && (
        <>
          <h2 className="khead__label">{t('youNeed')}</h2>
          <ul>{needs.map((line, i) => <li key={i}><Rich text={line} /></li>)}</ul>
        </>
      )}
      {notes.length > 0 && (
        <>
          <h2 className="khead__label">{t('kitNotes')}</h2>
          <ul>{notes.map((line, i) => <li key={i}><Rich text={line} /></li>)}</ul>
        </>
      )}
      {c.watch && <p className="band band--amber"><b>{t('watchOut')}</b>{' '}<Rich text={c.watch} /></p>}
      {c.stop && <p className="band band--red"><b>{t('stop')}</b>{' '}<Rich text={c.stop} /></p>}
    </section>
  )
}

// The tag on a line that is new or changed in the latest version (4e).
function VersionTag({ kit, lineKey }) {
  const { t } = useLang()
  const tag = lineTag(kit.content, lineKey)
  if (!tag) return null
  const version = kit.content.update.to
  const word = { added: 'tagNew', changed: 'tagChanged', back: 'tagBack' }[tag]
  return <span className={'vtag vtag--' + (tag === 'back' ? 'changed' : tag)}>{t(word, { version })}</span>
}

// A line the newer version no longer has: crossed out, in its old place.
// Its tick, if it had one, still shows, but it can't be changed and counts nothing.
function GoneLine({ line, ticked }) {
  const { t } = useLang()
  const key = String(line.key)
  const tag = t('tagRemoved', { version: String(line.version ?? '') })
  const words = String(line.text ?? '')
  const isCheck = line.kind === 'checkpoint'
  return (
    <div className="step step--gone">
      <div className="step__row">
        <input type="checkbox" className="tick tick--gone" checked={ticked.has(key)} disabled readOnly
          aria-label={key + ' ' + (isCheck ? t('checkpointWord') + ': ' : '') + words + ' · ' + tag} />
        <span className="chip chip--gone" aria-hidden="true">{key}</span>
        <span className="step__text" aria-hidden="true">
          <del>{isCheck && <b>{t('checkpointWord')}: </b>}<Rich text={words} /></del>
          <span className="vtag vtag--removed">{tag}</span>
        </span>
      </div>
    </div>
  )
}

// A whole big step the newer version no longer has.
function GonePhase({ kit, gone }) {
  const { t } = useLang()
  const ticked = new Set(kit.ticks)
  const lines = linesOfGonePhase(kit.content, gone.key)
  const title = String(gone.title ?? gone.key)
  const note = Object.prototype.hasOwnProperty.call(kit.notes || {}, gone.key) && typeof kit.notes[gone.key] === 'string' ? kit.notes[gone.key].trim() : ''
  return (
    <section className="phase phase--gone" aria-label={t('removedPhase') + ': ' + title}>
      <header className="phase__head">
        <div className="phase__names">
          <p className="phase__label">{t('removedPhase')} · {t('tagRemoved', { version: String(gone.version ?? '') })}</p>
          <h2 className="phase__title"><del>{title}</del></h2>
        </div>
      </header>
      <div className="phase__body">
        {lines.map(line => <GoneLine key={line.key} line={line} ticked={ticked} />)}
        {note && (
          <div className="notes">
            <p className="notes__label">{t('notesForTitle', { title })}</p>
            <p className="notes__kept">{note}</p>
          </div>
        )}
      </div>
    </section>
  )
}

// slot:   this big step's place on the screen, counted from 0
// number: its place among the big steps that count, from 1; null for an
//         "only if" big step, which can be ticked but counts nothing
function Phase({ kit, phase, slot, number, count, off, onAsk, onBot }) {
  const { t } = useLang()
  const { toggleTick, busyId } = useKits()
  const clearing = busyId === kit.id // Start over (Step 12) or Keep is being saved: no ticks meanwhile
  const ticked = new Set(kit.ticks)
  const optional = number === null
  const counted = countedKeys(phase)
  const done = counted.filter(k => ticked.has(k)).length
  const lead = optional ? t('onlyIf', { what: phase.only_if }) : t('stepOf', { n: number, m: count })
  const label = lead + (phase.tool ? ' · ' + phase.tool : '')
  const name = optional ? phase.key : number // what its checkpoint and its notes box call it
  // Lines a newer version took out stay in their old places, crossed out.
  const stepByKey = new Map(partsOf(phase.steps).map(st => [st.key, st]))
  const order = linesInOrder(kit.content, phase)

  return (
    <section className={'phase ' + (optional ? 'phase--opt' : 'phase--' + ((number - 1) % 3))}
      id={optional ? 'phase-opt-' + slot : 'phase-' + number} aria-label={label}>
      <header className="phase__head">
        <div className="phase__names">
          <p className="phase__label">{label}</p>
          <h2 className="phase__title">{phase.title}</h2>
        </div>
        {optional && <span className="phase__count">{t('notCounted')}</span>}
        {!optional && counted.length > 0 && <span className="phase__count">{done}/{counted.length}</span>}
      </header>
      <div className="phase__body">
        <div className="phase__tools">
          <button type="button" className="ask" onClick={() => onAsk(slot)}>
            <IconAsk size={16} /> {optional ? t('askAboutOpt', { title: phase.title }) : t('askAbout', { n: number })}
          </button>
          <button type="button" className="ask" onClick={() => onBot(slot)}>
            <IconBot size={16} /> {optional ? t('botAboutOpt', { title: phase.title }) : t('botAbout', { n: number })}
          </button>
          <Listen id={'phase-' + phase.key} lang={kit.language} label={t('listenTo', { what: label })} words={() => {
            // Read in the kit's own language, labels included.
            const tk = wordsIn(kit.language)
            const lead2 = optional ? tk('onlyIf', { what: plainText(phase.only_if) }) : tk('stepOf', { n: number, m: count })
            return phaseWords(phase, lead2 + (phase.tool ? ' · ' + plainText(phase.tool) : ''), tk)
          }} />
        </div>
        {(phase.input || phase.output) && (
          <p className="phase__io">
            {phase.input && <span><b>{t('input')}:</b> <Rich text={phase.input} /></span>}
            {phase.output && <span><b>{t('output')}:</b> <Rich text={phase.output} /></span>}
          </p>
        )}
        {phase.intro && <p className="phase__intro"><Rich text={phase.intro} /></p>}
        {phase.picture && <Picture kit={kit} name={phase.picture} />}
        {phase.model && <ModelTile kit={kit} name={phase.model} />}
        <FileButtons content={kit.content} refs={phase.files} />
        {order.map(item => {
          if (item.gone) return <GoneLine key={'gone-' + item.gone.key} line={item.gone} ticked={ticked} />
          const step = stepByKey.get(item.live)
          if (!step) return null
          const boxes = Array.isArray(step.boxes) ? step.boxes : step.cmd ? [step.cmd] : [] // cmd: kits saved before the format was ruled
          return (
            <div key={step.key} className="step">
              <label className="step__row">
                <input type="checkbox" className={'tick' + (step.only_if ? ' tick--opt' : '')} checked={ticked.has(step.key)} disabled={clearing}
                  onChange={() => toggleTick(kit.id, step.key)} />
                <span className="chip">{step.key}</span>
                <span className="step__text">
                  {step.only_if && <span className="iftag">{t('onlyIf', { what: step.only_if })}</span>}
                  <Rich text={step.text} />
                  <VersionTag kit={kit} lineKey={step.key} />
                </span>
              </label>
              {boxes.map((box, i) => <CmdBox key={i} box={box} />)}
              {step.picture && <Picture kit={kit} name={step.picture} />}
              {step.model && <ModelTile kit={kit} name={step.model} />}
              <FileButtons content={kit.content} refs={step.files} />
            </div>
          )
        })}
        {phase.table && (
          <div className="ktable">
            {listOf(phase.table.rows).map((row, r) => (
              <p key={r} className="ktable__row">
                <b><Rich text={listOf(row)[0]} /></b>
                {listOf(row).slice(1).map((cell, c) => cell && (
                  <span key={c}><i>{listOf(phase.table.head)[c + 1]}:</i> <Rich text={cell} /></span>
                ))}
              </p>
            ))}
          </div>
        )}
        {phase.checkpoint && (
          <label className="band band--green">
            <input type="checkbox" className="tick tick--light" checked={ticked.has(phase.checkpoint.key)} disabled={clearing}
              onChange={() => toggleTick(kit.id, phase.checkpoint.key)} />
            <span>
              <b>{t('checkpoint', { n: name })}</b>{' '}<Rich text={phase.checkpoint.text} />
              <VersionTag kit={kit} lineKey={phase.checkpoint.key} />
              {listOf(phase.checkpoint.items).length > 0 && (
                <span className="band__items" role="list">
                  {listOf(phase.checkpoint.items).map((item, i) => <span key={i} className="band__item" role="listitem"><Rich text={item} /></span>)}
                </span>
              )}
            </span>
          </label>
        )}
        {phase.watch && <p className="band band--amber"><b>{t('watchOut')}</b>{' '}<Rich text={phase.watch} /></p>}
        {phase.stop && <p className="band band--red"><b>{t('stop')}</b>{' '}<Rich text={phase.stop} /></p>}
        {phase.note && <p className="band band--note"><b>{t('note')}</b>{' '}<Rich text={phase.note} /></p>}
        <PhaseNotes kit={kit} phase={phase} slot={slot} off={off}
          label={optional ? t('notesForTitle', { title: phase.title }) : t('notesFor', { n: number })} />
      </div>
    </section>
  )
}

// The band under the top bar after a newer version came in (4e, Screen 3).
function UpdateBand({ kit }) {
  const { lang, t } = useLang()
  const u = kit.content?.update
  if (!u || typeof u !== 'object' || typeof u.to !== 'string' || !u.to) return null
  const when = new Date(u.at)
  const today = new Date()
  const date = isNaN(when) ? '' : when.toDateString() === today.toDateString() ? t('updatedToday2') : when.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB')
  const removed = (Array.isArray(kit.content.removed) ? kit.content.removed : []).filter(r => r && r.version === u.to).length
  const size = (v) => (Array.isArray(v) ? v.length : 0)
  const counts = { removed, added: size(u.added), changed: size(u.changed) + size(u.back) }
  return (
    <p className="kupdate" role="status">
      <b>{date ? t('updatedBanner', { date, from: String(u.from ?? ''), to: u.to }) : t('versionStep', { from: String(u.from ?? ''), to: u.to })}</b>
      <span>{t('updateCounts', counts)}</span>
    </p>
  )
}

// A dark box (Step 12): one tap copies exactly its text, for pasting
// somewhere else, such as a terminal.
function CmdBox({ box }) {
  const { t } = useLang()
  const [state, setState] = useState('idle') // idle | done | failed
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const text = typeof box.text === 'string' ? box.text : String(box.text ?? '')
  async function onCopy() {
    const ok = await copyText(text)
    setState(ok ? 'done' : 'failed')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), 2500)
  }
  return (
    <div className="cmd cmd--copy">
      <p className="cmd__text">{box.label && <b>{box.label}</b>}{' '}{box.text}</p>
      <button type="button" className={'cmd__copy' + (state === 'done' ? ' is-done' : '')} onClick={onCopy}
        aria-label={t('cmdCopyAria', { what: box.label || text.slice(0, 40) })}>
        <IconCopy size={16} /> <span>{state === 'done' ? t('cmdCopied') : state === 'failed' ? t('cmdCopyFailed') : t('cmdCopy')}</span>
      </button>
    </div>
  )
}

// Keep and Start over (Step 12): a kept kit can't be deleted by accident
// and starts each run with clean ticks; its notes stay.
function KeepBar({ kit }) {
  const { lang, t } = useLang()
  const { saved, busyId, setKept, startOver } = useKits()
  const [asking, setAsking] = useState(null) // null | 'start' | 'unkeep'
  const kept = kit.content?.kept === true
  const locked = saved || busyId !== null
  const last = typeof kit.content?.last_run === 'string' && !Number.isNaN(Date.parse(kit.content.last_run)) ? new Date(kit.content.last_run) : null
  const when = last ? last.toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null
  const ticks = (kit.ticks || []).length
  if (!kept) {
    return (
      <div className="keep keep--off">
        <p className="keep__text">{t('keepOffText')}</p>
        <button type="button" className="btn btn--line keep__btn" disabled={locked} onClick={() => setKept(kit, true)}><IconLock size={16} /> {t('keepOn')}</button>
      </div>
    )
  }
  return (
    <div className="keep">
      <p className="keep__head"><IconLock size={16} /> <b>{t('keptTag')}</b> · {when ? t('lastRunAt', { when }) : t('neverRun')}</p>
      {asking === 'start' ? (
        <div className="keep__ask">
          <p>{ticks === 0 ? t('startOverAskNone') : ticks === 1 ? t('startOverAskOne') : t('startOverAsk', { n: ticks })}</p>
          <div className="keep__row">
            <button type="button" className="btn btn--cream" onClick={() => setAsking(null)}>{t('cancel')}</button>
            <button type="button" className="btn btn--amber" disabled={locked} onClick={async () => { if (await startOver(kit)) setAsking(null) }}>{t('startOver')}</button>
          </div>
        </div>
      ) : asking === 'unkeep' ? (
        <div className="keep__ask">
          <p>{t('keepOffAsk')}</p>
          <div className="keep__row">
            <button type="button" className="btn btn--cream" onClick={() => setAsking(null)}>{t('cancel')}</button>
            <button type="button" className="btn btn--navy" disabled={locked} onClick={async () => { if (await setKept(kit, false)) setAsking(null) }}>{t('keepOff')}</button>
          </div>
        </div>
      ) : (
        <div className="keep__row">
          <button type="button" className="btn btn--amber" disabled={locked} onClick={() => setAsking('start')}>{t('startOver')}</button>
          <button type="button" className="btn btn--line" disabled={locked} onClick={() => setAsking('unkeep')}>{t('keepOff')}</button>
        </div>
      )}
      {saved && <p className="keep__off">{t('keepNeedsSignal')}</p>}
    </div>
  )
}

export default function KitView({ kit, onBack, onAbout, fromUpdate = false }) {
  const { t } = useLang()
  useStopOnLeave()
  const { saved, notice, load, waiting } = useKits()
  const phases = partsOf(kit.content?.phases)
  const links = partsOf(kit.content?.links).filter(l => isWebLink(l.url))
  // Big steps that count are numbered 1, 2, 3; "only if" ones get no number.
  const count = phases.filter(p => !p.only_if).length
  let counter = 0
  const numbers = phases.map(p => (p.only_if ? null : ++counter))
  const slotOf = new Map(phases.map((p, i) => [p.key, i]))
  const [sheet, setSheet] = useState(null) // null | 'export' | 'share' | the place of the big step asked about | { bot: that place }
  const onBot = useCallback((slot) => setSheet({ bot: slot }), [])
  const closeSheet = useCallback(() => setSheet(null), [])

  // Opens at the big step you are on, not at the top every time. Straight
  // after an update it opens at the top, where the update band is.
  const startAt = useRef(fromUpdate ? 1 : progressOf(kit).current)
  // Pictures above that big step can finish loading after the jump and
  // push it down, so for a short while the place is kept, until you scroll.
  useEffect(() => {
    if (startAt.current <= 1) { window.scrollTo(0, 0); return undefined }
    const go = () => document.getElementById('phase-' + startAt.current)?.scrollIntoView({ block: 'start' })
    go()
    let keep = true
    const stop = () => { keep = false }
    const onLoad = (e) => { if (keep && e.target?.tagName === 'IMG') go() }
    document.addEventListener('load', onLoad, true)
    const opts = { passive: true }
    window.addEventListener('touchstart', stop, opts)
    window.addEventListener('wheel', stop, opts)
    window.addEventListener('keydown', stop)
    const timer = setTimeout(stop, 4000)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('load', onLoad, true)
      window.removeEventListener('touchstart', stop, opts)
      window.removeEventListener('wheel', stop, opts)
      window.removeEventListener('keydown', stop)
    }
  }, [])

  return (
    <div className="app">
      <LangStrip onAbout={onAbout} />
      <header className="bar">
        <button type="button" className="bar__icon bar__icon--lead" onClick={onBack} aria-label={t('back')}><IconBack size={22} /></button>
        <h1 className="bar__title bar__title--kit">{kit.title}</h1>
        <button type="button" className="bar__icon" onClick={() => setSheet('share')} aria-label={t('shareBtn')}><IconShare size={20} /></button>
        <button type="button" className="bar__icon" onClick={() => setSheet('export')} aria-label={t('exportBtn')}><IconCopy size={20} /></button>
        <span className="pill pill--amber">v{kit.kit_version}</span>
      </header>
      <main className="body">
        {saved && <p className="note" role="status">{waiting ? t('offlineKitWaiting', { n: waiting }) : t('offlineKit')} <button type="button" className="note__btn" onClick={() => load(true)}>{t('retry')}</button></p>}
        {notice && <p className="note note--red" role="alert">{t(notice)}</p>}
        <UpdateBand kit={kit} />
        <KeepBar kit={kit} />
        <KitHead kit={kit} />
        <FilesBox content={kit.content} />
        {phasesInOrder(kit.content, phases).map(item => {
          if (item.gone) return <GonePhase key={'gone-' + item.gone.key} kit={kit} gone={item.gone} />
          const i = slotOf.get(item.live)
          return i === undefined ? null : <Phase key={item.live} kit={kit} phase={phases[i]} slot={i} number={numbers[i]} count={count} off={saved} onAsk={setSheet} onBot={onBot} />
        })}
        {phases.length > 0 && (
          <>
            <button type="button" className="btn btn--navy kexport" onClick={() => setSheet('export')}><IconCopy size={18} /> {t('exportBtn')}</button>
            <button type="button" className="btn btn--line kshare" onClick={() => setSheet('share')}><IconShare size={18} /> {t('shareBtn')}</button>
          </>
        )}
        {links.length > 0 && (
          <section className="card sources" aria-labelledby="sources-title">
            <h2 className="card__title" id="sources-title">{t('sources')}</h2>
            <ul>{links.map((link, i) => <li key={i}><a href={link.url} target="_blank" rel="noopener noreferrer">{link.label || link.url}</a></li>)}</ul>
          </section>
        )}
      </main>
      {sheet === 'export' && <ExportSheet kit={kit} numbers={numbers} count={count} onClose={closeSheet} />}
      {sheet === 'share' && <ShareSheet kit={kit} onClose={closeSheet} />}
      {typeof sheet === 'number' && phases[sheet] && <AskSheet kit={kit} slot={sheet} numbers={numbers} count={count} onClose={closeSheet} />}
      {sheet?.bot !== undefined && phases[sheet.bot] && <BotSheet kit={kit} slot={sheet.bot} numbers={numbers} count={count} onClose={closeSheet} />}
    </div>
  )
}
