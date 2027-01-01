// The idea bank (Step 16): one small card per idea, made in a chat and kept
// here until it grows into a roadmap or goes in the drawer. An idea rides in
// workbook_kits as its own format, filed under "archived" so an app from
// before this step keeps it out of the way. See docs/idea-format.md.
import { MAX_KIT_CHARS, parseBlock } from './kitFormat.js'

export const IDEA_FORMAT = 'tally-idea'
export const IDEA_FORMAT_VERSION = 1
// The order they show in; rejected ones are in the drawer.
export const IDEA_STATES = ['chewing', 'banked', 'promoted', 'rejected']
// Room to spare over what the prompts ask for. Over it, the card is turned
// down with a message: nothing is ever cut off without a word.
const DETAILS_MAX = 40
const LIMITS = { what: 3000, why: 3000, question: 1500 }
const DETAIL_CHARS = 1000

export const isIdea = (row) => row?.content?.format === IDEA_FORMAT
export const ideaState = (row) => (IDEA_STATES.includes(row?.content?.status) ? row.content.status : 'banked')

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const cut = (s, n) => Array.from(s).slice(0, n).join('')
const full = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\r\n?/g, '\n').trim() : '')
const size = (s) => Array.from(s).length
const text = (v, n) => (typeof v === 'string' || typeof v === 'number' ? cut(String(v).replace(/\r\n?/g, '\n').trim(), n) : '')
const plain = (raw) => raw.replace(/[\u201C\u201D\u201E]/g, '"')
const idOf = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '')

export function looksLikeIdea(raw) {
  return typeof raw === 'string' && /"format"\s*:\s*"tally-idea"/.test(plain(raw))
}

// Reads an idea card out of pasted text or a file. Answers { ok, idea } or
// { ok: false, error, vars }. Only the title and what it is must be there.
export function readIdea(raw) {
  const no = (error, vars) => ({ ok: false, error, vars })
  if (typeof raw !== 'string' || raw.trim() === '') return no('errKitEmpty')
  if (raw.length > MAX_KIT_CHARS) return no('errKitTooBig')
  let data
  try { data = parseBlock(raw, IDEA_FORMAT) } catch { return no('errIdeaNot') }
  if (!isObject(data) || data.format !== IDEA_FORMAT) return no('errIdeaNot')
  if (Number(data.format_version) > IDEA_FORMAT_VERSION) return no('errKitNewer')
  const idea = { format: IDEA_FORMAT, format_version: IDEA_FORMAT_VERSION }
  idea.title = text(data.title, 200).replace(/\s+/g, ' ')
  if (!idea.title) return no('errIdeaPart', { part: '"title"' })
  // A title without Latin letters or digits still gets an id, the same one each time.
  idea.id = idOf(text(data.id, 200)) || idOf(idea.title) || 'idea-' + Array.from(idea.title).reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7).toString(36)
  // A version written as a number loses its last zero (1.10), so it is read as written.
  const written = typeof data.version === 'number' ? (plain(raw).match(/"version"\s*:\s*(\d[\d.]*)/) || [])[1] : null
  const said = written || text(data.version, 40)
  idea.version = said ? (said.match(/^(?:v|version)?\s*(\d+(?:\.\d+)*)/i) || [])[1] : '1.0'
  if (!idea.version) return no('errIdeaPart', { part: '"version"' })
  const lang = text(data.language, 10).toLowerCase().slice(0, 2)
  idea.language = /^[a-z]{2}$/.test(lang) ? lang : 'en'
  const source = text(data.source, 100)
  if (source) idea.source = source
  for (const [field, max] of Object.entries(LIMITS)) {
    const v = full(data[field])
    if (size(v) > max) return no('errIdeaLong', { part: `"${field}"` })
    if (v) idea[field] = v
  }
  if (!idea.what) return no('errIdeaPart', { part: '"what"' })
  const details = (Array.isArray(data.details) ? data.details : [data.details]).map(full).filter(Boolean)
  if (details.length > DETAILS_MAX || details.some(d => size(d) > DETAIL_CHARS)) return no('errIdeaLong', { part: '"details"' })
  if (details.length) idea.details = details
  // A chat may say banked or chewing. Promoted and rejected are yours to tap.
  idea.status = text(data.status, 20).toLowerCase() === 'chewing' ? 'chewing' : 'banked'
  return { ok: true, idea }
}

export function rowFromIdea(idea) {
  return { title: idea.title, kit_version: idea.version, source: idea.source || null, language: idea.language, group_name: null, content: idea }
}

// A newer version of an idea you have: its text is replaced. Coming back from
// a chat means it was chewed on, so a banked or rejected idea is up for
// chewing again; a promoted one stays promoted.
export function newerIdea(idea, before) {
  return { ...idea, status: before?.status === 'promoted' ? 'promoted' : 'chewing' }
}

// The idea as a chat should see it. The state stays out: that is yours.
export function ideaJson(row) {
  const { status, ...rest } = row.content // eslint-disable-line no-unused-vars
  return JSON.stringify(rest, null, 1)
}
