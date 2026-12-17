import { listOf, partsOf } from './kitShape'

// Read aloud (Step 6c). The phone's own voice reads one part of a kit: the
// opening part or one big step. It is free, works without a connection and
// spends no AI credit. Only one part speaks at a time; Pause keeps its place.

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function'

// Kit text marks become plain words: `name` -> name, **x** -> x, [label](url) -> label.
// Bare web addresses are left out (they'd be read letter by letter), and an
// arrow in a menu path is read as "then".
export function plain(text, then = ', then ') {
  return String(text ?? '')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/)[^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s*[▸→>]\s*/g, then)
    .replace(/\s+/g, ' ')
    .trim()
}

const end = (s) => (/[.!?:]$/.test(s) ? s : s + '.')

// The words for the kit's opening part.
export function headWords(kit, t) {
  const c = kit.content || {}
  const out = [end(plain(kit.title))]
  if (c.summary) out.push(end(plain(c.summary)))
  const needs = listOf(c.needs).map(plain).filter(Boolean)
  if (needs.length) out.push(t('youNeed') + ': ' + end(needs.join(', ')))
  for (const n of listOf(c.notes)) out.push(end(plain(n)))
  if (c.watch) out.push(t('watchOut') + ': ' + end(plain(c.watch)))
  if (c.stop) out.push(t('stop') + ': ' + end(plain(c.stop)))
  return out.join(' ')
}

// The words for one big step, in the order they stand on the screen.
export function phaseWords(phase, label, t) {
  const out = [end(plain(String(label).replace(/\s*·\s*/g, ', ')) + ', ' + plain(phase.title))]
  if (phase.input) out.push(t('input') + ': ' + end(plain(phase.input)))
  if (phase.output) out.push(t('output') + ': ' + end(plain(phase.output)))
  if (phase.intro) out.push(end(plain(phase.intro)))
  for (const s of partsOf(phase.steps)) {
    let line = s.key + ': ' + end(plain(s.text))
    if (s.only_if) line = t('onlyIf', { what: plain(s.only_if) }) + '. ' + line
    for (const b of partsOf(s.boxes)) line += ' ' + end([plain(b.label), plain(b.text)].filter(Boolean).join(': '))
    out.push(line)
  }
  // The table as the screen shows it: each row, its first cell, then heading and cell.
  const head = Array.isArray(phase.table?.head) ? phase.table.head : []
  for (const row of Array.isArray(phase.table?.rows) ? phase.table.rows : []) {
    if (!Array.isArray(row)) continue
    out.push(end([plain(row[0]), ...row.slice(1).map((cell, i) => plain(head[i + 1]) + ': ' + plain(cell))].filter(Boolean).join(', ')))
  }
  if (phase.checkpoint) {
    out.push(end(t('checkpointWord') + ': ' + plain(phase.checkpoint.text)))
    for (const item of listOf(phase.checkpoint.items)) out.push(end(plain(item)))
  }
  if (phase.watch) out.push(t('watchOut') + ': ' + end(plain(phase.watch)))
  if (phase.stop) out.push(t('stop') + ': ' + end(plain(phase.stop)))
  if (phase.note) out.push(end(plain(phase.note)))
  return out.join(' ')
}

// Text is spoken one sentence at a time, so Pause can pick up again at the
// sentence it stopped in. A very long sentence is cut at a space; some
// phones stop a long piece part way through.
export function pieces(text, max = 220) {
  const out = []
  for (const sentence of sentences(String(text))) {
    let rest = sentence.trim()
    while (rest.length > max) {
      let cut = rest.lastIndexOf(' ', max)
      if (cut < 1) cut = max
      out.push(rest.slice(0, cut).trim())
      rest = rest.slice(cut).trim()
    }
    // A piece of marks alone ("." left by a web address) says nothing; some
    // phones never finish a silent piece, so it is left out.
    if (/[\p{L}\p{N}]/u.test(rest)) out.push(rest)
  }
  return out
}

// A full stop after a number ("1. Schritt", "17. Dezember"), a single letter
// ("z. B."), a short form with dots ("e.g.") or a known short form does not
// end a sentence.
const SHORT = new Set(['ca', 'bzw', 'usw', 'vs', 'etc', 'nr', 'dr', 'mr', 'mrs', 'ms', 'approx', 'inkl', 'ggf', 'evtl', 'max', 'min', 'no', 'st'])
function sentences(text) {
  const out = []
  let from = 0
  for (const m of text.matchAll(/[.!?]\s+/g)) {
    const endAt = m.index + 1
    if (text[m.index] === '.') {
      const word = (text.slice(from, m.index).match(/(\S+)$/) || [''])[0].replace(/^[("'„“]+/, '')
      if (/^\d+$/.test(word) || /^\p{L}$/u.test(word) || word.includes('.') || SHORT.has(word.toLowerCase())) continue
    }
    out.push(text.slice(from, endAt))
    from = m.index + m[0].length
  }
  out.push(text.slice(from))
  return out
}

// What is being read: { id, parts, at, lang, paused } or null. at is the
// sentence now speaking, or the one to start again from after Pause.
let current = null
let run = null // the reading now going; a stopped or paused one is ignored
const watchers = new Set()
const tell = () => { const now = speakingNow(); for (const w of watchers) w(now) }

// Which part is reading or paused, for the buttons: { id, paused } or null.
export function speakingNow() { return current ? { id: current.id, paused: current.paused } : null }
export function watchSpeaking(fn) { watchers.add(fn); return () => watchers.delete(fn) }

const LANG = { en: 'en-US', de: 'de-DE' }
const sameLang = (v, tag) => typeof v?.lang === 'string' && v.lang.replace('_', '-').toLowerCase() === tag.toLowerCase()

// Reads text from the start; id names the part, so its button can show Pause.
export function speak(id, text, lang) {
  stopSpeaking()
  const parts = pieces(text)
  if (!parts.length || !canSpeak()) return
  current = { id, parts, at: 0, lang, paused: false }
  play()
}

// Stops the voice but keeps the place.
export function pauseSpeaking() {
  if (!current || current.paused) return
  current.paused = true
  run = null
  window.speechSynthesis.cancel()
  tell()
}

// Goes on from the sentence that was speaking when Pause was tapped.
export function resumeSpeaking() {
  if (!current || !current.paused) return
  current.paused = false
  play()
}

// Ends the reading; the next Listen starts from the beginning.
export function stopSpeaking() {
  if (!canSpeak()) return
  const had = current
  current = null
  run = null
  window.speechSynthesis.cancel()
  if (had) tell()
}

function play() {
  const synth = window.speechSynthesis
  const me = {}
  run = me
  const now = current
  const tag = LANG[now.lang] || now.lang || 'en-US'
  try {
    // The phone's own default voice when it speaks this language; otherwise
    // the language alone chooses, so no odd voice is picked from the list.
    const voice = synth.getVoices().find(v => v.default && sameLang(v, tag)) || null
    if (synth.paused) synth.resume() // left paused after the app was in the background
    for (let i = now.at; i < now.parts.length; i++) {
      const u = new window.SpeechSynthesisUtterance(now.parts[i])
      u.lang = tag
      if (voice) u.voice = voice
      u.onstart = () => { if (run === me) now.at = i }
      u.onend = () => {
        if (run !== me) return
        now.at = i + 1
        if (i === now.parts.length - 1) { current = null; run = null; tell() }
      }
      // The phone broke in (a call, Siri, the screen locking): keep the place.
      // Any other failure stops the rest, and the button goes back.
      u.onerror = (e) => {
        if (run !== me) return
        if (e?.error === 'interrupted' || e?.error === 'canceled' || document.hidden) pauseSpeaking()
        else stopSpeaking()
      }
      synth.speak(u) // queued straight from the tap, which the phone requires
    }
  } catch {
    // The phone refused: anything queued is dropped and the button goes back to Listen.
    current = null
    run = null
    try { synth.cancel() } catch { /* nothing more to do */ }
  }
  tell()
}
