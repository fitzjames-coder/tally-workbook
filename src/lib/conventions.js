// Working Conventions (Step 13): Fitz's own working-conventions files,
// kept in the Workbook as one locked row of workbook_kits, so every device
// has the same, newest copy. It is never a kit or a roadmap: the lists
// leave it out. Download saves the files to this device; Copy puts their
// full text on the clipboard for a chat outside any project.

export const CONVENTIONS_FORMAT = 'tally-conventions'
export const CONVENTIONS_FORMAT_VERSION = 1
export const MAX_FILES = 4
export const MAX_FILE_CHARS = 250000
// Kept small enough that the phone's own copy (its own storage key) never
// crowds out the kits' offline copy.
export const MAX_TOTAL_CHARS = 300000

export const isConventions = (row) => row?.content?.format === CONVENTIONS_FORMAT

// The files of a stored row, as [{ name, text }]; [] when there are none.
export function conventionFiles(row) {
  const files = row?.content?.files
  return Array.isArray(files) ? files.filter(f => f && typeof f.name === 'string' && typeof f.text === 'string') : []
}

// Reads the files chosen on the phone. Answers { files } or { error }:
// only text files (.md, .markdown, .txt), not empty, within the limits.
export async function readChosenFiles(list) {
  const chosen = Array.from(list || [])
  if (!chosen.length) return { error: 'convNone' }
  if (chosen.length > MAX_FILES) return { error: 'convTooMany' }
  const files = []
  let total = 0
  for (const f of chosen) {
    if (!/\.(md|markdown|txt)$/i.test(f.name || '')) return { error: 'convNotText', name: f.name }
    let text
    try { text = await f.text() } catch { return { error: 'convUnreadable', name: f.name } }
    if (!text.trim()) return { error: 'convEmpty', name: f.name }
    if (text.length > MAX_FILE_CHARS) return { error: 'convTooBig', name: f.name }
    total += text.length
    files.push({ name: f.name, text })
  }
  if (total > MAX_TOTAL_CHARS) return { error: 'convTooBig', name: '' }
  // The main conventions file first, any annex after it.
  files.sort((a, b) => Number(/annex/i.test(a.name)) - Number(/annex/i.test(b.name)) || a.name.localeCompare(b.name))
  return { files }
}

// The row written for a new upload. kit_version counts the uploads, so an
// upload over a copy another device replaced meanwhile is refused.
export function conventionsRow(files, before) {
  const count = Number(before?.kit_version)
  return {
    title: 'Working Conventions',
    kit_version: String(Number.isFinite(count) && count > 0 ? count + 1 : 1),
    source: 'TALLY Workbook',
    language: 'en',
    group_name: null,
    list: 'archived',
    content: {
      format: CONVENTIONS_FORMAT,
      format_version: CONVENTIONS_FORMAT_VERSION,
      kept: true, // an older app on another device shows it locked, so it can't be deleted there
      uploaded_at: new Date().toISOString(),
      files: files.map(f => ({ name: f.name, text: f.text })),
    },
  }
}

// The note that goes in front of the text, so any AI knows what to skip.
export const CONVENTIONS_NOTE = [
  'MY WORKING CONVENTIONS',
  'These are my standing working conventions, in full. Some parts name Claude surfaces, ChatGPT, or projects of mine other than the one we are on. Where something does not apply to you or to this conversation, skip it without asking me about it. Follow everything else.',
  'Reply only that you have read them, then wait for my first task.',
].join('\n')

export function conventionsText(files) {
  return [CONVENTIONS_NOTE, ...files.map(f => `\n===== ${f.name} =====\n\n${f.text.trim()}`)].join('\n')
}

// Saves the files to this device: the share sheet where the phone offers
// it (Save to Files), otherwise one download per file. Answers 'shared',
// 'saved', 'cancelled' or 'failed'.
export async function saveConventionFiles(files) {
  let made = null
  try { made = files.map(f => new File([f.text], f.name, { type: 'text/markdown' })) } catch { made = null }
  if (made && typeof navigator.canShare === 'function' && navigator.canShare({ files: made })) {
    try {
      await navigator.share({ files: made })
      return 'shared'
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled'
      // Some phones refuse a file type: fall through to the download.
    }
  }
  try {
    for (const f of files) {
      const url = URL.createObjectURL(new Blob([f.text], { type: 'text/markdown' }))
      const a = document.createElement('a')
      a.href = url
      a.download = f.name
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    }
    return 'saved'
  } catch {
    return 'failed'
  }
}
