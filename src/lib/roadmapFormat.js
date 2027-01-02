import { parseBlock, MAX_KIT_CHARS } from './kitFormat'
import { partsOf } from './kitShape'
import { keepImages, readFileRefs, readFiles, withoutImages } from './files'
import { updateFileRules } from './aiPrompt'
import { readModels } from './models'

// Roadmaps (Step 9, 17 Dec 2026): a project's big features in build order,
// each with its small builds. They live in the same table as kits, told
// apart by their format, and never show among the kits.
// Ticks: "f<key>" for a feature, the build's own key for a build.
// Notes: one per feature, under the feature's key.

export const ROADMAP_FORMAT = 'tally-roadmap'
export const ROADMAP_FORMAT_VERSION = 1

class RoadmapProblem extends Error {
  constructor(error, vars) { super(error); this.error = error; this.vars = vars }
}
const fail = (error, vars) => { throw new RoadmapProblem(error, vars) }
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const short = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : text(v))
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,10}$/ // 11 at most, so a feature's tick key (f + key) fits in 12
const isKey = (key) => KEY.test(key) && !(key in Object.prototype)
const TITLE_MAX = 200
const cut = (s, n) => Array.from(s).slice(0, n).join('')

// Sketches (Step 11): whole HTML pages for the layout, on the roadmap and on
// a feature. They ride inside the roadmap, so Update versions them.
export const SKETCH_MAX_CHARS = 400000
const SKETCHES_PER_PLACE = 6
const SKETCHES_MAX = 20
function readSketches(v, where, count) {
  if (v === undefined || v === null) return undefined
  if (!Array.isArray(v)) fail('errRoadSketch', { where })
  if (v.length > SKETCHES_PER_PLACE) fail('errRoadSketchMany', { where, max: SKETCHES_PER_PLACE })
  const out = v.map((sk, i) => {
    if (!isObject(sk) || typeof sk.html !== 'string' || sk.html.trim() === '') fail('errRoadSketch', { where })
    if (sk.html.length > SKETCH_MAX_CHARS) fail('errRoadSketchBig', { where })
    return { title: cut(text(sk.title), 120) || 'Sketch ' + (i + 1), html: sk.html }
  })
  count.n += out.length
  if (count.n > SKETCHES_MAX) fail('errRoadSketchMany', { where, max: SKETCHES_MAX })
  return out.length ? out : undefined
}

export const isRoadmap = (row) => row?.content?.format === ROADMAP_FORMAT
export const featureTick = (key) => 'f' + key

// Does this text look like a roadmap rather than a kit? Only a quick look,
// to send it to the right reader.
export function looksLikeRoadmap(raw) {
  return typeof raw === 'string' && /"format"\s*:\s*"tally-roadmap"/.test(raw.replace(/[\u201C\u201D\u201E]/g, '"'))
}

export function readRoadmap(raw) {
  try {
    if (typeof raw !== 'string' || raw.trim() === '') fail('errKitEmpty')
    if (raw.length > MAX_KIT_CHARS) fail('errKitTooBig')
    const data = parseBlock(raw, ROADMAP_FORMAT)
    if (!isObject(data) || data.format !== ROADMAP_FORMAT) fail('errRoadmapNot')
    if (Number(data.format_version) > ROADMAP_FORMAT_VERSION) fail('errKitNewer')
    const rm = { format: ROADMAP_FORMAT, format_version: ROADMAP_FORMAT_VERSION }
    rm.id = short(data.id).toLowerCase()
    rm.title = cut(text(data.title), TITLE_MAX)
    const written = typeof data.version === 'number' ? (raw.match(/"version"\s*:\s*(\d[\d.]*)/) || [])[1] : null
    rm.version = (written || short(data.version)).replace(/^v\s*(?=\d)/i, '')
    rm.language = (short(data.language) || 'en').toLowerCase()
    if (!rm.id || rm.id.length > 80) fail('errRoadHead', { field: 'id' })
    if (!rm.title) fail('errRoadHead', { field: 'title' })
    if (!rm.version || rm.version.length > 20) fail('errRoadHead', { field: 'version' })
    if (!/^[a-z]{2}$/.test(rm.language)) fail('errRoadHead', { field: 'language' })
    for (const field of ['source', 'origin', 'goal']) if (text(data[field])) rm[field] = cut(text(data[field]), 1000)
    if (!Array.isArray(data.features) || data.features.length === 0) fail('errRoadmapNoFeatures')
    const sketchCount = { n: 0 }
    const topSketches = readSketches(data.sketches, 'roadmap', sketchCount)
    if (topSketches) rm.sketches = topSketches
    const keys = new Set()
    const useKey = (k) => {
      if (!isKey(k)) fail('errKitKey', { key: k.slice(0, 30) })
      if (keys.has(k)) fail('errKitDupKey', { key: k })
      keys.add(k)
    }
    rm.features = data.features.map((f, i) => {
      if (!isObject(f)) fail('errRoadmapFeature', { n: i + 1 })
      const feature = { key: short(f.key) || String(i + 1), title: cut(text(f.title), TITLE_MAX) }
      useKey(feature.key)
      if (!feature.title) fail('errRoadmapFeature', { n: i + 1 })
      if (text(f.why)) feature.why = cut(text(f.why), 500)
      if (f.only_if) feature.only_if = text(f.only_if) || 'wanted'
      const fSketches = readSketches(f.sketches, feature.key, sketchCount)
      if (fSketches) feature.sketches = fSketches
      if (isKey(short(f.model))) feature.model = short(f.model) // Step 15: a 3D model, by name
      const fFiles = readFileRefs([].concat(f.file ?? [], f.files ?? [])) // Step 17: files of the roadmap, by key
      if (fFiles) feature.files = fFiles
      feature.builds = (Array.isArray(f.builds) ? f.builds : []).map((b, j) => {
        if (!isObject(b)) fail('errRoadmapBuild', { n: i + 1, m: j + 1 })
        const build = { key: short(b.key) || (j < 26 ? feature.key + String.fromCharCode(97 + j) : feature.key + '.' + (j + 1)), title: cut(text(b.title), TITLE_MAX) }
        useKey(build.key)
        if (!build.title) fail('errRoadmapBuild', { n: i + 1, m: j + 1 })
        if (b.only_if) build.only_if = text(b.only_if) || 'wanted'
        const bFiles = readFileRefs([].concat(b.file ?? [], b.files ?? []))
        if (bFiles) build.files = bFiles
        return build
      })
      return feature
    })
    // Step 15: 3D models, checked as data; a feature naming a missing one shows none.
    const m = readModels(data.models)
    if (m.error) fail(m.error, m.vars)
    if (Object.keys(m.models).length) rm.models = m.models
    const fl = readFiles(data.files)
    if (fl.error) fail(fl.error, fl.vars)
    if (fl.files) rm.files = fl.files
    // A feature is ticked as f + its key, so no build may use that key.
    for (const f of rm.features) if (keys.has(featureTick(f.key))) fail('errKitDupKey', { key: featureTick(f.key) })
    const p = roadmapProgress({ content: rm, ticks: [] })
    return { ok: true, kit: rm, facts: { features: p.features, builds: p.builds } }
  } catch (e) {
    if (e instanceof RoadmapProblem) return { ok: false, error: e.error, vars: e.vars }
    return { ok: false, error: 'errRoadmapNot' }
  }
}

export function rowFromRoadmap(rm) {
  return { title: rm.title, kit_version: rm.version, source: rm.source || null, language: rm.language, group_name: null, content: rm }
}

// Progress, worked out from the roadmap and its ticks. "Only if" features
// and builds can be ticked but do not count. A feature counts as done when
// it is ticked; its builds give the finer count.
export function roadmapProgress(row) {
  const ticked = new Set(row.ticks || [])
  let features = 0, featuresDone = 0, builds = 0, buildsDone = 0, current = 0, n = 0
  for (const f of partsOf(row.content?.features)) {
    if (f.only_if) continue
    n += 1
    features += 1
    const fDone = ticked.has(featureTick(f.key))
    if (fDone) featuresDone += 1
    else if (current === 0) current = n
    for (const b of partsOf(f.builds)) {
      if (b.only_if) continue
      builds += 1
      if (ticked.has(b.key)) buildsDone += 1
    }
  }
  const share = builds > 0 ? buildsDone / builds : (features > 0 ? featuresDone / features : 0)
  return { features, featuresDone, builds, buildsDone, current, share, finished: features > 0 && featuresDone === features }
}

// What changed between two versions of a roadmap, kept in the new version
// so the roadmap can say so at the top: added, removed, renamed lines.
export function roadmapChanges(oldRm, newRm) {
  const lines = (rm) => {
    const m = new Map()
    for (const f of partsOf(rm?.features)) {
      m.set('F:' + f.key, { key: f.key, title: f.title, feature: true })
      for (const b of partsOf(f.builds)) m.set('B:' + b.key, { key: b.key, title: b.title, feature: false })
    }
    return m
  }
  const a = lines(oldRm), b = lines(newRm)
  const added = [], removed = [], renamed = []
  for (const [k, v] of b) if (!a.has(k)) added.push(v); else if (a.get(k).title !== v.title) renamed.push({ ...v, was: a.get(k).title })
  for (const [k, v] of a) if (!b.has(k)) removed.push(v)
  // Places whose sketches changed: '' for the roadmap's own, else a feature key.
  const sk = (x) => JSON.stringify(partsOf(x).map(y => [y.title, y.html]))
  const sketches = []
  if (sk(oldRm?.sketches) !== sk(newRm.sketches)) sketches.push('')
  const oldF = new Map(partsOf(oldRm?.features).map(f => [f.key, f]))
  for (const f of partsOf(newRm.features)) {
    const was = oldF.get(f.key)
    if (sk(was?.sketches) !== sk(f.sketches) && (was || partsOf(f.sketches).length)) sketches.push(f.key)
  }
  return { from: oldRm?.version || '', to: newRm.version, added, removed, renamed, sketches }
}
export function withChanges(newRm, oldRm) {
  const next = { ...newRm, changes: roadmapChanges(oldRm, newRm) }
  // Models never go to the conversation (they are large), so an update
  // without models keeps the roadmap's own.
  if (oldRm?.models && typeof oldRm.models === 'object') next.models = { ...oldRm.models, ...(next.models || {}) }
  if (next.files) next.files = keepImages(next.files, oldRm?.files)
  return carrySketches(next, oldRm)
}

// A sketch an update replaced or dropped is kept as an earlier sketch, at
// the place it lived ('' for the roadmap, else a feature key), until I
// delete it myself. Earlier sketches never go back to the conversation and
// can't come in from a file: only the app adds them.
const sketchId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
export function carrySketches(newRm, oldRm) {
  const history = partsOf(oldRm?.sketch_history).filter(h => h && typeof h.html === 'string')
  // Decided by the page itself, not its title: a sketch is earlier only when
  // its html no longer appears at that place, and it is filed once.
  const now = new Set()
  const put = (place, list) => partsOf(list).forEach(sk => now.add(place + '\u0000' + sk.html))
  put('', newRm.sketches)
  partsOf(newRm.features).forEach(f => put(f.key, f.sketches))
  const filed = new Set(history.map(h => h.place + '\u0000' + h.html))
  const add = (place, list) => partsOf(list).forEach(sk => {
    const k = place + '\u0000' + sk.html
    if (now.has(k) || filed.has(k)) return
    filed.add(k)
    history.unshift({ id: sketchId(), title: sk.title, html: sk.html, place, from: oldRm?.version || '' })
  })
  add('', oldRm?.sketches)
  partsOf(oldRm?.features).forEach(f => add(f.key, f.sketches))
  const out = { ...newRm }
  if (history.length) out.sketch_history = history; else delete out.sketch_history
  return out
}
export function withoutEarlierSketch(rm, id) {
  const rest = partsOf(rm.sketch_history).filter(h => h.id !== id)
  const out = { ...rm }
  if (rest.length) out.sketch_history = rest; else delete out.sketch_history
  return out
}
export function earlierSketchText(rm, h, featureWord) {
  const where = h.place === '' ? 'the roadmap' : featureWord + ' ' + h.place
  return [
    'TALLY WORKBOOK EARLIER SKETCH',
    '',
    `This is an earlier version of my sketch "${h.title}" (on ${where}), from my roadmap "${rm.title}" v${h.from}. Bring it back as the current sketch at that place in the next roadmap update, unchanged unless I say otherwise.`,
    '',
    h.html,
    '',
  ].join('\n')
}

// The text sent back to the conversation: the roadmap as it stands, with my
// ticks and notes, and what to answer. Works for any AI.
// Every feature and build with its tick, and my notes per feature.
function statusLines(rm, ticked, notes, noteOf, markOptional = false) {
  const lines = []
  for (const f of partsOf(rm.features)) {
    const optFeature = markOptional && f.only_if
    lines.push(`[${ticked.has(featureTick(f.key)) ? 'x' : ' '}] Feature ${f.key}: ${f.title}${optFeature ? ' (only if wanted)' : ''}`)
    for (const b of partsOf(f.builds)) lines.push(`    [${ticked.has(b.key) ? 'x' : ' '}] ${b.key} ${b.title}${b.only_if || optFeature ? ' (only if wanted)' : ''}`)
    const raw = noteOf ? noteOf(f.key) : notes[f.key]
    const n = typeof raw === 'string' ? raw.trim() : ''
    if (n) lines.push('    My notes: ' + n)
  }
  return lines
}

export function roadmapUpdateText(row, noteOf) {
  const rm = row.content
  const ticked = new Set(row.ticks || [])
  const notes = row.notes || {}
  const plain = { ...rm }
  delete plain.changes
  delete plain.sketches_left_out
  delete plain.sketch_history
  delete plain.models_left_out
  delete plain.pictures_left_out
  if (Array.isArray(plain.files)) plain.files = withoutImages(plain.files)
  delete plain.models // large, and they stay in the app; features keep their "model" names
  const lines = statusLines(rm, ticked, notes, noteOf)
  return [
    'TALLY WORKBOOK ROADMAP UPDATE',
    '',
    `This is my roadmap "${rm.title}" (id ${rm.id}, version ${rm.version}) as it stands in my TALLY Workbook app, with my ticks and notes. Look at it together with this conversation.`,
    '',
    'Reply with exactly ONE of these:',
    '- "No change", if the roadmap still fits.',
    `- The updated roadmap as plain JSON text in one code block, or as a downloadable file named ${rm.id}.roadmap.json. Same id, version raised by 0.1, every key I already have kept, new features or builds given new keys, removed ones left out. Then say in one line what changed.`,
    '',
    'SKETCHES: keep every sketch as it is unless it changed in this conversation; a changed sketch gets its whole new html. A new layout sketch goes in "sketches" on the roadmap or on its feature.',
    '',
    ...updateFileRules(Array.isArray(rm.files) && rm.files.length > 0),
    ...(rm.models ? ['', '3D MODELS: they are left out here and stay in my app. Keep every feature\'s "model" name as it is, and leave "models" out of your reply unless a model changed in this conversation.'] : []),
    '',
    'WHERE I AM',
    ...lines,
    '',
    'THE ROADMAP',
    JSON.stringify(plain, null, 1),
    '',
  ].join('\n')
}

// End of build (Step 10, Annex B): the roadmap with my ticks and notes, and
// how to draw the end of build card from them. Works for any AI.
export const END_MODES = ['completed', 'paused', 'abandoned']
export function endOfBuildText(row, mode, noteOf) {
  const rm = row.content
  const ticked = new Set(row.ticks || [])
  const p = roadmapProgress(row)
  const word = { completed: 'COMPLETED', paused: 'PAUSED', abandoned: 'ABANDONED' }[mode] || 'COMPLETED'
  const heading = { completed: 'Build completed', paused: 'Build paused', abandoned: 'Build abandoned' }[mode] || 'Build completed'
  return [
    'TALLY WORKBOOK END OF BUILD',
    '',
    `Mode: ${word}. Roadmap "${rm.title}" (version ${rm.version}). Ticked in my app: ${p.buildsDone} of ${p.builds} builds, ${p.featuresDone} of ${p.features} features (not counting "only if wanted" ones).`,
    '',
    'Draw my end of build card from the roadmap below, as the LAST thing in your reply. Follow my Annex B if you have it; these rules are enough without it:',
    `1. Heading in big bold letters: "${heading}".`,
    '2. Sort every build into Done (ticked, and matches what this conversation shows; a ticked "only if wanted" build counts as done), Shelved (crossed out or set aside on purpose, "only if wanted" builds I never ticked, and anything ready to be built but not built yet) or Not done. If this conversation disagrees with a tick, say so in one line before the card.',
    '3. Share done = done / (all builds - shelved). Banner colour: green #2E7D4F if everything not shelved is done, amber #E8A33D if half or more, red #B23A3A if less than half.',
    '4. On the banner: the heading (cream #F7EBDD on green and red, navy #0D2049 on amber) and a line like "7 of 7 done, 1 shelved". Below it, a dark navy #0D2049 panel: one or two lines summing up the roadmap and the done items in white, shelved items in amber #E8A33D with a few words on why, not done items in light red #F09595. Then, in small print, the app version (for an app) and today\'s date.',
    '5. Never taller than one phone screen: join items on one line with " · " or count them. Leave out an empty list. Nothing in red that I have not already been told about.',
    '6. If you cannot draw cards, give the same content as short text in the same order.',
    '',
    'WHERE I AM',
    ...statusLines(rm, ticked, row.notes || {}, noteOf, true),
    '',
  ].join('\n')
}
