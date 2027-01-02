import { keepImages } from './files'
import { partsOf, listOf } from './kitShape'

// A newer version of a kit you already have (brief L7, Step 4e). The new
// file replaces the instructions. Your ticks and notes stay, because they
// are stored by line key and big-step key. What the new version no longer
// has stays in place, crossed out; what is new or changed is tagged.
//
// What the app adds to the stored kit, beside the kit's own fields:
//   update:  { from, to, at, added, changed, back } the latest update only (lists of line keys)
//   removed: [{ key, kind, text, phase, phase_title, after, version }]  lines, kept across updates
//   removed_phases: [{ key, title, after, version }]                  whole big steps
// "after" is the key of what stood before it and is still shown, crossed
// out or not (null: at the top). None of it is part of a kit file: readKit
// drops it, and Share must leave it out (APP_FIELDS).
export const APP_FIELDS = ['update', 'removed', 'removed_phases']

const isStr = (v) => typeof v === 'string' && v !== ''

// Version numbers are compared number by number, so 1.10 is newer than
// 1.9, and 1.0, 1.0.0 and 1.00 are the same. With the same numbers, a
// version with words after them ("1.0-beta") is older than the plain one.
// Plain comparisons only, so every phone answers the same.
// Answers below 0 when a is older than b, 0 when the same, above 0 when newer.
export function compareVersions(a, b) {
  const parts = (v) => (String(v ?? '').match(/\d+/g) || []).map(Number)
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0)
    if (d !== 0) return d
  }
  const words = (v) => String(v ?? '').toLowerCase().replace(/[\d.\s]+/g, '')
  const wa = words(a)
  const wb = words(b)
  if (wa === wb) return 0
  if (wa === '') return 1
  if (wb === '') return -1
  return wa < wb ? -1 : 1
}

// The tickable lines of a big step, in order. `sig` is everything a line
// says, so a changed command box or "only if" counts as a change too.
// The database keeps a box's fields in its own order, so a box is compared
// by its label and text, never by the order they were stored in (Step 12a).
function boxSig(b) {
  return b && typeof b === 'object' && !Array.isArray(b) ? [b.label ?? '', b.text ?? ''] : ['', String(b ?? '')]
}

function linesOf(phase) {
  const lines = partsOf(phase.steps).filter(s => isStr(s.key)).map(s => ({
    key: s.key, kind: 'step', text: String(s.text ?? ''),
    sig: JSON.stringify([s.text ?? '', s.only_if ?? '', [].concat(s.boxes ?? s.cmd ?? []).map(boxSig)]),
  }))
  const c = phase.checkpoint
  if (c && isStr(c.key)) lines.push({ key: c.key, kind: 'checkpoint', text: String(c.text ?? ''), sig: JSON.stringify([c.text ?? '', c.items ?? []]) })
  return lines
}

// Stored entries are checked before use: anything without a proper key is left out.
const goodLine = (r) => r && isStr(r.key) && isStr(r.phase)
const goodPhase = (r) => r && isStr(r.key)

// Follows "after" back through entries that are no longer shown until it
// reaches one that is, or the top.
function resolveAfter(after, shown, afterOf) {
  const seen = new Set()
  let at = after
  while (isStr(at) && !shown.has(at) && !seen.has(at)) {
    seen.add(at)
    at = afterOf.has(at) ? afterOf.get(at) : null
  }
  return isStr(at) && shown.has(at) ? at : null
}

// oldContent: the kit as stored now. kit: the new version, as readKit gave it.
// Answers the content to store, and the counts shown before you update.
export function updateKit(oldContent, kit, at = new Date().toISOString()) {
  const oldPhases = partsOf(oldContent?.phases).filter(p => isStr(p.key))
  const newPhases = partsOf(kit.phases)
  const newPhaseKeys = new Set(newPhases.map(p => p.key))
  const newLines = new Map()
  for (const p of newPhases) for (const l of linesOf(p)) newLines.set(l.key, l)
  const oldLines = new Map()
  for (const p of oldPhases) for (const l of linesOf(p)) oldLines.set(l.key, l)
  const oldRemoved = partsOf(oldContent?.removed).filter(goodLine)
  const oldRemovedPhases = partsOf(oldContent?.removed_phases).filter(goodPhase)
  const wasRemoved = new Set(oldRemoved.map(r => r.key))

  // A key that an earlier version took out and this one brings back keeps
  // its old tick, so it is tagged "back", not "new".
  const back = [...newLines.keys()].filter(k => !oldLines.has(k) && wasRemoved.has(k))
  const added = [...newLines.keys()].filter(k => !oldLines.has(k) && !wasRemoved.has(k))
  const changed = [...newLines.keys()].filter(k => oldLines.has(k) && oldLines.get(k).sig !== newLines.get(k).sig)

  // Lines and big steps this version takes out, each placed after what
  // stood before it on the old screen, crossed-out ones included (sorted
  // out below), so several updates keep the old order.
  const removed = []
  const removedPhases = []
  const keyOf = (item) => (item.live ?? item.gone.key)
  const oldPhaseOrder = phasesInOrder(oldContent, oldPhases).map(keyOf)
  for (const p of oldPhases) {
    if (!newPhaseKeys.has(p.key)) {
      const i = oldPhaseOrder.indexOf(p.key)
      removedPhases.push({ key: p.key, title: String(p.title || p.key), after: i > 0 ? oldPhaseOrder[i - 1] : null, version: kit.version })
    }
    const shown = linesInOrder(oldContent, p).map(keyOf)
    for (const l of linesOf(p)) {
      if (newLines.has(l.key)) continue
      // A checkpoint stands after every line of its big step.
      const i = l.kind === 'checkpoint' ? shown.length : shown.indexOf(l.key)
      removed.push({ key: l.key, kind: l.kind, text: l.text, phase: p.key, phase_title: String(p.title || p.key), after: i > 0 ? shown[i - 1] : null, version: kit.version })
    }
  }

  // What earlier updates crossed out stays crossed out, unless this version brings it back.
  const known = new Set(removed.map(r => r.key))
  for (const r of oldRemoved) {
    if (newLines.has(r.key) || known.has(r.key)) continue
    known.add(r.key)
    removed.push({ ...r })
  }
  const knownPhases = new Set(removedPhases.map(r => r.key))
  for (const r of oldRemovedPhases) {
    if (newPhaseKeys.has(r.key) || knownPhases.has(r.key)) continue
    knownPhases.add(r.key)
    removedPhases.push({ ...r })
  }
  // A crossed-out line whose big step is gone too shows under that big step, crossed out.
  for (const r of removed) {
    if (!newPhaseKeys.has(r.phase) && !knownPhases.has(r.phase)) {
      knownPhases.add(r.phase)
      removedPhases.push({ key: r.phase, title: String(r.phase_title || r.phase), after: null, version: r.version })
    }
  }

  // Every "after" now points at something that is shown: a live line or
  // big step, or one crossed out before it. Old places stay where they were.
  const shownLines = new Set([...newLines.keys(), ...removed.map(r => r.key)])
  const lineAfter = new Map([...oldRemoved.map(r => [r.key, r.after ?? null]), ...removed.map(r => [r.key, r.after ?? null])])
  for (const r of removed) {
    const others = new Set([...shownLines].filter(k => k !== r.key))
    r.after = resolveAfter(r.after === r.key ? null : r.after, others, lineAfter)
  }
  const shownPhases = new Set([...newPhaseKeys, ...removedPhases.map(r => r.key)])
  const phaseAfter = new Map([...oldRemovedPhases.map(r => [r.key, r.after ?? null]), ...removedPhases.map(r => [r.key, r.after ?? null])])
  for (const r of removedPhases) {
    const others = new Set([...shownPhases].filter(k => k !== r.key))
    r.after = resolveAfter(r.after === r.key ? null : r.after, others, phaseAfter)
  }

  const newlyRemoved = removed.filter(r => !wasRemoved.has(r.key)).length
  const content = { ...kit }
  for (const f of APP_FIELDS) delete content[f]
  content.update = { from: String(oldContent?.version ?? ''), to: kit.version, at, added, changed, back }
  // Step 12: a kept kit stays kept, and its last Start over is remembered.
  if (oldContent?.kept === true) content.kept = true
  if (typeof oldContent?.last_run === 'string') content.last_run = oldContent.last_run
  // Step 15: models are large and never go to a conversation, so a newer
  // version without models keeps the kit's own.
  // A newer version that sends only changed models keeps the others by name.
  if (oldContent?.models && typeof oldContent.models === 'object') content.models = { ...oldContent.models, ...(content.models || {}) }
  // Step 17: a file keeps its picture when the newer version sends none.
  if (content.files) content.files = keepImages(content.files, oldContent?.files)
  if (removed.length) content.removed = removed
  if (removedPhases.length) content.removed_phases = removedPhases
  return { content, counts: { removed: newlyRemoved, added: added.length, changed: changed.length + back.length } }
}

// Puts crossed-out entries in their places among the live ones. `live` is
// the keys in order; each entry goes after the key it names, a crossed-out
// one included, so a chain of them keeps its old order. Anything whose
// place isn't here goes at the top, where its big step starts.
function placeAmong(live, entries) {
  const out = []
  const waiting = new Map() // key -> entries placed after it
  const placed = new Set()
  const all = new Set([...live, ...entries.map(e => e.key)])
  for (const e of entries) {
    const after = isStr(e.after) && all.has(e.after) && e.after !== e.key ? e.after : null
    if (!waiting.has(after)) waiting.set(after, [])
    waiting.get(after).push(e)
  }
  const drop = (key) => {
    for (const e of waiting.get(key) || []) {
      if (placed.has(e.key)) continue
      placed.add(e.key)
      out.push({ gone: e })
      drop(e.key)
    }
  }
  drop(null)
  for (const k of live) { out.push({ live: k }); drop(k) }
  for (const e of entries) if (!placed.has(e.key)) { placed.add(e.key); out.push({ gone: e }) } // a loop in stored data
  return out
}

// For the open kit: the order of one big step's lines, live and crossed out.
export function linesInOrder(content, phase) {
  const live = partsOf(phase.steps).map(s => s.key).filter(isStr)
  const gone = partsOf(content?.removed).filter(goodLine).filter(r => r.phase === phase.key)
  return placeAmong(live, gone)
}

// The crossed-out lines of a whole crossed-out big step, in their old order.
export function linesOfGonePhase(content, key) {
  const gone = partsOf(content?.removed).filter(goodLine).filter(r => r.phase === key)
  return placeAmong([], gone).map(x => x.gone)
}

// The order of the big steps, live and crossed out.
export function phasesInOrder(content, phases) {
  return placeAmong(phases.map(p => p.key).filter(isStr), partsOf(content?.removed_phases).filter(goodPhase))
}

// The tag for a line of the latest update: 'added', 'changed', 'back' or null.
export function lineTag(content, key) {
  const u = content?.update
  if (!u || typeof u !== 'object' || !isStr(u.to)) return null
  if (listOf(u.added).includes(key)) return 'added'
  if (listOf(u.back).includes(key)) return 'back'
  if (listOf(u.changed).includes(key)) return 'changed'
  return null
}
