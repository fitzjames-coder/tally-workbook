import { progressOf } from './kitShape'

// Reads kit text, pasted or from a kit file, into a kit the app can keep.
// The format is written down in docs/kit-format.md.
// Nothing here trusts the text: every field is checked, only known fields
// are kept, and the first thing that is wrong is reported in plain words.

export const KIT_FORMAT = 'tally-kit'
export const KIT_FORMAT_VERSION = 1
// Until pictures are built and their storage is settled (brief P5).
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
const short = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : text(v))
const texts = (v) => (Array.isArray(v) ? v.map(text).filter(Boolean) : [])
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

// Kit text often arrives wrapped: inside a code block, or with a sentence
// before or after it. The kit is the part from the first { to the last }.
function parseBlock(raw) {
  const from = raw.indexOf('{')
  const to = raw.lastIndexOf('}')
  if (from === -1 || to <= from) fail('errKitNotJson')
  const block = raw.slice(from, to + 1)
  try {
    return JSON.parse(block)
  } catch {
    // Some keyboards and chat apps swap straight quotes for curly ones.
    try {
      return JSON.parse(block.replace(/[“”„]/g, '"').replace(/[‘’]/g, "'"))
    } catch {
      return fail('errKitNotJson')
    }
  }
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
  claim(lines, key)
  const step = { key, text: body }
  if (text(s.only_if)) step.only_if = text(s.only_if)
  const boxes = readBoxes(s.boxes ?? s.cmd)
  if (boxes.length) step.boxes = boxes
  if (short(s.picture)) step.picture = short(s.picture)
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
  claim(phases, key) // notes are stored by big-step key
  const phase = { key, title }
  for (const field of ['only_if', 'tool', 'input', 'output', 'intro']) {
    if (text(p[field])) phase[field] = text(p[field])
  }
  if (short(p.picture)) phase.picture = short(p.picture)
  phase.steps = (Array.isArray(p.steps) ? p.steps : []).map(s => readStep(s, n, lines))
  if (p.table != null) phase.table = readTable(p.table, n)
  if (p.checkpoint != null) {
    const c = isObject(p.checkpoint) ? p.checkpoint : {}
    const ckey = short(c.key)
    const ctext = text(c.text)
    if (!ckey || !ctext) fail('errKitStep', { n })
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

// Pictures ride along untouched for now; they are shown from a later step.
function readPictures(v) {
  const pictures = {}
  if (!isObject(v)) return pictures
  for (const [key, pic] of Object.entries(v)) {
    if (!isObject(pic)) continue
    const out = {}
    if (text(pic.alt)) out.alt = text(pic.alt)
    if (text(pic.svg).startsWith('<svg')) out.svg = text(pic.svg)
    else if (text(pic.data).startsWith('data:image/')) out.data = text(pic.data)
    if (out.svg || out.data) pictures[key] = out
  }
  return pictures
}

function readLinks(v) {
  if (!Array.isArray(v)) return []
  return v.filter(isObject)
    .map(l => ({ label: text(l.label) || text(l.url), url: text(l.url) }))
    .filter(l => /^https?:\/\//i.test(l.url))
}

/**
 * Settles with { ok: true, kit, facts } or { ok: false, error, vars }.
 * error is a key of the strings table; facts are the numbers shown before
 * the kit is imported.
 */
export function readKit(raw) {
  try {
    if (typeof raw !== 'string' || raw.trim() === '') fail('errKitEmpty')
    if (raw.length > MAX_KIT_CHARS) fail('errKitTooBig')
    const data = parseBlock(raw)
    if (!isObject(data) || data.format !== KIT_FORMAT) fail('errKitNotKit')
    if (Number(data.format_version) > KIT_FORMAT_VERSION) fail('errKitNewer')

    const kit = { format: KIT_FORMAT, format_version: KIT_FORMAT_VERSION }
    kit.id = short(data.id)
    kit.title = text(data.title)
    kit.version = short(data.version)
    kit.language = short(data.language).toLowerCase()
    if (!kit.id) fail('errKitHead', { field: 'id' })
    if (!kit.title) fail('errKitHead', { field: 'title' })
    if (!kit.version) fail('errKitHead', { field: 'version' })
    if (!/^[a-z]{2}$/.test(kit.language)) fail('errKitHead', { field: 'language' })

    for (const field of ['source', 'group', 'summary']) {
      if (text(data[field])) kit[field] = text(data[field])
    }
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
    const links = readLinks(data.links)
    if (links.length) kit.links = links

    const p = progressOf({ content: kit })
    return { ok: true, kit, facts: { phases: p.phases, checks: p.total } }
  } catch (err) {
    if (err instanceof KitProblem) return { ok: false, error: err.error, vars: err.vars }
    throw err
  }
}

// The database row for a kit: a few facts in their own columns for the
// list, and the whole kit as it was read.
export function rowFromKit(kit) {
  return { title: kit.title, kit_version: kit.version, source: kit.source || null, language: kit.language, content: kit }
}
