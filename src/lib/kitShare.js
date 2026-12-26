import { KIT_FORMAT, KIT_FORMAT_VERSION, MAX_KIT_CHARS } from './kitFormat'
import { APP_FIELDS } from './kitUpdate'
import { partsOf } from './kitShape'

// Share makes a kit file (brief L18, P9 ruled Bravo): the kit's
// instructions and pictures as they arrived, plus your ticks and notes, so
// the other person sees where you are. What the app adds for kit versions
// (crossed-out lines) stays behind: the file is the kit as it is now.

export function shareFileName(kit) {
  const code = typeof kit.content?.id === 'string' && kit.content.id ? kit.content.id : 'kit'
  return code.replace(/[^a-z0-9._-]+/gi, '-').slice(0, 60) + '.kit.json'
}

// noteOf(phase) gives the newest text of a big step's notes box.
// Answers { text, counts, problem }: problem is null, 'tooBig' (the other
// phone could not import it) or 'noPictures' (this phone's offline copy has
// left the pictures out, so a file now would miss them).
export function kitFile(kit, noteOf) {
  const out = { format: KIT_FORMAT, format_version: KIT_FORMAT_VERSION }
  for (const [key, value] of Object.entries(kit.content || {})) {
    if (!APP_FIELDS.includes(key) && key !== 'format' && key !== 'format_version' && key !== 'pictures_left_out' && key !== 'models_left_out' && key !== 'kept' && key !== 'last_run') out[key] = value
  }
  // A kept kit (Step 12) arrives kept; when you last ran it stays with you.
  if (kit.content?.kept === true) out.keep = true
  // Only ticks on lines the kit still has; a tick on a crossed-out line stays with you.
  const lines = new Set()
  for (const p of partsOf(kit.content?.phases)) {
    for (const s of partsOf(p.steps)) lines.add(s.key)
    if (p.checkpoint?.key) lines.add(p.checkpoint.key)
  }
  const ticks = (kit.ticks || []).filter(k => lines.has(k))
  const notes = {}
  for (const p of partsOf(kit.content?.phases)) {
    const text = noteOf(p)
    if (typeof text === 'string' && text.trim()) notes[p.key] = text
  }
  if (ticks.length || Object.keys(notes).length) out.progress = { ticks, notes }
  const text = JSON.stringify(out) // compact, so it stays as small as the kit that came in
  // The offline copy marks a kit whose drawings it left out to save room.
  const problem = kit.content?.pictures_left_out === true || kit.content?.models_left_out === true ? 'noPictures'
    : text.length > MAX_KIT_CHARS ? 'tooBig' : null
  return { text, counts: { ticks: ticks.length, notes: Object.keys(notes).length }, problem }
}

// Hands the file to the phone's share sheet. Where a phone can't share a
// file, it is saved as a download instead. Answers 'shared', 'saved',
// 'cancelled' or 'failed'.
export async function shareKitFile(name, text) {
  let file = null
  try { file = new File([text], name, { type: 'application/json' }) } catch { file = null }
  if (file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled'
      // Some phones refuse a file type: fall through to the download.
    }
  }
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
    return 'saved'
  } catch {
    return 'failed'
  }
}
