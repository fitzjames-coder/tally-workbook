import { useCallback, useEffect, useState } from 'react'
import { useLang } from './lib/i18n'
import { copyText } from './lib/copy'
import { noteDraft } from './lib/kits'
import { askText, exportText } from './lib/kitText'

// The two copy boxes of an open kit: Export (brief L25, Screen 9) and
// Ask Claude (L27, Screen 12). Both only copy text; nothing is saved.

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

function Sheet({ id, title, body, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sheet sheet--tall" role="dialog" aria-modal="true" aria-labelledby={id}>
        <p className="sheet__title" id={id}>{title}</p>
        <p className="sheet__body">{body}</p>
        {children}
      </div>
    </div>
  )
}

function CopyRow({ getText, onClose, focusCancel }) {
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
