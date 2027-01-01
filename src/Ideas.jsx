import { useCallback, useEffect, useRef, useState } from 'react'
import { useKits } from './KitsContext'
import { useLang } from './lib/i18n'
import { copyText } from './lib/copy'
import { compareVersions } from './lib/kitUpdate'
import { MAX_KIT_CHARS } from './lib/kitFormat'
import { IDEA_CHEW_MARK, IDEA_MARK, LANGS, ideaChewText, ideaRequest, ideaRoadmapPrompt } from './lib/aiPrompt'
import { IDEA_STATES, ideaJson, ideaState, isIdea, newerIdea, readIdea, rowFromIdea } from './lib/ideaFormat'
import LangStrip from './components/LangStrip'
import { IconBack, IconCopy, IconFile, IconImport, IconPaste } from './components/Icons'
import { Sheet } from './CopySheets'

// The idea bank (Step 16, sketch approved 1 Jan 2027): the Ideas side of the
// Roadmap tab, one open idea, and New idea.

const STATE_LABEL = { banked: 'ideaBanked', chewing: 'ideaChewing', promoted: 'ideaPromoted', rejected: 'ideaRejected' }
// The shared readers and savers speak of kits; here it is an idea.
const AS_IDEA = { errKitEmpty: 'errIdeaEmpty', errKitTooBig: 'errIdeaTooBig', errKitNewer: 'errIdeaNewer', errKitStale: 'errIdeaStale', errKitGone: 'errIdeaGone' }
const asIdea = (key) => AS_IDEA[key] || key
const langOf = (idea, lang) => (LANGS.includes(idea.language) ? idea.language : lang)

function StatePill({ state }) {
  const { t } = useLang()
  return <span className={'istate istate--' + state}>{t(STATE_LABEL[state])}</span>
}

function IdeaCard({ idea, onOpen }) {
  const { t } = useLang()
  const state = ideaState(idea)
  return (
    <button type="button" className={'idea idea--' + state} onClick={() => onOpen(idea)}>
      <span className="idea__main">
        <span className="idea__title">{idea.title}</span>
        <span className="idea__meta">{['v' + idea.kit_version, idea.source && t('fromSource', { source: idea.source })].filter(Boolean).join(' · ')}</span>
      </span>
      <StatePill state={state} />
    </button>
  )
}

// Chewing first, then banked, then promoted; newest change first within each.
// Rejected ones sit in a drawer that is closed until it is tapped.
export function IdeaList({ ideas, drawer, onDrawer, onOpen }) {
  const { t } = useLang()
  const rejected = ideas.filter(k => ideaState(k) === 'rejected')
  const live = IDEA_STATES.filter(s => s !== 'rejected').flatMap(s => ideas.filter(k => ideaState(k) === s))
  return (
    <>
      {live.length === 0 && <div className="card"><p className="card__title">{t('ideaEmptyTitle')}</p><p className="card__meta">{t('ideaEmptyBody')}</p></div>}
      {live.map(k => <IdeaCard key={k.id} idea={k} onOpen={onOpen} />)}
      {rejected.length > 0 && (
        <div className="idrawer">
          <button type="button" className="idrawer__btn" aria-expanded={drawer} aria-controls="idea-drawer" onClick={() => onDrawer(!drawer)}>
            <span>{t('ideaDrawer', { n: rejected.length })}</span>
            <svg className={'idrawer__arrow' + (drawer ? ' is-open' : '')} width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <div id="idea-drawer" hidden={!drawer}>{drawer && rejected.map(k => <IdeaCard key={k.id} idea={k} onOpen={onOpen} />)}</div>
        </div>
      )}
    </>
  )
}

export function IdeaView({ idea, onBack, onAbout }) {
  const { lang, t } = useLang()
  const { saved, busyId, notice, load, setIdeaState, remove } = useKits()
  const [said, setSaid] = useState(null) // a key of the strings table: what was copied, or that it failed
  const [asking, setAsking] = useState(false)
  const line = useRef(null)
  const stopAsking = useCallback(() => setAsking(false), [])
  const state = ideaState(idea)
  const c = idea.content
  const locked = saved || busyId !== null

  async function onChew() {
    const ok = await copyText(ideaChewText(ideaJson(idea), idea.kit_version, langOf(idea, lang)))
    setSaid(ok ? 'ideaChewCopied' : 'aiCopyFailed')
  }
  // Copying must come straight from the tap, so it goes first; the idea is
  // marked only once the prompt is really on the clipboard.
  async function onPromote() {
    const ok = await copyText(ideaRoadmapPrompt(ideaJson(idea), langOf(idea, lang)))
    setSaid(ok ? 'ideaPromoteCopied' : 'aiCopyFailed')
    if (ok && state !== 'promoted' && !locked) { await setIdeaState(idea, 'promoted'); line.current?.focus() }
  }
  // The tapped button goes grey or away, so the screen reader's place moves to the state line.
  const to = async (next) => { setSaid(null); await setIdeaState(idea, next); line.current?.focus() }

  return (
    <div className="app">
      <LangStrip onAbout={onAbout} />
      <header className="bar">
        <button type="button" className="bar__icon bar__icon--lead" onClick={onBack} aria-label={t('back')}><IconBack size={22} /></button>
        <h1 className="bar__title bar__title--kit">{idea.title}</h1>
        <span className="pill pill--amber">v{idea.kit_version}</span>
      </header>
      <main className="body">
        {saved && <p className="note" role="status">{t('ideaOffline')} <button type="button" className="note__btn" onClick={() => load(true)}>{t('retry')}</button></p>}
        {notice && <p className="note note--red" role="alert">{t(asIdea(notice))}</p>}
        <p className="iview__top" ref={line} tabIndex={-1} role="status"><StatePill state={state} />{idea.source && <span>{t('fromSource', { source: idea.source })}</span>}</p>
        <section className="card iview" aria-label={idea.title}>
          <h2>{t('ideaWhat')}</h2><p>{c.what}</p>
          {c.why && <><h2>{t('ideaWhy')}</h2><p>{c.why}</p></>}
          {Array.isArray(c.details) && c.details.length > 0 && <><h2>{t('ideaDetails')}</h2><ul>{c.details.map((d, i) => <li key={i}>{String(d)}</li>)}</ul></>}
          {c.question && <div className="iview__next"><h2>{t('ideaQuestion')}</h2><p>{c.question}</p></div>}
        </section>
        {said && <p className={'note ' + (said === 'aiCopyFailed' ? 'note--red' : 'note--green')} role={said === 'aiCopyFailed' ? 'alert' : 'status'}>{t(said)}</p>}
        {state === 'rejected' ? (
          <div className="iacts">
            <button type="button" className="btn btn--navy" disabled={locked} onClick={() => to('banked')}>{t('ideaBack')}</button>
            <button type="button" className="btn btn--red" disabled={locked} onClick={() => setAsking(true)}>{t('ideaDelete')}</button>
          </div>
        ) : (
          <div className="iacts">
            <button type="button" className="btn btn--navy iacts__wide" onClick={onChew}><IconCopy size={18} /> {t('ideaChew')}</button>
            <button type="button" className="btn btn--peri" aria-pressed={state === 'banked'} disabled={locked || state === 'banked'} onClick={() => to('banked')}>{t('ideaBank')}</button>
            <button type="button" className="btn btn--amber" aria-pressed={state === 'chewing'} disabled={locked || state === 'chewing'} onClick={() => to('chewing')}>{t('ideaSetChewing')}</button>
            <button type="button" className="btn btn--green" disabled={locked && state !== 'promoted'} onClick={onPromote}>{t(state === 'promoted' ? 'ideaPromoteAgain' : 'ideaPromote')}</button>
            <button type="button" className="btn btn--red" disabled={locked} onClick={() => to('rejected')}>{t('ideaReject')}</button>
          </div>
        )}
      </main>
      {asking && (
        <Sheet id="idea-delete" title={t('ideaDeleteTitle')} body={t('ideaDeleteBody')} onClose={stopAsking}>
          <div className="sheet__row">
            <button type="button" className="btn btn--cream" autoFocus onClick={stopAsking}>{t('cancel')}</button>
            <button type="button" className="btn btn--red" disabled={locked} onClick={() => { setAsking(false); remove(idea) }}>{t('ideaDelete')}</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

// The row id made for an idea, kept while the app is open: a second try after
// a lost answer sends the same row, never a second one.
const rowIds = new Map()
function rowIdFor(key) {
  if (!rowIds.has(key)) rowIds.set(key, crypto.randomUUID())
  return rowIds.get(key)
}

export function NewIdea({ onBack, onAbout, onDone }) {
  const { lang, t } = useLang()
  const { kits, state, saved, busyId, notice, addKit, updateKit, clearNotice } = useKits()
  const [cardLang, setCardLang] = useState(lang)
  const [copied, setCopied] = useState('idle') // idle | done | failed
  const [typing, setTyping] = useState(false)
  const [typed, setTyped] = useState('')
  const [found, setFound] = useState(null)     // { idea, twin }: read and ready to save
  const [problem, setProblem] = useState(null)
  const picker = useRef(null)
  const sent = useRef(null) // { id, version }: what this screen last asked to save
  const locked = saved || busyId !== null || state !== 'ready'

  // Saved counts as saved, even when the answer was lost on the way: as soon
  // as the list holds it, this screen is done.
  useEffect(() => {
    const s = sent.current
    if (!s || !kits.some(k => k.id === s.id && k.kit_version === s.version)) return
    sent.current = null
    clearNotice()
    onDone(s.update ? s.id : undefined, 'idea')
  }, [kits, clearNotice, onDone])

  const twinOf = (id) => kits.find(k => isIdea(k) && k.content.id === id)

  // Answers { idea, twin } or { error, vars }.
  function fit(read) {
    const idea = { ...read }
    let twin = twinOf(idea.id)
    const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()
    // A chat that doesn't know your ideas may pick an id you already use.
    // A first version under another name is another idea: it gets a free id.
    if (twin && idea.version === '1.0' && !same(twin.title, idea.title)) {
      const base = idea.id
      for (let n = 2; twinOf(idea.id) && !same(twinOf(idea.id).title, idea.title); n++) idea.id = base + '-' + n
      twin = twinOf(idea.id)
    }
    if (!twin) return { idea, twin: null }
    const order = compareVersions(idea.version, twin.kit_version)
    if (order === 0) return { error: 'errKitSame', vars: { title: twin.title, version: twin.kit_version } }
    if (order < 0) return { error: 'errKitOlder', vars: { title: twin.title, have: twin.kit_version, file: idea.version } }
    return { idea, twin }
  }

  function take(raw, byHand = false) {
    clearNotice()
    sent.current = null
    setFound(null)
    if (raw.includes(IDEA_MARK) || raw.includes(IDEA_CHEW_MARK)) { setProblem({ error: 'errIdeaIsPrompt' }); return }
    const r = readIdea(raw)
    const f = r.ok ? fit(r.idea) : r
    if (f.error) {
      setProblem(f)
      if (byHand && !r.ok) { setTyped(raw.length > MAX_KIT_CHARS ? '' : raw); setTyping(true) }
      return
    }
    setProblem(null)
    setTyping(false)
    setFound(f)
  }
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
    e.target.value = ''
    if (!file) return
    setTyping(false)
    setFound(null)
    if (file.size > MAX_KIT_CHARS * 4) { setProblem({ error: 'errKitTooBig' }); return }
    let raw
    try { raw = await file.text() } catch { setProblem({ error: 'errKitFile' }); return }
    take(raw)
  }
  async function onSave() {
    // The list may have changed since the card was read.
    const f = fit(found.idea)
    if (f.error) { setFound(null); setProblem(f); return }
    if (found.twin && !f.twin) { setFound(null); setProblem({ error: 'errIdeaGone' }); return }
    if (f.twin) {
      const row = rowFromIdea(newerIdea(f.idea, f.twin.content))
      row.from_status = f.twin.content.status
      if (!row.source && f.twin.source) row.source = f.twin.source
      sent.current = { id: f.twin.id, version: row.kit_version, update: true }
      await updateKit(f.twin, row)
      return
    }
    const id = rowIdFor(f.idea.id + '|' + f.idea.title)
    sent.current = { id, version: f.idea.version }
    await addKit({ ...rowFromIdea(f.idea), list: 'archived' }, id)
  }
  async function onCopy() {
    setCopied((await copyText(ideaRequest(cardLang))) ? 'done' : 'failed')
  }

  return (
    <div className="app">
      <LangStrip onAbout={onAbout} />
      <header className="bar">
        <button type="button" className="bar__icon bar__icon--lead" onClick={onBack} aria-label={t('back')}><IconBack size={22} /></button>
        <h1 className="bar__title">{t('newIdea')}</h1>
      </header>
      <main className="body">
        {saved && <p className="note" role="status">{t('importOffline')}</p>}
        {notice && <p className="note note--red" role="alert">{t(asIdea(notice))}</p>}

        <section className="card way ireq" aria-labelledby="ireq-title">
          <h2 className="card__title" id="ireq-title"><IconCopy size={18} /> {t('ideaReqTitle')}</h2>
          <p className="card__meta">{t('ideaReqBody')}</p>
          <div className="ireq__lang" role="group" aria-label={t('ideaReqLang')}>
            <span aria-hidden="true">{t('ideaReqLang')}</span>
            {LANGS.map(l => <button key={l} type="button" aria-pressed={cardLang === l} className={'tab' + (cardLang === l ? ' is-on' : '')} onClick={() => { setCardLang(l); setCopied('idle') }}>{t(l === 'de' ? 'langDe' : 'langEn')}</button>)}
          </div>
          <button type="button" className="btn btn--navy way__wide" onClick={onCopy}>{t('ideaReqCopy')}</button>
          {copied === 'done' && <p className="note note--green" role="status">{t('ideaReqCopied')}</p>}
          {copied === 'failed' && <p className="note note--red" role="alert">{t('aiCopyFailed')}</p>}
        </section>

        <section className="card way way--roadimport" aria-labelledby="iin-title">
          <h2 className="card__title" id="iin-title"><IconImport size={18} /> {t('ideaInTitle')}</h2>
          <p className="card__meta">{t('ideaInBody')}</p>
          <div className="way__row">
            <button type="button" className="btn btn--navy" disabled={locked} onClick={onPaste}><IconPaste size={18} /> {t('paste')}</button>
            <button type="button" className="btn btn--line" disabled={locked} onClick={() => picker.current?.click()}><IconFile size={18} /> {t('chooseFile')}</button>
          </div>
          <input ref={picker} type="file" className="way__file" accept=".json,.txt,.md,application/json,text/plain,text/markdown" aria-hidden="true" tabIndex={-1} onChange={onFile} />
          {typing && (
            <div className="way__type">
              <label className="notes__label" htmlFor="idea-text">{t('ideaPasteLabel')}</label>
              <textarea id="idea-text" className="notes__box way__box" rows={5} value={typed} placeholder={t('ideaPasteHere')}
                autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => { setTyped(e.target.value); setProblem(null) }} />
              <button type="button" className="btn btn--navy" disabled={locked || typed.trim() === ''} onClick={() => take(typed)}>{t('ideaRead')}</button>
            </div>
          )}
          {problem && <p className="note note--red way__problem" role="alert">{t(asIdea(problem.error), problem.vars)}</p>}
          {found && (
            <div className="found" role="status">
              <p className="found__label">{t(found.twin ? 'ideaNewer' : 'ideaFound')}</p>
              <p className="found__head">
                <span className="kit__title">{found.idea.title}</span>
                <span className="pill pill--amber">{found.twin ? t('versionStep', { from: found.twin.kit_version, to: found.idea.version }) : 'v' + found.idea.version}</span>
              </p>
              {found.twin && found.twin.title !== found.idea.title && <p className="found__label">{t('ideaReplaces', { title: found.twin.title })}</p>}
              <p className="found__facts">{found.idea.what}</p>
              <div className="sheet__row">
                <button type="button" className="btn btn--cream" onClick={() => setFound(null)}>{t('cancel')}</button>
                <button type="button" className="btn btn--amber" disabled={locked} onClick={onSave}>{t(found.twin ? 'ideaUpdate' : 'ideaSave')}</button>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
