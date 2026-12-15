import { supabase } from './supabaseClient'
import { storedUserId } from './session'
import { withTimeout } from './withTimeout'
import { SAMPLE_KIT } from './sampleKit'

// Workbook's own tables only. Each row belongs to the account that made
// it; the database lets an account reach nothing but its own rows, and
// fills in the owner itself.

const DATA_TIMEOUT_MS = 8000
const CACHE_KEY = 'workbook-kits-cache'
const KIT_COLUMNS = 'id,title,kit_version,source,language,list,content,updated_at'

export const LISTS = ['active', 'pinned', 'archived']

// Every tickable line of a kit, phase by phase: its steps, then its checkpoint.
function phaseKeys(phase) {
  const keys = (phase.steps || []).map(s => s.key)
  if (phase.checkpoint) keys.push(phase.checkpoint.key)
  return keys
}

// Progress is worked out from the kit and its ticks, never stored.
export function progressOf(kit) {
  const phases = kit.content?.phases || []
  const ticked = new Set(kit.ticks || [])
  let total = 0
  let done = 0
  let current = 0 // 1-based number of the first phase with an open line
  phases.forEach((phase, i) => {
    const keys = phaseKeys(phase)
    const open = keys.filter(k => !ticked.has(k)).length
    total += keys.length
    done += keys.length - open
    if (open > 0 && current === 0) current = i + 1
  })
  return { total, done, phases: phases.length, current, started: done > 0, finished: total > 0 && done === total }
}

// The copy saved on this device carries the id of the account it belongs
// to and is only ever handed back to that account.
function saveCache(kits) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ owner: storedUserId(), kits })) } catch { /* storage full or blocked */ }
}
function readCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
    const owner = storedUserId()
    return saved && owner && saved.owner === owner && Array.isArray(saved.kits) ? saved.kits : null
  } catch { return null }
}
export function clearKitCache() {
  try { localStorage.removeItem(CACHE_KEY) } catch { /* storage blocked */ }
}
export function rememberKits(kits) {
  saveCache(kits)
}

// One database call with a deadline. The library answers with { error }
// rather than throwing; status 0 means the request never reached the
// server. A call that runs out of time is cancelled where it still can be,
// so a change already reported as failed is not left to land later.
async function run(makeQuery) {
  const stop = new AbortController()
  let answer
  try {
    answer = await withTimeout(makeQuery(stop.signal), DATA_TIMEOUT_MS)
  } catch (err) {
    stop.abort()
    throw err
  }
  const { data, error, status } = answer
  if (error) {
    const err = new Error(error.message || 'Database error')
    err.code = error.code
    err.status = status
    throw err
  }
  return data
}

// The server hands out at most 1000 rows per request, so ticks are read
// page by page; a short page is the last one.
const PAGE = 1000
async function allTicks() {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const page = await run(signal => supabase.from('workbook_ticks').select('kit_id,step_key')
      .order('kit_id').order('step_key').range(from, from + PAGE - 1).abortSignal(signal))
    rows.push(...page)
    if (page.length < PAGE) return rows
  }
}

// True when the server could not be reached at all, as opposed to the
// server answering with a refusal.
function unreachable(err) {
  return err?.name === 'TimeoutError' || err?.status === 0 || !navigator.onLine
}

/**
 * The account's kits, newest change first, each with its ticked keys.
 * Settles with { kits, saved }: saved is true when the server could not
 * be reached and the list comes from this device instead.
 * Rejects when the server refused, or when there is no saved list either.
 */
export async function loadKits() {
  if (!navigator.onLine) {
    const cached = readCache()
    if (cached) return { kits: cached, saved: true }
  }
  try {
    const [kits, ticks] = await Promise.all([
      run(signal => supabase.from('workbook_kits').select(KIT_COLUMNS).order('updated_at', { ascending: false }).abortSignal(signal)),
      allTicks(),
    ])
    const byKit = new Map()
    for (const t of ticks) {
      if (!byKit.has(t.kit_id)) byKit.set(t.kit_id, [])
      byKit.get(t.kit_id).push(t.step_key)
    }
    const full = kits.map(k => ({ ...k, ticks: byKit.get(k.id) || [] }))
    saveCache(full)
    return { kits: full, saved: false }
  } catch (err) {
    const cached = unreachable(err) ? readCache() : null
    if (cached) return { kits: cached, saved: true }
    throw err
  }
}

export async function addSampleKit() {
  const row = await run(signal => supabase.from('workbook_kits').insert(SAMPLE_KIT).select(KIT_COLUMNS).abortSignal(signal).single())
  return { ...row, ticks: [] }
}

// Moving a kit between lists is not a change to its instructions, so its
// "updated" date is left alone. Fails if the kit is no longer there.
export async function moveKit(id, list) {
  if (!LISTS.includes(list)) throw new Error('Unknown list: ' + list)
  await run(signal => supabase.from('workbook_kits').update({ list }).eq('id', id).select('id').abortSignal(signal).single())
}

// The database removes the kit's ticks and notes with it. A kit that is
// already gone counts as deleted.
export async function deleteKit(id) {
  await run(signal => supabase.from('workbook_kits').delete().eq('id', id).abortSignal(signal))
}
