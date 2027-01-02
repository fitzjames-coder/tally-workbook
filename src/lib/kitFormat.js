import { groupName, progressOf } from './kitShape'
import { DATA_IMAGE, SVG_START } from './pictures'
import { isWebAddress, readFileRefs, readFiles } from './files'
import { readModels } from './models'
import { SAMPLE_SOURCE } from './sampleKit'

// Reads kit text, pasted or from a kit file, into a kit the app can keep.
// The format is written down in docs/kit-format.md.
// Nothing here trusts the text: every field is checked, only known fields
// are kept, and the first thing that is wrong is reported in plain words.

export const KIT_FORMAT = 'tally-kit'
export const KIT_FORMAT_VERSION = 1
// A kit file, pictures included, is at most 1 MB: pictures live in the kit's own row (P5).
export const MAX_KIT_CHARS = 1024 * 1024
const LEVELS = ['simple', 'concise', 'detailed']

class KitProblem extends Error {
  constructor(error, vars) {
    super(error)
    this.error = error // a key of the strings table
    this.vars = vars
  }
}
const fail = (error, vars) => { throw new KitProblem(error, vars) }

const text = (v) => (typeof v === 'string' ? v.trim() : '')
// A short value may arrive as a number ("version": 1.2, "key": 1).
const VERSION_MAX = 20
const short = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : text(v))
const texts = (v) => (Array.isArray(v) ? v.map(text).filter(Boolean) : [])
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

// Keys and picture names are short and plain. They are shown on a chip,
// stored beside ticks and notes, and used to look things up, so nothing
// odd is let in: no spaces, nothing long, and no word that already means
// something on every object ("constructor", "toString").
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,11}$/
const isKey = (key) => KEY.test(key) && !(key in Object.prototype)
function needKey(key) {
  if (!isKey(key)) fail('errKitKey', { key: key.slice(0, 30) })
}

// Kit text often arrives wrapped: inside a code block, or with sentences
// before and after it, and those sentences may hold braces of their own.
// So the kit is looked for: first from the brace in front of "format" to
// the brace that closes it, then the same from each of the first opening
// braces, and last the widest cut there is. The first cut that reads as a
// kit wins.
const NOTHING = Symbol('nothing')

// Where the brace opened at `from` is closed again, or -1.
function closeOf(raw, from) {
  let depth = 0
  let inText = false
  let skip = false
  for (let i = from; i < raw.length; i++) {
    const ch = raw[i]
    if (inText) {
      if (skip) skip = false
      else if (ch === '\\') skip = true
      else if (ch === '"') inText = false
    } else if (ch === '"') inText = true
    else if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

function tryParse(block) {
  try { return JSON.parse(block) } catch { /* try the next way */ }
  // Some keyboards and chat apps swap straight double quotes for curly ones.
  try { return JSON.parse(block.replace(/[\u201C\u201D\u201E]/g, '"')) } catch { return NOTHING }
}

const OPENINGS_TRIED = 20

export function parseBlock(raw, format = KIT_FORMAT) {
  const first = raw.indexOf('{')
  const last = raw.lastIndexOf('}')
  if (first === -1) fail('errKitNotJson')
  // What the text reads as when it is not a kit. Only a cut that runs to
  // the very last brace is remembered, so a kit that was cut off is never
  // taken for some small thing that stood in front of it.
  let other = NOTHING
  const tryCut = (from) => {
    const to = closeOf(raw, from)
    if (to === -1) return NOTHING
    const data = tryParse(raw.slice(from, to + 1))
    if (isObject(data) && data.format === format) return data
    if (from === first && to === last && data !== NOTHING) other = data
    return NOTHING
  }

  const mark = raw.search(/["\u201C\u201E]format["\u201C\u201D]/)
  const named = mark === -1 ? -1 : raw.lastIndexOf('{', mark)
  if (named !== -1) {
    const kit = tryCut(named)
    if (kit !== NOTHING) return kit
  }
  let from = first
  for (let n = 0; from !== -1 && n < OPENINGS_TRIED; n++) {
    if (from !== named) {
      const kit = tryCut(from)
      if (kit !== NOTHING) return kit
    }
    from = raw.indexOf('{', from + 1)
  }
  if (last > first) {
    const data = tryParse(raw.slice(first, last + 1))
    if (isObject(data) && data.format === format) return data
    if (data !== NOTHING && other === NOTHING) other = data
  }
  if (other === NOTHING) fail('errKitNotJson')
  return other
}

// Ticks are stored by line key, so a key may be used once per kit.
function claim(seen, key) {
  if (seen.has(key)) fail('errKitDupKey', { key })
  seen.add(key)
}

// The dark boxes of a step: a list, or one box on its own.
function readBoxes(v) {
  const boxes = Array.isArray(v) ? v : isObject(v) ? [v] : []
  return boxes.filter(isObject).map(b => ({ label: text(b.label), text: text(b.text) })).filter(b => b.text)
}

function readStep(s, n, lines) {
  if (!isObject(s)) fail('errKitStep', { n })
  const key = short(s.key)
  const body = text(s.text)
  if (!key || !body) fail('errKitStep', { n })
  needKey(key)
  claim(lines, key)
  const step = { key, text: body }
  if (text(s.only_if)) step.only_if = text(s.only_if)
  const boxes = readBoxes(s.boxes ?? s.cmd)
  if (boxes.length) step.boxes = boxes
  if (isKey(short(s.picture))) step.picture = short(s.picture)
  if (isKey(short(s.model))) step.model = short(s.model) // Step 15: a 3D model, by name
  const files = readFileRefs([].concat(s.file ?? [], s.files ?? [])) // Step 17: files of the kit, by key
  if (files) step.files = files
  return step
}

function readTable(tb, n) {
  if (!isObject(tb) || !Array.isArray(tb.head) || !Array.isArray(tb.rows)) fail('errKitTable', { n })
  const head = tb.head.map(text)
  if (head.length === 0 || head.some(h => !h) || tb.rows.length === 0) fail('errKitTable', { n })
  const rows = tb.rows.map(row => {
    if (!Array.isArray(row) || row.length !== head.length) fail('errKitTable', { n })
    return row.map(short)
  })
  return { head, rows }
}

function readPhase(p, n, phases, lines) {
  if (!isObject(p)) fail('errKitPhase', { n })
  const key = short(p.key)
  const title = text(p.title)
  if (!key || !title) fail('errKitPhase', { n })
  needKey(key)
  claim(phases, key) // notes are stored by big-step key
  const phase = { key, title }
  for (const field of ['only_if', 'tool', 'input', 'output', 'intro']) {
    if (text(p[field])) phase[field] = text(p[field])
  }
  if (isKey(short(p.picture))) phase.picture = short(p.picture)
  if (isKey(short(p.model))) phase.model = short(p.model)
  const files = readFileRefs([].concat(p.file ?? [], p.files ?? []))
  if (files) phase.files = files
  phase.steps = (Array.isArray(p.steps) ? p.steps : []).map(s => readStep(s, n, lines))
  if (p.table != null) phase.table = readTable(p.table, n)
  if (p.checkpoint != null) {
    const c = isObject(p.checkpoint) ? p.checkpoint : {}
    const ckey = short(c.key)
    const ctext = text(c.text)
    if (!ckey || !ctext) fail('errKitStep', { n })
    needKey(ckey)
    claim(lines, ckey)
    phase.checkpoint = { key: ckey, text: ctext }
    if (texts(c.items).length) phase.checkpoint.items = texts(c.items)
  }
  for (const field of ['watch', 'stop', 'note']) {
    if (text(p[field])) phase[field] = text(p[field])
  }
  if (phase.steps.length === 0 && !phase.checkpoint) fail('errKitPhase', { n })
  return phase
}

// Pictures ride inside the kit file and are kept in the kit's own row (P5).
function readPictures(v) {
  const pictures = []
  if (!isObject(v)) return {}
  for (const [name, pic] of Object.entries(v)) {
    if (!isKey(name) || !isObject(pic)) continue
    const out = {}
    if (text(pic.alt)) out.alt = text(pic.alt)
    // A drawing may open with an XML line or a comment before <svg>. A
    // picture must be a plain image type, sent as base64.
    if (SVG_START.test(text(pic.svg))) out.svg = text(pic.svg)
    else if (DATA_IMAGE.test(text(pic.data))) out.data = text(pic.data).replace(/\s+/g, '')
    // A real photo from the web (ruled 17 Dec, Alpha): its https address,
    // and the page it is on. It loads only as an image, and only online.
    else if (isWebAddress(text(pic.url))) {
      out.url = text(pic.url)
      if (isWebAddress(text(pic.page))) out.page = text(pic.page)
    }
    if (out.svg || out.data || out.url) pictures.push([name, out])
  }
  return Object.fromEntries(pictures)
}

function readLinks(v) {
  if (!Array.isArray(v)) return []
  return v.filter(isObject)
    .map(l => ({ label: text(l.label) || text(l.url), url: text(l.url) }))
    .filter(l => /^https?:\/\//i.test(l.url))
}

const NOTE_MAX = 20000
function readProgress(raw, lines, phases) {
  if (!isObject(raw)) return null
  const ticks = [...new Set(Array.isArray(raw.ticks) ? raw.ticks.filter(k => typeof k === 'string' && lines.has(k)) : [])]
  const notes = {}
  if (isObject(raw.notes)) {
    for (const [key, body] of Object.entries(raw.notes)) {
      if (phases.has(key) && typeof body === 'string' && body.trim()) notes[key] = Array.from(body).slice(0, NOTE_MAX).join('') // never splits an emoji
    }
  }
  return ticks.length || Object.keys(notes).length ? { ticks, notes } : null
}

/**
 * Settles with { ok: true, kit, facts, progress } or { ok: false, error, vars }.
 * error is a key of the strings table; facts are the numbers shown before
 * the kit is imported; progress is a shared kit's ticks and notes, or null.
 */
export function readKit(raw) {
  try {
    if (typeof raw !== 'string' || raw.trim() === '') fail('errKitEmpty')
    if (raw.length > MAX_KIT_CHARS) fail('errKitTooBig')
    const data = parseBlock(raw)
    if (!isObject(data) || data.format !== KIT_FORMAT) fail('errKitNotKit')
    if (Number(data.format_version) > KIT_FORMAT_VERSION) fail('errKitNewer')

    const kit = { format: KIT_FORMAT, format_version: KIT_FORMAT_VERSION }
    kit.id = short(data.id).toLowerCase() // one kit, however its name is written
    kit.title = text(data.title)
    // A version written as a bare number is taken as written, so 1.10
    // stays 1.10 and 2.0 stays 2.0 (the number itself would lose its zeros).
    const written = typeof data.version === 'number' ? (raw.match(/"version"\s*:\s*(\d[\d.]*)/) || [])[1] : null
    kit.version = (written || short(data.version)).replace(/^v\s*(?=\d)/i, '') // "v1.2" is kept as 1.2: the app writes the "v" itself
    if (kit.version.length > VERSION_MAX) fail('errKitHead', { field: 'version' })
    kit.language = short(data.language).toLowerCase()
    if (!kit.id) fail('errKitHead', { field: 'id' })
    if (!kit.title) fail('errKitHead', { field: 'title' })
    if (!kit.version) fail('errKitHead', { field: 'version' })
    if (!/^[a-z]{2}$/.test(kit.language)) fail('errKitHead', { field: 'language' })

    for (const field of ['source', 'group', 'summary', 'origin']) {
      if (text(data[field])) kit[field] = text(data[field])
    }
    if (kit.source === SAMPLE_SOURCE) delete kit.source // only the built-in sample is the sample
    if (LEVELS.includes(text(data.level).toLowerCase())) kit.level = text(data.level).toLowerCase()
    if (texts(data.needs).length) kit.needs = texts(data.needs)
    if (texts(data.notes).length) kit.notes = texts(data.notes)
    for (const field of ['watch', 'stop']) {
      if (text(data[field])) kit[field] = text(data[field])
    }

    if (!Array.isArray(data.phases) || data.phases.length === 0) fail('errKitNoPhases')
    const phases = new Set()
    const lines = new Set()
    kit.phases = data.phases.map((p, i) => readPhase(p, i + 1, phases, lines))

    const pictures = readPictures(data.pictures)
    if (Object.keys(pictures).length) kit.pictures = pictures
    // Step 12: a cover picture for the kit's front card, one of its own
    // pictures by name, and "keep" for a permanent kit.
    if (isKey(short(data.cover)) && kit.pictures && Object.prototype.hasOwnProperty.call(kit.pictures, short(data.cover))) kit.cover = short(data.cover)
    if (data.keep === true) kit.kept = true
    // Step 15: 3D models, checked as data. A step or line that names a
    // model the kit doesn't carry shows none; an update without models
    // keeps the ones the kit already has (kitUpdate).
    const m = readModels(data.models)
    if (m.error) fail(m.error, m.vars)
    if (Object.keys(m.models).length) kit.models = m.models
    // Step 17: files to download, each a row that opens the page it is on.
    const fl = readFiles(data.files, kit.pictures)
    if (fl.error) fail(fl.error, fl.vars)
    if (fl.files) kit.files = fl.files
    const links = readLinks(data.links)
    if (links.length) kit.links = links

    const p = progressOf({ content: kit })
    if (p.total === 0) fail('errKitNoCount') // every line is "only if": it could never be done
    // A shared kit can carry the sender's ticks and notes (P9, Bravo). They
    // are not part of the kit itself: only lines and big steps this kit has
    // are kept, and they go into the ticks and notes tables, not the kit.
    const progress = readProgress(data.progress, lines, phases)
    return { ok: true, kit, facts: { phases: p.phases, checks: p.total }, progress }
  } catch (err) {
    if (err instanceof KitProblem) return { ok: false, error: err.error, vars: err.vars }
    throw err
  }
}

// The database row for a kit: a few facts in their own columns for the
// list, and the whole kit as it was read.
export function rowFromKit(kit) {
  return { title: kit.title, kit_version: kit.version, source: kit.source || null, language: kit.language, group_name: groupName(kit.group), content: kit }
}
