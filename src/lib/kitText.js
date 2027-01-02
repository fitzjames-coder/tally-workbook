import { filesNamed } from './files'
import { countedKeys, listOf, partsOf, progressOf } from './kitShape'

// A kit as plain text, for pasting into a conversation: Export (every tick
// and note) and Ask Claude (one big step in full, and a question).
// No database here. Labels come from the app's own words, so the text
// follows the app's language; the kit's own text stays as it arrived.

const mark = (on) => (on ? '[x]' : '[ ]')
const indent = (text, pad) => String(text).split('\n').join('\n' + pad)

// "Step 2 of 6 · Fusion · Model the two panels · 2/6"
export function phaseHead(phase, number, count, t, ticked) {
  const optional = number === null
  const parts = [optional ? t('onlyIf', { what: phase.only_if }) : t('stepOf', { n: number, m: count })]
  if (phase.tool) parts.push(phase.tool)
  parts.push(phase.title)
  if (optional) parts.push(t('notCounted'))
  else {
    const keys = countedKeys(phase)
    if (keys.length) parts.push(keys.filter(k => ticked.has(k)).length + '/' + keys.length)
  }
  return parts.join(' · ')
}

// full: everything the big step says (Ask Claude); otherwise only the
// tickable lines and the notes (Export).
function phaseBody(phase, number, t, ticked, note, full, content = null) {
  const lines = []
  const fileLines = (refs, pad) => { for (const f of filesNamed(content, refs)) lines.push(pad + t('fileWord') + ': ' + f.title + (f.file && f.file !== f.title ? ' (' + f.file + ')' : '') + ' ' + f.url) }
  if (full) {
    if (phase.input) lines.push(t('input') + ': ' + phase.input)
    if (phase.output) lines.push(t('output') + ': ' + phase.output)
    if (phase.intro) lines.push(indent(phase.intro, ''))
    fileLines(phase.files, '')
  }
  for (const step of partsOf(phase.steps)) {
    const cond = step.only_if ? '(' + t('onlyIf', { what: step.only_if }) + ') ' : ''
    lines.push(mark(ticked.has(step.key)) + ' ' + step.key + ' ' + cond + indent(step.text, '    '))
    if (!full) continue
    const boxes = Array.isArray(step.boxes) ? step.boxes : step.cmd ? [step.cmd] : []
    for (const box of boxes) {
      if (box && box.text) lines.push('    ' + (box.label ? box.label + ': ' : '') + indent(box.text, '      '))
    }
    fileLines(step.files, '    ')
  }
  if (full && phase.table) {
    const head = listOf(phase.table.head)
    for (const row of listOf(phase.table.rows)) {
      const cells = listOf(row)
      lines.push('    ' + (cells[0] ?? '') + cells.slice(1).map((c, i) => (c ? ' | ' + (head[i + 1] ?? '') + ': ' + c : '')).join(''))
    }
  }
  if (phase.checkpoint) {
    const name = number === null ? phase.key : number
    lines.push(mark(ticked.has(phase.checkpoint.key)) + ' ' + t('checkpoint', { n: name }) + ': ' + indent(phase.checkpoint.text, '    '))
    for (const item of listOf(phase.checkpoint.items)) lines.push('    - ' + indent(item, '      ')) // part of the checkpoint, so Export carries them too
  }
  if (full) {
    if (phase.watch) lines.push(t('watchOut') + ': ' + phase.watch)
    if (phase.stop) lines.push(t('stop') + ': ' + phase.stop)
    if (phase.note) lines.push(t('note') + ': ' + phase.note)
  }
  if (typeof note === 'string' && note.trim()) lines.push(t('myNotes') + ': ' + indent(note.trim(), '    '))
  return lines
}

function headLines(kit, t, withOrigin) {
  const c = kit.content || {}
  const p = progressOf(kit)
  const out = [t('txtKit') + ': ' + kit.title + ' (v' + kit.kit_version + ')']
  if (c.id) out.push(t('txtCode') + ': ' + c.id)
  if (withOrigin && c.origin) out.push(t('txtWritten') + ': ' + c.origin)
  out.push(t('txtProgress') + ': ' + t('checksDone', { n: p.done, m: p.total }))
  return out
}

// numbers: each big step's number among those that count, or null for an
// "only if" big step. noteOf(phase): the newest text of its notes box.
export function exportText(kit, numbers, count, t, noteOf) {
  const ticked = new Set(kit.ticks || [])
  const out = headLines(kit, t, false)
  partsOf(kit.content?.phases).forEach((phase, i) => {
    out.push('', phaseHead(phase, numbers[i], count, t, ticked))
    out.push(...phaseBody(phase, numbers[i], t, ticked, noteOf(phase), false))
  })
  // Notes written on a big step that a newer version took out still go along.
  for (const gone of partsOf(kit.content?.removed_phases)) {
    if (typeof gone.key !== 'string') continue
    const note = noteOf({ key: gone.key })
    if (typeof note !== 'string' || !note.trim()) continue
    out.push('', t('removedPhase') + ' · ' + String(gone.title ?? gone.key), t('myNotes') + ': ' + indent(note.trim(), '    '))
  }
  return out.join('\n') + '\n'
}

// What the bot is given with a question about one big step (Step 7, P17
// Alpha): the kit's name and purpose, then that big step in full with your
// ticks and notes. The question itself is sent apart from it.
export function botContext(kit, slot, numbers, count, t, noteOf) {
  const c = kit.content || {}
  const ticked = new Set(kit.ticks || [])
  const phase = partsOf(c.phases)[slot]
  const out = [t('txtKit') + ': ' + kit.title + ' (v' + kit.kit_version + ')']
  if (c.summary) out.push(c.summary)
  const needs = listOf(c.needs)
  if (needs.length) out.push(t('youNeed') + ': ' + needs.join(', '))
  if (phase) {
    out.push('', phaseHead(phase, numbers[slot], count, t, ticked))
    out.push(...phaseBody(phase, numbers[slot], t, ticked, noteOf(phase), true, kit.content))
  }
  return out.join('\n')
}

// Ends with the "My question:" line; the question itself is added after it.
export function askText(kit, slot, numbers, count, t, noteOf) {
  const ticked = new Set(kit.ticks || [])
  const phase = partsOf(kit.content?.phases)[slot]
  const out = [t('askHead'), ...headLines(kit, t, true), '', t('askRule'), '']
  if (phase) {
    out.push(phaseHead(phase, numbers[slot], count, t, ticked))
    out.push(...phaseBody(phase, numbers[slot], t, ticked, noteOf(phase), true, kit.content))
  }
  out.push('', t('askQuestion') + ':', '')
  return out.join('\n')
}
