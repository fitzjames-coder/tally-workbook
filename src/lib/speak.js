import { listOf, partsOf } from './kitShape'

// Read aloud (Step 6c). The phone's own voice reads one part of a kit: the
// opening part or one big step. It is free, works without a connection and
// spends no AI credit. Only one part speaks at a time.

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

// Long text is spoken in pieces, because some phones stop a long piece part
// way through. Pieces end at a sentence where they can.
function pieces(text, max = 220) {
  const out = []
  let rest = text
  while (rest.length > max) {
    let cut = Math.max(rest.lastIndexOf('. ', max), rest.lastIndexOf('? ', max), rest.lastIndexOf('! ', max))
    if (cut < max / 3) cut = rest.lastIndexOf(' ', max)
    if (cut < 1) cut = max
    out.push(rest.slice(0, cut + 1).trim())
    rest = rest.slice(cut + 1)
  }
  if (rest.trim()) out.push(rest.trim())
  return out
}

let current = null // { id, onEnd, parts }: the pieces are kept so none is lost before it speaks
const LANG = { en: 'en-US', de: 'de-DE' }
const sameLang = (v, tag) => typeof v?.lang === 'string' && v.lang.replace('_', '-').toLowerCase() === tag.toLowerCase()

// Speaks text; id names the part, so its button can show Stop. Calls
// onEnd(id) once it has finished or was stopped.
export function speak(id, text, lang, onEnd) {
  stopSpeaking()
  try { start(id, text, lang, onEnd) } catch {
    // The phone refused: the button goes back to Listen.
    current = null
    onEnd?.(id)
  }
}

function start(id, text, lang, onEnd) {
  const synth = window.speechSynthesis
  const parts = pieces(text)
  const me = { id, onEnd, parts: [] }
  current = me
  const tag = LANG[lang] || lang || 'en-US'
  // The phone's own default voice when it speaks this language; otherwise
  // the language alone chooses, so no odd voice is picked from the list.
  const voice = synth.getVoices().find(v => v.default && sameLang(v, tag)) || null
  parts.forEach((p, i) => {
    const u = new window.SpeechSynthesisUtterance(p)
    u.lang = tag
    if (voice) u.voice = voice
    me.parts.push(u)
    if (i === parts.length - 1) {
      u.onend = () => { if (current === me) { current = null; onEnd?.(id) } }
    }
    // One piece failed: the rest stop too, and the button goes back.
    u.onerror = () => { if (current === me) { current = null; synth.cancel(); onEnd?.(id) } }
    synth.speak(u) // queued straight from the tap, which the phone requires
  })
}

export function stopSpeaking() {
  if (!canSpeak()) return
  const was = current
  current = null
  window.speechSynthesis.cancel()
  if (was) was.onEnd?.(was.id)
}
