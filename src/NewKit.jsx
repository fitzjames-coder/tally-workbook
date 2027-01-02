import { useCallback, useEffect, useRef, useState } from 'react'
import { rememberedGroups } from './lib/groupMemory'
import { useLang } from './lib/i18n'
import { useKits } from './KitsContext'
import { MAX_KIT_CHARS, readKit, rowFromKit } from './lib/kitFormat'
import { sameGroupAs } from './lib/kits'
import { compareVersions, updateKit as mergeVersion } from './lib/kitUpdate'
import { BOT_SOURCE, DRIFT, HEADS_UP, LANGS, LEVELS, MODEL_REQUEST, PROMPT_MARK, formatPrompt, roadmapPrompt } from './lib/aiPrompt'
import { askBot } from './lib/bot'
import { isIdea, looksLikeIdea, readIdea } from './lib/ideaFormat'
import { isRoadmap, looksLikeRoadmap, readRoadmap, rowFromRoadmap, withChanges } from './lib/roadmapFormat'
import { copyText } from './lib/copy'
import { MAX_DETAIL, MAX_NAME, MAX_TOOLS, cleanTool, readOff, toolsOf, toolsText, writeOff } from './lib/tools'
import { storedUserId } from './lib/session'
import { MAX_FILES as MAX_CONV_FILES, conventionFiles, conventionsText, readChosenFiles, saveConventionFiles, withAdded, withRemoved, withReplaced } from './lib/conventions'
import LangStrip from './components/LangStrip'
import { IconBack, IconBot, IconCopy, IconFile, IconImport, IconPaste } from './components/Icons'

// New kit: Import by paste or by file, From another AI (6b), Ask the bot
// (Step 7), and the built-in sample.

// The row id made for a kit, kept for as long as the app stays open. If
// the same kit is read again after a try whose answer was lost, the same
// row is sent again and never a second one.
const rowIds = new Map()
function rowIdFor(kitId) {
  if (!rowIds.has(kitId)) rowIds.set(kitId, crypto.randomUUID())
  return rowIds.get(kitId)
}

const LANG_LABEL = { en: 'langEn', de: 'langDe' }

export default function NewKit({ roadmap = false, onBack, onAbout, onDone }) {
  const { t } = useLang()
  const { kits, state, saved, busyId, notice, addKit, addProgress, updateKit, clearNotice } = useKits()
  const [typing, setTyping] = useState(false) // the box for pasting by hand is open
  const [typed, setTyped] = useState('')
  const [found, setFound] = useState(null)     // { kit, facts, rowId, update? }: read and ready to import or to update
  const [problem, setProblem] = useState(null) // { error, vars }: why the text was turned down
  const [origin, setOrigin] = useState('import') // the card that read the kit, where its answer shows: import | bot
  const [botBusy, setBotBusy] = useState(false)  // the bot is writing a kit
  const filePicker = useRef(null)
  const sent = useRef(null)     // the id of the row this screen last asked to add
  const sentKind = useRef(null) // 'roadmap' when that row is a roadmap
  const updating = useRef(null) // { id, version }: the update this screen last asked for
  const carry = useRef(null)    // { id, progress }: a shared kit's ticks and notes, sent once the kit is in
  const alive = useRef(true)    // false once this screen has closed
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const locked = saved || busyId !== null || state !== 'ready' // nothing is added while offline or busy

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
      } else { const kind = sentKind.current; sentKind.current = null; onDone(undefined, kind) }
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
  // A roadmap and a kit are told apart by their format, so a kit and a
  // roadmap may share an id without meeting.
  const twinOf = (kit) => kits.find(k => typeof k.content?.id === 'string' && k.content.id.toLowerCase() === kit.id && !isIdea(k) && isRoadmap(k) === (kit.format === 'tally-roadmap'))

  // byHand: the text came out of the clipboard, so when it cannot be read
  // it is put into the box, where it can be looked at and replaced.
  // null when the kit can be imported or updated; otherwise why not.
  function versionProblem(kit, twin) {
    const order = compareVersions(kit.version, twin.kit_version)
    if (order === 0) return { error: 'errKitSame', vars: { title: twin.title, version: twin.kit_version } }
    if (order < 0) return { error: 'errKitOlder', vars: { title: twin.title, have: twin.kit_version, file: kit.version } }
    return null
  }

  function take(raw, byHand = false, from = 'import', notRoadmap = false) {
    setOrigin(from)
    // The format prompt itself, still on the clipboard: not the AI's answer.
    if (typeof raw === 'string' && raw.includes(PROMPT_MARK)) { setFound(null); setProblem({ error: 'errKitIsPrompt' }); return }
    clearNotice()
    sent.current = null // an earlier try no longer decides when this screen is done
    sentKind.current = null
    updating.current = null
    carry.current = null
    // An idea card (Step 16) has its own way in.
    if (looksLikeIdea(raw) && !readKit(raw).ok && !readRoadmap(raw).ok && readIdea(raw).error !== 'errIdeaNot') { setFound(null); setProblem({ error: 'errIdeaHere' }); return }
    // A roadmap (Step 9) is read by its own reader and filed under Roadmap.
    if (from === 'import' && !notRoadmap && looksLikeRoadmap(raw)) {
      const r = readRoadmap(raw)
      // Text that only quotes the roadmap format may still be a kit.
      if (!r.ok && r.error === 'errRoadmapNot' && readKit(raw).ok) return take(raw, byHand, from, true)
      if (!r.ok) { setFound(null); setProblem(r); if (byHand) { setTyped(raw.length > MAX_KIT_CHARS ? '' : raw); setTyping(true) }; return }
      const twin = twinOf(r.kit)
      const turnedDown = twin && versionProblem(r.kit, twin)
      if (turnedDown) { setFound(null); setProblem(turnedDown); return }
      setProblem(null)
      setTyping(false)
      setFound({ ...r, roadmap: true, rowId: rowIdFor('roadmap:' + r.kit.id), update: twin ? { twin, counts: null } : null })
      return
    }
    const result = readKit(raw)
    if (from === 'bot' && !result.ok) { setFound(null); setProblem({ error: 'botBadKit' }); return }
    if (result.ok && from === 'bot') {
      result.kit.source = BOT_SOURCE // the bot signs its own kits
      // A bot kit is always new: when you already have a kit of that name,
      // it gets the next free one, so it is added beside it, never turned down.
      const base = result.kit.id
      for (let n = 2; twinOf(result.kit); n++) result.kit.id = (base.slice(0, 60) + '-' + n)
    }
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
    setOrigin('import')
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
    setOrigin('import')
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
    if (found.roadmap) {
      const twin = twinOf(found.kit)
      if (found.update && !twin) { setFound(null); setProblem({ error: 'errKitGone' }); return }
      const turnedDown = twin ? versionProblem(found.kit, twin) : null
      if (turnedDown) { setFound(null); setProblem(turnedDown); return }
      if (twin?.content?.sketches_left_out) { setFound(null); setProblem({ error: 'roadSketchesOffline' }); return }
      if (twin?.content?.models_left_out || twin?.content?.pictures_left_out) { setFound(null); setProblem({ error: 'm3dUpdateOffline' }); return }
      const row = rowFromRoadmap(twin ? withChanges(found.kit, twin.content) : found.kit)
      if (JSON.stringify(row.content).length > MAX_KIT_CHARS) { setFound(null); setProblem({ error: 'errRoadTooBig' }); return }
      if (twin) {
        if (!row.source && twin.source) row.source = twin.source
        updating.current = { id: twin.id, version: row.kit_version }
        const ok = await updateKit(twin, row)
        if (ok && updating.current?.id === twin.id) { updating.current = null; onDone(twin.id) }
        return
      }
      sent.current = found.rowId
      sentKind.current = 'roadmap'
      addKit(row, found.rowId)
      return
    }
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
      // The phone's offline copy may have left pictures or models out; an update made on it would lose them.
      if (twin.content?.models_left_out || twin.content?.pictures_left_out) { setFound(null); setProblem({ error: 'm3dUpdateOffline' }); return }
      const row = rowFromKit(found.kit)
      row.content = mergeVersion(twin.content, found.kit).content
      if (JSON.stringify(row.content).length > MAX_KIT_CHARS) { setFound(null); setProblem({ error: 'errKitTooBig' }); return }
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

  const facts = found && [
    found.roadmap ? t('roadFacts', found.facts) : t('kitFacts', found.facts),
    found.kit.source ? t('fromSource', { source: found.kit.source }) : null,
    LANG_LABEL[found.kit.language] ? t(LANG_LABEL[found.kit.language]) : found.kit.language.toUpperCase(),
  ].filter(Boolean).join(' · ')

  // What was read, and why it was turned down: shown in the card it came from.
  const results = (
    <>
          {problem && <p className="note note--red way__problem" role="alert">{t(problem.error, problem.vars)}</p>}

          {found && (
            <div className="found" role="status">
              <p className="found__label">{found.roadmap ? (found.update ? t('roadNewer') : t('roadFound')) : found.update ? t('kitNewer') : t('kitFound')}</p>
              <p className="found__head">
                <span className="kit__title">{found.kit.title}</span>
                {found.update
                  ? <span className="pill pill--amber">{t('versionStep', { from: found.update.twin.kit_version, to: found.kit.version })}</span>
                  : <span className="pill pill--amber">v{found.kit.version}</span>}
              </p>
              <p className="found__facts">{found.update && found.update.counts ? t('updateCounts', found.update.counts) : facts}</p>
              {found.update && <p className="found__facts">{t('updateKeeps')}</p>}
              {found.progress && <p className="found__facts">{found.update ? t('progressNotOnUpdate') : t('progressFacts', { ticks: found.progress.ticks.length, notes: Object.keys(found.progress.notes).length })}</p>}
              <div className="sheet__row">
                <button type="button" className="btn btn--cream" onClick={() => setFound(null)}>{t('cancel')}</button>
                <button type="button" className="btn btn--amber" disabled={locked || botBusy} onClick={onImport}>{found.roadmap ? (found.update ? t('roadUpdateBtn') : t('roadImportBtn')) : found.update ? t('updateKitBtn') : t('importKit')}</button>
              </div>
            </div>
          )}
    </>
  )

  return (
    <div className="app">
      <LangStrip onAbout={onAbout} />
      <header className="bar">
        <button type="button" className="bar__icon bar__icon--lead" onClick={onBack} aria-label={t('back')}><IconBack size={22} /></button>
        <h1 className="bar__title">{roadmap ? t('newRoadmap') : t('newKit')}</h1>
      </header>
      <main className="body">
        {saved && <p className="note" role="status">{t('importOffline')}</p>}
        {notice && <p className="note note--red" role="alert">{t(notice)}</p>}

        <section className={'card way ' + (roadmap ? 'way--roadimport' : 'way--import')} aria-labelledby="import-title">
          <h2 className="card__title" id="import-title"><IconImport size={18} /> {roadmap ? t('roadImportTitle') : t('importTitle')}</h2>
          <p className="card__meta">{roadmap ? t('roadImportBody') : t('importBody')}</p>
          <div className="way__row">
            <button type="button" className="btn btn--navy" disabled={locked || botBusy} onClick={onPaste}><IconPaste size={18} /> {t('paste')}</button>
            <button type="button" className="btn btn--line" disabled={locked || botBusy} onClick={() => filePicker.current?.click()}><IconFile size={18} /> {t('chooseFile')}</button>
          </div>
          {/* Opened by the button above; kept out of the way of keyboards and screen readers. */}
          <input ref={filePicker} type="file" className="way__file" accept=".json,.txt,.md,application/json,text/plain,text/markdown"
            aria-hidden="true" tabIndex={-1} onChange={onFile} />

          {typing && (
            <div className="way__type">
              <label className="notes__label" htmlFor="kit-text">{t('pasteLabel')}</label>
              <textarea id="kit-text" className="notes__box way__box" rows={5} value={typed} placeholder={t('pasteHere')}
                autoCapitalize="off" autoCorrect="off" spellCheck={false}
                onChange={(e) => { setTyped(e.target.value); setProblem(null) }} />
              <button type="button" className="btn btn--navy" disabled={locked || botBusy || typed.trim() === ''} onClick={() => take(typed)}>{t('readKit')}</button>
            </div>
          )}

          {origin === 'import' && results}
        </section>

        {roadmap && <RoadmapPrompt />}

        {!roadmap && <>
        <BotCard locked={locked} busy={botBusy} setBusy={setBotBusy} onKit={(text) => take(text, false, 'bot')}
          onStart={() => { setOrigin('bot'); setFound(null); setProblem(null) }} onError={(error) => { setOrigin('bot'); setFound(null); setProblem({ error }) }}>
          {origin === 'bot' && results}
        </BotCard>

        <OtherAi />

        <DirectDeposit />

        <ModelRequest />

        <HeadsUp />

        <Conventions />

        <Drift />

        <Tools />
        </>}

      </main>
    </div>
  )
}

// One choice out of a few, as a row of buttons that acts as a radio group:
// the arrow keys move the choice.
function Choice({ label, options, value, onPick, labelOf, wide }) {
  function onKey(e) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = options[(options.indexOf(value) + step + options.length) % options.length]
    onPick(next)
    e.currentTarget.querySelector('[data-v="' + next + '"]')?.focus()
  }
  return (
    <div className={'levels' + (wide ? ' levels--two' : '')} role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {options.map(v => (
        <button key={v} type="button" role="radio" aria-checked={value === v} tabIndex={value === v ? 0 : -1} data-v={v}
          className={'btn levels__btn' + (value === v ? ' btn--navy' : ' btn--line')} onClick={() => onPick(v)}>{labelOf(v)}</button>
      ))}
    </div>
  )
}

// A choice kept on this phone, so the card opens the way you left it.
function useKept(key, options, fallback) {
  const [value, setValue] = useState(() => {
    try { const v = localStorage.getItem(key); return options.includes(v) ? v : fallback } catch { return fallback }
  })
  const pick = useCallback((v) => {
    setValue(v)
    try { localStorage.setItem(key, v) } catch { /* kept for this visit only */ }
  }, [key])
  return [value, pick]
}

const LEVEL_LABEL = { simple: 'levelSimple', concise: 'levelConcise', detailed: 'levelDetailed' }

// Ask the bot (Step 7, brief L8 and L9, Screen 5): type what you need, pick
// a level and the kit's language, and the bot writes the kit. It comes back
// to be read and imported like any other kit (children shows that here).
function BotCard({ locked, busy, setBusy, onKit, onStart, onError, children }) {
  const { lang, t } = useLang()
  const [question, setQuestion] = useState('')
  const [level, setLevel] = useKept('workbook-bot-level', LEVELS, 'concise')
  const [kitLang, setKitLang] = useKept('workbook-bot-lang', LANGS, lang)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  async function onMake() {
    if (busy || !question.trim()) return
    onStart()
    setBusy(true)
    const answer = await askBot({ mode: 'kit', level, lang: kitLang, question: question.trim() })
    if (!alive.current) return
    setBusy(false)
    if (answer.ok) onKit(answer.text)
    else onError(answer.error)
  }
  return (
    <section className="card way way--bot" aria-labelledby="bot-title" aria-busy={busy}>
      <h2 className="card__title" id="bot-title"><IconBot size={18} /> {t('botTitle')}</h2>
      <p className="card__meta">{t('botBody')}</p>
      <label className="notes__label" htmlFor="bot-question">{t('botLabel')}</label>
      <textarea id="bot-question" className="notes__box way__box" rows={3} value={question} maxLength={2000}
        placeholder={t('botPlaceholder')} readOnly={busy} onChange={(e) => setQuestion(e.target.value)} />
      <Choice label={t('aiLevel')} options={LEVELS} value={level} onPick={setLevel} labelOf={(v) => t(LEVEL_LABEL[v])} />
      <p className="levels__hint">{t('aiHint_' + level)}</p>
      <p className="levels__label" aria-hidden="true">{t('kitLanguage')}</p>
      <Choice label={t('kitLanguage')} options={LANGS} value={kitLang} onPick={setKitLang} labelOf={(v) => t(v === 'de' ? 'langDe' : 'langEn')} wide />
      <button type="button" className="btn btn--amber way__wide" disabled={locked || busy || !question.trim()} onClick={onMake}>{t('botMake')}</button>
      {busy && <p className="note" role="status">{t('botWorking')}</p>}
      {children}
    </section>
  )
}

// From another AI (Step 6b, brief L8 and L9, Screen 5): pick a level and the
// kit's language, copy the format prompt, paste it into ChatGPT with your
// question, and import what comes back above. The choices are kept on this phone.
function OtherAi() {
  const { lang, t } = useLang()
  const [level, setLevel] = useKept('workbook-ai-level', LEVELS, 'concise')
  const [kitLang, setKitLang] = useKept('workbook-ai-lang', LANGS, lang)
  const [state, setState] = useState('idle') // idle | done | failed
  async function onCopy() {
    setState((await copyText(formatPrompt(level, kitLang))) ? 'done' : 'failed')
  }
  return (
    <section className="card way way--ai" aria-labelledby="ai-title">
      <h2 className="card__title" id="ai-title"><IconCopy size={18} /> {t('aiTitle')}</h2>
      <p className="card__meta">{t('aiBody')}</p>
      <Choice label={t('aiLevel')} options={LEVELS} value={level} onPick={(v) => { setLevel(v); setState('idle') }} labelOf={(v) => t(LEVEL_LABEL[v])} />
      <p className="levels__hint">{t('aiHint_' + level)}</p>
      <p className="levels__label" aria-hidden="true">{t('kitLanguage')}</p>
      <Choice label={t('kitLanguage')} options={LANGS} value={kitLang} onPick={(v) => { setKitLang(v); setState('idle') }} labelOf={(v) => t(v === 'de' ? 'langDe' : 'langEn')} wide />
      <button type="button" className="btn btn--line way__wide" onClick={onCopy}>{t('aiCopy')}</button>
      {state === 'done' && <p className="note note--green" role="status">{t('aiCopied')}</p>}
      {state === 'failed' && <p className="note note--red" role="alert">{t('aiCopyFailed')}</p>}
    </section>
  )
}

// Claude Direct Deposit (P3, ruled Alpha 17 Dec 2026): copy one block, paste
// it into any Claude conversation with your question under it, and that
// conversation writes the kit straight into this app. No Import needed.
function DirectDeposit() {
  const { lang, t } = useLang()
  const [level, setLevel] = useKept('workbook-deposit-level', LEVELS, 'concise')
  const [kitLang, setKitLang] = useKept('workbook-deposit-lang', LANGS, lang)
  const [state, setState] = useState('idle') // idle | done | failed
  async function onCopy() {
    setState((await copyText(formatPrompt(level, kitLang, false, true))) ? 'done' : 'failed')
  }
  return (
    <section className="card way way--deposit" aria-labelledby="deposit-title">
      <h2 className="card__title" id="deposit-title"><IconCopy size={18} /> {t('depositTitle')}</h2>
      <p className="card__meta">{t('depositBody')}</p>
      <Choice label={t('aiLevel')} options={LEVELS} value={level} onPick={(v) => { setLevel(v); setState('idle') }} labelOf={(v) => t(LEVEL_LABEL[v])} />
      <p className="levels__hint">{t('aiHint_' + level)}</p>
      <p className="levels__label" aria-hidden="true">{t('kitLanguage')}</p>
      <Choice label={t('kitLanguage')} options={LANGS} value={kitLang} onPick={(v) => { setKitLang(v); setState('idle') }} labelOf={(v) => t(v === 'de' ? 'langDe' : 'langEn')} wide />
      <button type="button" className="btn btn--line way__wide" onClick={onCopy}>{t('depositCopy')}</button>
      {state === 'done' && <p className="note note--green" role="status">{t('depositCopied')}</p>}
      {state === 'failed' && <p className="note note--red" role="alert">{t('aiCopyFailed')}</p>}
    </section>
  )
}

// TALLY Workbook Heads Up (17 Dec 2026): copy a short note for any AI that
// says a Workbook prompt may come later. It asks for nothing now.
function HeadsUp() {
  const { t } = useLang()
  const [state, setState] = useState('idle') // idle | done | failed
  async function onCopy() {
    setState((await copyText(HEADS_UP)) ? 'done' : 'failed')
  }
  return (
    <section className="card way way--heads" aria-labelledby="heads-title">
      <h2 className="card__title" id="heads-title"><IconCopy size={18} /> {t('headsTitle')}</h2>
      <p className="card__meta">{t('headsBody')}</p>
      <button type="button" className="btn btn--line way__wide" onClick={onCopy}>{t('headsCopy')}</button>
      {state === 'done' && <p className="note note--green" role="status">{t('headsCopied')}</p>}
      {state === 'failed' && <p className="note note--red" role="alert">{t('aiCopyFailed')}</p>}
    </section>
  )
}

// Working Conventions (Step 13): the home of Fitz's conventions files.
// Download saves them to this device, for a project; Copy puts their full
// text on the clipboard, for a chat outside any project; Upload replaces
// them with newer files. Copy and Download work offline from the phone's copy.
function Conventions() {
  const { lang, t } = useLang()
  const { conventions, saveConventions, saved, busyId, state } = useKits()
  const files = conventionFiles(conventions)
  const picker = useRef(null)   // Upload conventions files / Add a file: several at once
  const swapper = useRef(null)  // Replace: one file
  const swapName = useRef(null) // the file Replace was tapped on, by name
  const base = useRef(null)     // the version the card showed when Replace or Add was tapped
  const [msg, setMsg] = useState(null) // { tone: 'green' | 'red', key, vars }
  const [armed, setArmed] = useState(null) // { name, version }: the file whose Remove waits for its second tap
  const version = conventions?.kit_version ?? null
  useEffect(() => {
    if (!armed) return undefined
    const off = setTimeout(() => setArmed(null), 4000)
    return () => clearTimeout(off)
  }, [armed])
  useEffect(() => { setArmed(null) }, [version]) // the files changed: a waiting Remove no longer counts
  const busy = busyId === 'conventions'
  const canChange = !saved && busyId === null && state === 'ready'
  const dateOf = (iso) => {
    const d = iso ? new Date(iso) : null
    return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
  }
  const fileNote = (f) => {
    const date = dateOf(f.at || conventions?.content?.uploaded_at)
    if (!date) return ''
    return t(f.how === 'replaced' ? 'convReplacedOn' : 'convAddedOn', { date })
  }

  function onCopy() {
    // Nothing is awaited before the copy: the phone allows it only during the tap.
    copyText(conventionsText(files)).then(ok => setMsg(ok ? { tone: 'green', key: 'convCopied' } : { tone: 'red', key: 'aiCopyFailed' }))
  }
  async function onDownload() {
    const r = await saveConventionFiles(files)
    setMsg(r === 'failed' ? { tone: 'red', key: 'convSaveFailed' } : r === 'cancelled' ? null : { tone: 'green', key: r === 'shared' ? 'convShared' : 'convSaved' })
  }
  async function store(next, from, done) {
    if (next.error) { setMsg({ tone: 'red', key: next.error, vars: { name: next.name || '' } }); return }
    const err = await saveConventions(next.files, from)
    setMsg(err ? { tone: 'red', key: err } : done(next))
  }
  async function onAdd(e) {
    const chosen = e.target.files
    const from = base.current
    setMsg(null); setArmed(null)
    const r = await readChosenFiles(chosen, MAX_CONV_FILES - files.length + Array.from(chosen || []).filter(c => files.some(f => f.name.toLowerCase() === (c.name || '').toLowerCase())).length)
    e.target.value = '' // the same file can be chosen again
    if (r.error) { setMsg({ tone: 'red', key: r.error, vars: { name: r.name || '' } }); return }
    const first = files.length === 0
    await store(withAdded(files, r.files), from, (n) => first
      ? { tone: 'green', key: r.files.length === 1 ? 'convUploadedOne' : 'convUploaded', vars: { count: r.files.length } }
      : n.replaced === 0 ? { tone: 'green', key: n.added === 1 ? 'convAddedOne' : 'convAdded', vars: { count: n.added, name: r.files[0].name } }
        : { tone: 'green', key: 'convAddedMixed', vars: { added: n.added, replaced: n.replaced } })
  }
  async function onSwap(e) {
    const chosen = e.target.files
    const old = swapName.current
    const from = base.current
    setMsg(null); setArmed(null)
    const r = await readChosenFiles(chosen, 1)
    e.target.value = ''
    if (r.error) { setMsg({ tone: 'red', key: r.error, vars: { name: r.name || '' } }); return }
    const name = r.files[0].name
    await store(withReplaced(files, old, r.files[0]), from, () => ({ tone: 'green', key: name === old ? 'convReplacedSame' : 'convReplaced', vars: { old, name } }))
  }
  async function onRemove(name) {
    setMsg(null)
    if (!armed || armed.name !== name) { setArmed({ name, version }); return }
    const from = armed.version
    setArmed(null)
    await store(withRemoved(files, name), from, () => ({ tone: 'green', key: 'convRemoved', vars: { name } }))
  }

  return (
    <section className="card way way--conv" aria-labelledby="conv-title">
      <h2 className="conv__title" id="conv-title">{t('convTitle')}</h2>
      <p className="conv__body">{t('convBody')}</p>
      {files.length > 0 ? (
        <div className="conv__files">
          <p className="conv__count">{t(files.length === 1 ? 'convFilesOne' : 'convFiles', { count: files.length })}</p>
          {files.map((f, i) => (
            <div className="conv__row" key={f.name + '|' + i}>
              <p className="conv__name">{f.name}</p>
              <div className="conv__line">
                <span className={'conv__when' + (f.how === 'replaced' ? ' conv__when--new' : '')}>{fileNote(f)}</span>
                <span className="conv__acts">
                  <button type="button" className="conv__act" disabled={!canChange} aria-label={t('convReplaceAria', { name: f.name })}
                    onClick={() => { setMsg(null); setArmed(null); swapName.current = f.name; base.current = version; swapper.current?.click() }}>{t('convReplace')}</button>
                  <button type="button" className={'conv__act conv__act--red' + (armed?.name === f.name ? ' conv__act--armed' : '')} disabled={!canChange}
                    aria-label={armed?.name === f.name ? t('convRemoveAgainAria', { name: f.name }) : t('convRemoveAria', { name: f.name })} onClick={() => onRemove(f.name)}>
                    {armed?.name === f.name ? t('convRemoveAgain') : t('convRemove')}
                  </button>
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="conv__files conv__empty">{t(state === 'ready' || saved ? 'convNoneYet' : 'loading')}</p>
      )}
      {files.length > 0 && (
        <div className="way__row">
          <button type="button" className="btn btn--navy conv__btn" disabled={busy} onClick={onDownload}>{t('convDownload')}</button>
          <button type="button" className="btn btn--navy conv__btn" disabled={busy} onClick={onCopy}>{t('convCopy')}</button>
        </div>
      )}
      {files.length < MAX_CONV_FILES && (
        <button type="button" className={files.length > 0 ? 'conv__upload' : 'btn btn--navy way__wide conv__first'} disabled={!canChange}
          onClick={() => { setMsg(null); setArmed(null); base.current = version; picker.current?.click() }}>
          {busy ? t('convUploading') : t(files.length > 0 ? 'convAdd' : 'convUploadFirst')}
        </button>
      )}
      {busy && files.length >= MAX_CONV_FILES && <p className="conv__hint">{t('convUploading')}</p>}
      {/* Opened by the buttons above; kept out of the way of keyboards and screen readers. */}
      <input ref={picker} type="file" multiple className="conv__file" accept=".md,.markdown,.txt,text/markdown,text/plain"
        aria-hidden="true" tabIndex={-1} onChange={onAdd} />
      <input ref={swapper} type="file" className="conv__file conv__file--one" accept=".md,.markdown,.txt,text/markdown,text/plain"
        aria-hidden="true" tabIndex={-1} onChange={onSwap} />
      {saved && <p className="conv__hint">{t('convNeedsSignal')}</p>}
      {armed && <p className="sr-only" role="status">{t('convRemoveAgainAria', { name: armed.name })}</p>}
      {msg && <p className={'note note--' + msg.tone} role={msg.tone === 'red' ? 'alert' : 'status'}>{t(msg.key, msg.vars)}</p>}
    </section>
  )
}

// Available Tools (Step 14): the tools and machines Fitz owns, at the bottom
// of New kit. Each has a tick, kept on this phone; Copy sends only the
// ticked ones, with a note in front. Add, Edit and Remove change the list
// on every device. Copy works offline from the phone's copy.
function Tools() {
  const { t } = useLang()
  const { toolsRow, saveTools, saved, busyId, state } = useKits()
  const tools = toolsOf(toolsRow)
  const version = toolsRow?.kit_version ?? null
  const owner = storedUserId()
  const [off, setOff] = useState(() => readOff(owner))
  const [editing, setEditing] = useState(null) // { id (null for a new tool), name, detail, version }
  const [armed, setArmed] = useState(false)    // Remove in the open form waits for its second tap
  const [msg, setMsg] = useState(null)
  const busy = busyId === 'tools'
  const canChange = !saved && busyId === null && state === 'ready'
  const ticked = tools.filter(x => !off.includes(x.id))
  useEffect(() => { if (!armed) return undefined; const o = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(o) }, [armed])
  // The list changed (here or on another device): an open form no longer fits it.
  useEffect(() => { setEditing(e => (e && e.version !== version ? null : e)); setArmed(false) }, [version])

  function setTicks(change) { setOff(prev => { const next = typeof change === 'function' ? change(prev) : change; writeOff(owner, next); return next }) }
  function toggle(id) { setMsg(null); setTicks(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])) }
  function all() { setMsg(null); setTicks(ticked.length === tools.length ? tools.map(x => x.id) : []) }
  function onCopy() {
    copyText(toolsText(ticked)).then(ok => setMsg(ok ? { tone: 'green', key: ticked.length === 1 ? 'toolsCopiedOne' : 'toolsCopied', vars: { count: ticked.length } } : { tone: 'red', key: 'aiCopyFailed' }))
  }
  function open(tool) { setMsg(null); setArmed(false); setEditing(tool ? { id: tool.id, name: tool.name, detail: tool.detail, version } : { id: null, name: '', detail: '', version }) }
  async function onSave(e) {
    e.preventDefault()
    const c = cleanTool(editing.name, editing.detail)
    if (c.error) { setMsg({ tone: 'red', key: c.error }); return }
    const taken = tools.some(x => x.id !== editing.id && x.name.toLowerCase() === c.name.toLowerCase())
    if (taken) { setMsg({ tone: 'red', key: 'toolsTaken', vars: { name: c.name } }); return }
    let next
    if (editing.id) {
      if (!tools.some(x => x.id === editing.id)) { setMsg({ tone: 'red', key: 'toolsStale' }); setEditing(null); return }
      next = tools.map(x => (x.id === editing.id ? { ...x, ...c } : x))
    } else {
      if (tools.length >= MAX_TOOLS) { setMsg({ tone: 'red', key: 'toolsTooMany' }); return }
      next = [...tools, { id: crypto.randomUUID(), ...c }]
    }
    const err = await saveTools(next, editing.version)
    if (err) { setMsg({ tone: 'red', key: err }); if (err !== 'errSave') setEditing(null); return }
    setMsg({ tone: 'green', key: editing.id ? 'toolsChanged' : 'toolsAdded', vars: { name: c.name } })
    setEditing(null)
  }
  async function onRemove() {
    if (!armed) { setArmed(true); return }
    setArmed(false)
    const gone = tools.find(x => x.id === editing.id)
    if (!gone) { setEditing(null); return }
    const err = await saveTools(tools.filter(x => x.id !== editing.id), editing.version)
    if (err) { setMsg({ tone: 'red', key: err }); if (err !== 'errSave') setEditing(null); return }
    setTicks(prev => prev.filter(x => x !== gone.id))
    setMsg({ tone: 'green', key: 'toolsRemoved', vars: { name: gone.name } })
    setEditing(null)
  }

  const form = (
    <form className="tools__form" onSubmit={onSave}>
      <label className="tools__label">{t('toolsName')}
        <input className="tools__input" value={editing?.name || ''} maxLength={MAX_NAME} autoFocus
          onChange={e => setEditing(v => ({ ...v, name: e.target.value }))} placeholder={t('toolsNameHint')} />
      </label>
      <label className="tools__label">{t('toolsDetail')}
        <input className="tools__input" value={editing?.detail || ''} maxLength={MAX_DETAIL}
          onChange={e => setEditing(v => ({ ...v, detail: e.target.value }))} placeholder={t('toolsDetailHint')} />
      </label>
      <div className="way__row tools__formrow">
        <button type="button" className="btn btn--line" disabled={busy} onClick={() => { setEditing(null); setArmed(false) }}>{t('cancel')}</button>
        <button type="submit" className="btn btn--navy" disabled={busy || !canChange}>{busy ? t('noteSaving') : t('toolsSave')}</button>
      </div>
      {editing?.id && (
        <button type="button" className={'tools__remove' + (armed ? ' tools__remove--armed' : '')} disabled={busy || !canChange} onClick={onRemove}>
          {armed ? t('toolsRemoveAgain') : t('toolsRemove')}
        </button>
      )}
    </form>
  )

  return (
    <section className="card way way--tools" aria-labelledby="tools-title">
      <h2 className="card__title" id="tools-title">{t('toolsTitle')}</h2>
      <p className="card__meta">{t('toolsBody')}</p>
      {tools.length > 0 ? (
        <>
          <div className="tools__head">
            <span>{t('toolsTicked', { n: ticked.length, count: tools.length })}</span>
            <button type="button" className="tools__all" onClick={all}>{ticked.length === tools.length ? t('toolsNone') : t('toolsAll')}</button>
          </div>
          <ul className="tools__list">
            {tools.map(x => (
              <li key={x.id} className="tools__item">
                {editing?.id === x.id ? form : (
                  <>
                    <label className="tools__tick">
                      <input type="checkbox" checked={!off.includes(x.id)} onChange={() => toggle(x.id)} />
                      <span className="tools__text"><span className="tools__name">{x.name}</span>{x.detail && <span className="tools__detail">{x.detail}</span>}</span>
                    </label>
                    <button type="button" className="tools__edit" disabled={!canChange || editing !== null}
                      aria-label={t('toolsEditAria', { name: x.name })} onClick={() => open(x)}>{t('toolsEdit')}</button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn--navy way__wide tools__copy" disabled={!ticked.length} onClick={onCopy}>
            {ticked.length === 1 ? t('toolsCopyOne') : t('toolsCopy', { count: ticked.length })}
          </button>
        </>
      ) : (
        <p className="tools__empty">{t(state === 'ready' || saved ? 'toolsNoneYet' : 'loading')}</p>
      )}
      {editing && !editing.id ? form : (tools.length < MAX_TOOLS && (
        <button type="button" className={tools.length ? 'conv__upload tools__add' : 'btn btn--navy way__wide'} disabled={!canChange || editing !== null} onClick={() => open(null)}>
          {t('toolsAdd')}
        </button>
      ))}
      {saved && <p className="conv__hint">{t('toolsNeedsSignal')}</p>}
      {msg && <p className={'note note--' + msg.tone} role={msg.tone === 'red' ? 'alert' : 'status'}>{t(msg.key, msg.vars)}</p>}
    </section>
  )
}

// Convention Drift (17 Dec 2026): copy a reminder that brings a drifting
// conversation back to the working conventions and the card style.
function Drift() {
  const { t } = useLang()
  const [state, setState] = useState('idle') // idle | done | failed
  async function onCopy() {
    setState((await copyText(DRIFT)) ? 'done' : 'failed')
  }
  return (
    <section className="card way way--drift" aria-labelledby="drift-title">
      <h2 className="card__title" id="drift-title"><IconCopy size={18} /> {t('driftTitle')}</h2>
      <p className="card__meta">{t('driftBody')}</p>
      <button type="button" className="btn btn--line way__wide" onClick={onCopy}>{t('driftCopy')}</button>
      {state === 'done' && <p className="note note--green" role="status">{t('driftCopied')}</p>}
      {state === 'failed' && <p className="note note--red" role="alert">{t('aiCopyFailed')}</p>}
    </section>
  )
}

// 3D Model Request (Step 15): copy a request that turns 3D files into a kit with an exploded view.
function ModelRequest() {
  const { t } = useLang()
  const [state, setState] = useState('idle') // idle | done | failed
  async function onCopy() {
    setState((await copyText(MODEL_REQUEST)) ? 'done' : 'failed')
  }
  return (
    <section className="m3dreq" aria-labelledby="m3dreq-title">
      <div className="m3dreq__layers" aria-hidden="true"><span /><span /><span /></div>
      <div className="card way m3dreq__card">
        <h2 className="card__title m3dreq__title" id="m3dreq-title">
          <svg className="m3dreq__cube" width="30" height="30" viewBox="0 0 34 34" aria-hidden="true"><path d="M17 3 30 10v14L17 31 4 24V10Z" fill="#163973" /><path d="M4 10l13 7 13-7M17 17v14" fill="none" stroke="#F5E8D8" strokeWidth="2" /></svg>
          {t('m3dReqTitle')}
        </h2>
        <p className="card__meta m3dreq__body">{t('m3dReqBody')}</p>
        <button type="button" className="btn way__wide m3dreq__btn" onClick={onCopy}>{t('m3dReqCopy')}</button>
        {state === 'done' && <p className="note note--green" role="status">{t('m3dReqCopied')}</p>}
        {state === 'failed' && <p className="note note--red" role="alert">{t('aiCopyFailed')}</p>}
      </div>
    </section>
  )
}

function RoadmapPrompt() {
  const { lang, t } = useLang()
  const [rmLang, setRmLang] = useKept('workbook-road-lang', LANGS, lang)
  const [state, setState] = useState('idle') // idle | done | failed
  async function onCopy() {
    setState((await copyText(roadmapPrompt(rmLang))) ? 'done' : 'failed')
  }
  return (
    <section className="card way way--roadprompt" aria-labelledby="roadprompt-title">
      <h2 className="card__title" id="roadprompt-title"><IconCopy size={18} /> {t('roadPromptTitle')}</h2>
      <p className="card__meta">{t('roadPromptBody')}</p>
      <p className="levels__label" aria-hidden="true">{t('roadLanguage')}</p>
      <Choice label={t('roadLanguage')} options={LANGS} value={rmLang} onPick={(v) => { setRmLang(v); setState('idle') }} labelOf={(v) => t(v === 'de' ? 'langDe' : 'langEn')} wide />
      <button type="button" className="btn btn--line way__wide" onClick={onCopy}>{t('roadPromptCopy')}</button>
      {state === 'done' && <p className="note note--green" role="status">{t('roadPromptCopied')}</p>}
      {state === 'failed' && <p className="note note--red" role="alert">{t('aiCopyFailed')}</p>}
    </section>
  )
}
