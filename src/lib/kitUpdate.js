import { partsOf, listOf } from './kitShape'

// A newer version of a kit you already have (brief L7, Step 4e). The new
// file replaces the instructions. Your ticks and notes stay, because they
// are stored by line key and big-step key. What the new version no longer
// has stays in place, crossed out; what is new or changed is tagged.
//
// What the app adds to the stored kit, beside the kit's own fields:
//   update:  { from, to, at, added: [keys], changed: [keys] } the latest update only
//   removed: [{ key, kind, text, phase, phase_title, after, version }]  lines, kept across updates
//   removed_phases: [{ key, title, after, version }]                  whole big steps
// "after" is the key of what stood before it and is still there (null: at the top).
// None of it is part of a kit file: Share leaves it out.
export const APP_FIELDS = ['update', 'removed', 'removed_phases']

// Version numbers are compared part by part: 1.10 is newer than 1.9.
// Answers below 0 when a is older than b, 0 when equal, above 0 when newer.
export function compareVersions(a, b) {
  const parts = (v) => String(v || '').split(/[^0-9]+/).filter(Boolean).map(Number)
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0)
    if (d !== 0) return d
  }
  // Same numbers: fall back to the text, so "1.0" and "1.0b" are not the same.
  return String(a || '').localeCompare(String(b || ''))
}

// The tickable lines of a big step, in order, with what they say.
function linesOf(phase) {
  const lines = partsOf(phase.steps).map(s => ({ key: s.key, kind: 'step', text: String(s.text || '') }))
  if (phase.checkpoint) lines.push({ key: phase.checkpoint.key, kind: 'checkpoint', text: String(phase.checkpoint.text || '') })
  return lines
}

// oldContent: the kit as stored now. kit: the new version, as readKit gave it.
// Answers the content to store, and the counts shown before you update.
export function updateKit(oldContent, kit, at = new Date().toISOString()) {
  const oldPhases = partsOf(oldContent?.phases)
  const newPhases = partsOf(kit.phases)
  const newPhaseKeys = new Set(newPhases.map(p => p.key))
  const newLines = new Map()
  for (const p of newPhases) for (const l of linesOf(p)) newLines.set(l.key, l)
  const oldLines = new Map()
  for (const p of oldPhases) for (const l of linesOf(p)) oldLines.set(l.key, l)

  const added = [...newLines.keys()].filter(k => !oldLines.has(k))
  const changed = [...newLines.keys()].filter(k => oldLines.has(k) && oldLines.get(k).text !== newLines.get(k).text)

  // Big steps the new version no longer has. Their place is the nearest
  // big step before them that is still there.
  const removedPhases = []
  const keptPhaseBefore = (i) => {
    for (let j = i - 1; j >= 0; j--) if (newPhaseKeys.has(oldPhases[j].key)) return oldPhases[j].key
    return null
  }
  oldPhases.forEach((p, i) => {
    if (!newPhaseKeys.has(p.key)) removedPhases.push({ key: p.key, title: String(p.title || p.key), after: keptPhaseBefore(i), version: kit.version })
  })

  // Lines the new version no longer has. Their place is the nearest line
  // before them, in the same big step, that is still there.
  const removed = []
  for (const p of oldPhases) {
    const lines = linesOf(p)
    lines.forEach((l, i) => {
      if (newLines.has(l.key)) return
      let after = null
      for (let j = i - 1; j >= 0; j--) if (newLines.has(lines[j].key)) { after = lines[j].key; break }
      removed.push({ key: l.key, kind: l.kind, text: l.text, phase: p.key, phase_title: String(p.title || p.key), after, version: kit.version })
    })
  }

  // What earlier updates crossed out stays crossed out, unless the new
  // version brings it back.
  const known = new Set(removed.map(r => r.key))
  for (const r of partsOf(oldContent?.removed)) {
    if (typeof r.key !== 'string' || newLines.has(r.key) || known.has(r.key)) continue
    known.add(r.key)
    removed.push(r)
  }
  const knownPhases = new Set(removedPhases.map(r => r.key))
  for (const r of partsOf(oldContent?.removed_phases)) {
    if (typeof r.key !== 'string' || newPhaseKeys.has(r.key) || knownPhases.has(r.key)) continue
    knownPhases.add(r.key)
    removedPhases.push(r)
  }
  // A crossed-out line whose big step is gone too shows under that big step, crossed out.
  for (const r of removed) {
    if (!newPhaseKeys.has(r.phase) && !knownPhases.has(r.phase)) {
      knownPhases.add(r.phase)
      removedPhases.push({ key: r.phase, title: r.phase_title || r.phase, after: null, version: r.version })
    }
  }

  const newlyRemoved = removed.filter(r => r.version === kit.version && !partsOf(oldContent?.removed).some(o => o.key === r.key)).length
  const content = { ...kit }
  for (const f of APP_FIELDS) delete content[f]
  content.update = { from: String(oldContent?.version ?? ''), to: kit.version, at, added, changed }
  if (removed.length) content.removed = removed
  if (removedPhases.length) content.removed_phases = removedPhases
  return { content, counts: { removed: newlyRemoved, added: added.length, changed: changed.length } }
}

// For the open kit: the crossed-out lines of one big step, each placed
// after the line it followed, and the crossed-out big steps placed after
// the big step they followed. Anything whose place is gone goes last.
export function removedIn(content, phase) {
  const keys = new Set(listOf(phase.steps).map(s => s?.key))
  return partsOf(content?.removed).filter(r => r.phase === phase.key).map(r => ({ ...r, after: keys.has(r.after) ? r.after : (r.after === null ? null : '*end') }))
}

export function removedPhasesAfter(content, phases, key) {
  const present = new Set(phases.map(p => p.key))
  return partsOf(content?.removed_phases).filter(r => {
    const after = present.has(r.after) ? r.after : (r.after === null ? null : '*end')
    return after === key
  })
}

// The tag for a line of the latest update: 'added', 'changed' or null.
export function lineTag(content, key) {
  const u = content?.update
  if (!u || typeof u !== 'object') return null
  if (listOf(u.added).includes(key)) return 'added'
  if (listOf(u.changed).includes(key)) return 'changed'
  return null
}

