import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from './lib/i18n'
import { copyText } from './lib/copy'
import { noteDraft } from './lib/kits'
import { askText, botContext, exportText } from './lib/kitText'
import { askBot } from './lib/bot'
import { appendToNote } from './lib/noteAppend'
import { partsOf } from './lib/kitShape'
import Rich from './lib/richText'
import { kitFile, shareFileName, shareKitFile } from './lib/kitShare'

// The copy boxes of an open kit: Export (brief L25, Screen 9), Ask Claude
// (L27, Screen 12) and Share (L18, Screen 6). None of them saves anything.
// Ask the bot (Step 7) adds its answer to your notes only when you say so.

// The newest text of a big step's notes box: typed text that has not
// reached the server yet comes first.
function noteGetter(kit) {
  return (phase) => {
    const draft = noteDraft(kit.id, phase.key)
    if (draft !== null) return draft
    const notes = kit.notes || {}
    const kept = Object.prototype.hasOwnProperty.call(notes, phase.key) ? notes[phase.key] : ''
    return typeof kept === 'string' ? kept : ''
  }
}

// hold: the sheet is waiting for an answer, so Escape and a tap beside it
// don't close it and throw the answer away (Close still does).
export function Sheet({ id, title, body, onClose, hold = false, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !hold) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, hold])
  return (
    <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget && !hold) onClose() }}>
      <div className="sheet sheet--tall" role="dialog" aria-modal="true" aria-labelledby={id}>
        <p className="sheet__title" id={id}>{title}</p>
        <p className="sheet__body">{body}</p>
        {children}
      </div>
    </div>
  )
}

export function CopyRow({ getText, onClose, focusCancel }) {
  const { t } = useLang()
  const [state, setState] = useState('idle') // idle | done | failed
  async function onCopy() {
    setState((await copyText(getText())) ? 'done' : 'failed')
  }
  return (
    <>
      {state === 'done' && <p className="band band--green copied" role="status">{t('copied')}</p>}
      {state === 'failed' && <p className="band band--red copied" role="alert">{t('copyFailed')}</p>}
      <div className="sheet__row">
        <button type="button" className="btn btn--cream" autoFocus={focusCancel} onClick={onClose}>{state === 'done' ? t('close') : t('cancel')}</button>
        <button type="button" className="btn btn--amber" onClick={onCopy}>{t('copyText')}</button>
      </div>
    </>
  )
}

// Share makes a kit file with the kit, its pictures, and your ticks and
// notes (P9, Bravo), and hands it to the phone's share sheet.
export function ShareSheet({ kit, onClose }) {
  const { t } = useLang()
  const [state, setState] = useState('idle') // idle | shared | saved | copied | failed
  const name = shareFileName(kit)
  // Made once per change to the kit, not on every redraw.
  const { text, counts, problem } = useMemo(() => kitFile(kit, noteGetter(kit)), [kit])
  async function onShare() {
    // Nothing is awaited before the share sheet opens: the phone allows it
    // only straight from the tap.
    const how = await shareKitFile(name, text)
    setState(how === 'cancelled' ? 'idle' : how)
  }
  async function onCopy() { setState((await copyText(text)) ? 'copied' : 'failed') }
  const done = state === 'shared' || state === 'saved' || state === 'copied'
  return (
    <Sheet id="share-title" title={t('shareTitle')} body={t('shareBody')} onClose={onClose}>
      <p className="sheet__body">{counts.ticks || counts.notes ? t('shareCarries', counts) : t('shareCarriesBare')}</p>
      {Array.isArray(kit.content?.files) && kit.content.files.length > 0 && <p className="sheet__body">{t('shareFilesNote')}</p>}
      <p className="sharefile"><span>{t('shareFile')}</span> <b>{name}</b></p>
      {problem && <p className="band band--red copied" role="alert">{t(problem === 'tooBig' ? 'shareTooBig' : 'shareNoPictures')}</p>}
      {state === 'shared' && <p className="band band--green copied" role="status">{t('shareDone')}</p>}
      {state === 'saved' && <p className="band band--green copied" role="status">{t('shareSaved', { name })}</p>}
      {state === 'copied' && <p className="band band--green copied" role="status">{t('shareCopied')}</p>}
      {state === 'failed' && <p className="band band--red copied" role="alert">{t('shareFailed')}</p>}
      <div className="sheet__row">
        <button type="button" className="btn btn--cream" autoFocus onClick={onClose}>{done ? t('close') : t('cancel')}</button>
        <button type="button" className="btn btn--amber" disabled={!!problem} onClick={onShare}>{t('shareMake')}</button>
      </div>
      {!problem && <button type="button" className="linkbtn sharecopy" onClick={onCopy}>{t('shareAsText')}</button>}
    </Sheet>
  )
}

export function ExportSheet({ kit, numbers, count, onClose }) {
  const { t } = useLang()
  const text = exportText(kit, numbers, count, t, noteGetter(kit))
  const getText = useCallback(() => text, [text])
  return (
    <Sheet id="export-title" title={t('exportTitle')} body={t('exportBody')} onClose={onClose}>
      <pre className="copybox">{text}</pre>
      {/* key: when the text changes (a tick arrived), an earlier "Copied" no longer holds */}
      <CopyRow key={text} getText={getText} onClose={onClose} focusCancel />
    </Sheet>
  )
}

export function AskSheet({ kit, slot, numbers, count, onClose }) {
  const { t } = useLang()
  const [question, setQuestion] = useState('')
  // The preview shows exactly what is copied, question included, so the
  // whole text can still be copied by hand if the phone refuses.
  const full = askText(kit, slot, numbers, count, t, noteGetter(kit)) + question.trim() + '\n'
  return (
    <Sheet id="ask-title" title={t('askTitle')} body={t('askBody')} onClose={onClose}>
      <label className="notes__label" htmlFor="ask-question">{t('askLabel')}</label>
      <textarea id="ask-question" className="notes__box ask__box" rows={3} value={question}
        placeholder={t('askPlaceholder')} onChange={(e) => setQuestion(e.target.value)} />
      <pre className="copybox">{full}</pre>
      {/* key: a changed question means an earlier "Copied" no longer holds */}
      <CopyRow key={full} getText={() => full} onClose={onClose} />
    </Sheet>
  )
}

// Ask the bot about one big step (Step 7, P17 Alpha). It knows the kit and
// that big step with your ticks and notes. It never changes the kit; an
// answer you keep is added to the end of your notes for that step.
// A notes box shows plain text, so the answer's marks are taken off.
const unmarked = (text) => String(text).replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1')

export function BotSheet({ kit, slot, numbers, count, onClose }) {
  const { lang, t } = useLang()
  const [question, setQuestion] = useState('')
  const [state, setState] = useState('idle') // idle | asking | answered | kept | failed
  const [answer, setAnswer] = useState(null) // { question, text }
  const [error, setError] = useState(null)
  const [copy, setCopy] = useState('idle') // idle | done | failed
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  // The big step this sheet was opened on, by its key, so a kit update
  // meanwhile can't move a kept answer to another step.
  const [phaseKey] = useState(() => partsOf(kit.content?.phases)[slot]?.key)
  const phase = partsOf(kit.content?.phases).find(p => p.key === phaseKey)
  const at = partsOf(kit.content?.phases).findIndex(p => p.key === phaseKey)
  const where = at < 0 ? '' : numbers[at] === null ? t('onlyIf', { what: phase.only_if }) : t('stepOf', { n: numbers[at], m: count })
  async function onAsk() {
    const q = question.trim()
    if (!q || state === 'asking' || at < 0) return
    setState('asking')
    setError(null)
    setCopy('idle')
    const reply = await askBot({ mode: 'ask', lang, question: q, context: botContext(kit, at, numbers, count, t, noteGetter(kit)) })
    if (!alive.current) return
    if (reply.ok) { setAnswer({ question: q, text: reply.text }); setState('answered') }
    else { setError(reply.error); setState('failed') }
  }
  function onKeep() {
    if (!answer || !phase) return
    const took = appendToNote(kit.id, phase.key, t('botNoteHead', { q: answer.question }) + '\n' + unmarked(answer.text))
    if (took) setState('kept')
    else { setError('botKeepFailed'); setState('failed') }
  }
  async function onCopy() { setCopy((await copyText(answer.text)) ? 'done' : 'failed') }
  return (
    <Sheet id="bot-title" title={t('botAskTitle')} body={where + '. ' + t('botAskBody')} onClose={onClose} hold={state === 'asking'}>
      <label className="notes__label" htmlFor="bot-ask">{t('askLabel')}</label>
      <textarea id="bot-ask" className="notes__box ask__box" rows={3} value={question} maxLength={2000}
        placeholder={t('botAskPlaceholder')} readOnly={state === 'asking'} onChange={(e) => { setQuestion(e.target.value); if (state === 'kept') setState('answered') }} />
      <button type="button" className="btn btn--amber botask__go" disabled={state === 'asking' || !question.trim()} onClick={onAsk}>{t('botAskSend')}</button>
      {state === 'asking' && <p className="sheet__body" role="status">{t('botThinking')}</p>}
      {error && <p className="band band--red copied" role="alert">{t(error)}</p>}
      {answer && (
        <div className="botanswer" role="status">
          <p className="botanswer__q">{answer.question}</p>
          <p className="botanswer__a"><Rich text={answer.text} /></p>
        </div>
      )}
      {state === 'kept' && <p className="band band--green copied" role="status">{t('botKept')}</p>}
      {copy === 'done' && <p className="band band--green copied" role="status">{t('botCopied')}</p>}
      {copy === 'failed' && <p className="band band--red copied" role="alert">{t('copyFailed')}</p>}
      <div className="sheet__row">
        <button type="button" className="btn btn--cream" onClick={onClose}>{t('close')}</button>
        {answer && <button type="button" className="btn btn--navy" disabled={state === 'kept' || state === 'asking'} onClick={onKeep}>{t('botKeep')}</button>}
      </div>
      {answer && <button type="button" className="linkbtn sharecopy" onClick={onCopy}>{t('botCopy')}</button>}
    </Sheet>
  )
}
