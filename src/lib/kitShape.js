// What counts in a kit, worked out from the kit itself. No database here.

// A saved kit is laid out by code that must not fall over if a list is
// missing or is not a list.
export const listOf = (v) => (Array.isArray(v) ? v : [])
// The same for a list of big steps or of lines: anything in it that is not one is left out.
export const partsOf = (v) => listOf(v).filter(x => x !== null && typeof x === 'object')

// A group is only a name (brief L24). Spaces at the ends and doubled
// spaces inside are dropped, and it is cut to 60 characters, which the
// database also holds to. An empty name means no group.
export const GROUP_MAX = 60
export function groupName(v) {
  if (typeof v !== 'string') return null
  const clean = v.normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, '') // invisible and control characters
    .replace(/\s+/g, ' ')
    .trim()
  // Cut by whole characters, as the database counts them, so an emoji is
  // never split in half.
  const name = Array.from(clean).slice(0, GROUP_MAX).join('').trim()
  return name === '' ? null : name
}
// The spelling already in use for a name, whatever its capitals, so
// "tally deck" joins "TALLY DECK" rather than making a second group.
export function sameGroupAs(name, names) {
  if (!name) return null
  // Plain lower case, not the phone's own rules, so it works the same on every phone.
  const low = name.toLowerCase()
  return names.find(n => n.toLowerCase() === low) || name
}

// Every tickable line of a big step: its lettered steps, then its checkpoint.
export function phaseKeys(phase) {
  const keys = partsOf(phase.steps).map(s => s.key)
  if (phase.checkpoint) keys.push(phase.checkpoint.key)
  return keys
}

// The lines that count toward progress. An "only if" big step counts
// nothing, and an "only if" line inside a big step does not count either:
// both can be ticked, but a kit is done without them.
export function countedKeys(phase) {
  if (phase.only_if) return []
  const keys = partsOf(phase.steps).filter(s => !s.only_if).map(s => s.key)
  if (phase.checkpoint) keys.push(phase.checkpoint.key)
  return keys
}

// Progress is worked out from the kit and its ticks, never stored.
// phases:  how many big steps count (the "only if" ones are left out)
// current: which of those, counted from 1, is the first with an open line
export function progressOf(kit) {
  const ticked = new Set(kit.ticks || [])
  let total = 0
  let done = 0
  let main = 0
  let current = 0
  for (const phase of partsOf(kit.content?.phases)) {
    if (phase.only_if) continue
    main += 1
    const keys = countedKeys(phase)
    const open = keys.filter(k => !ticked.has(k)).length
    total += keys.length
    done += keys.length - open
    if (open > 0 && current === 0) current = main
  }
  return { total, done, phases: main, current, started: done > 0, finished: total > 0 && done === total }
}
