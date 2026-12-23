// Available Tools (Step 14): the tools and machines Fitz owns, typed in the
// app, kept as one locked row of workbook_kits beside the conventions, never
// in the kit or roadmap lists. Each tool has a tick on this phone; Copy
// sends only the ticked ones to a new chat, with a note in front.

export const TOOLS_FORMAT = 'tally-tools'
export const MAX_TOOLS = 60
export const MAX_NAME = 80
export const MAX_DETAIL = 200

export const isTools = (row) => row?.content?.format === TOOLS_FORMAT

export function toolsOf(row) {
  const list = row?.content?.tools
  return Array.isArray(list) ? list.filter(t => t && typeof t.id === 'string' && typeof t.name === 'string' && t.name.trim())
    .map(t => ({ id: t.id, name: t.name, detail: typeof t.detail === 'string' ? t.detail : '' })) : []
}

// A typed tool, tidied, or { error }.
export function cleanTool(name, detail) {
  const n = String(name || '').replace(/\s+/g, ' ').trim()
  const d = String(detail || '').replace(/\s+/g, ' ').trim()
  if (!n) return { error: 'toolsNoName' }
  if (n.length > MAX_NAME || d.length > MAX_DETAIL) return { error: 'toolsTooLong' }
  return { name: n, detail: d }
}

export function toolsRow(tools, before) {
  const count = Number(before?.kit_version)
  return {
    title: 'Available Tools',
    kit_version: String(Number.isFinite(count) && count > 0 ? count + 1 : 1),
    source: 'TALLY Workbook',
    language: 'en',
    group_name: null,
    list: 'archived',
    content: {
      format: TOOLS_FORMAT,
      format_version: 1,
      kept: true, // an older app on another device shows it locked, so it can't be deleted there
      saved_at: new Date().toISOString(),
      tools: tools.map(t => ({ id: t.id, name: t.name, detail: t.detail || '' })),
    },
  }
}

export const TOOLS_NOTE = [
  'MY AVAILABLE TOOLS',
  'These are tools and machines I own that matter for this conversation. Plan the work around them where they fit. You are not limited to them.',
  'If the work needs something I don\'t have, list it separately under "To get": what it is for, roughly what it costs, and whether something I already own could do the job instead.',
].join('\n')

export function toolsText(tools) {
  return [TOOLS_NOTE, '', ...tools.map(t => `- ${t.name}${t.detail ? ': ' + t.detail : ''}`)].join('\n')
}

// The tools left unticked are kept on this phone, per account, so a newly
// added tool starts ticked.
const OFF_KEY = 'workbook-tools-off'
export function readOff(owner) {
  try {
    const v = JSON.parse(localStorage.getItem(OFF_KEY) || 'null')
    return v && v.owner === owner && Array.isArray(v.ids) ? v.ids : []
  } catch { return [] }
}
export function writeOff(owner, ids) {
  try { localStorage.setItem(OFF_KEY, JSON.stringify({ owner, ids })) } catch { /* storage full or blocked: ticks just aren't remembered */ }
}
export function clearOff() { try { localStorage.removeItem(OFF_KEY) } catch { /* blocked */ } }
