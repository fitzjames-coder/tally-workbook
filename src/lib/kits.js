import { supabase } from './supabaseClient'
import { storedUserId } from './session'
import { forgetAllGroups } from './groupMemory'
import { withTimeout } from './withTimeout'
import { heardFromServer, wakeConnection, wakeIfQuiet } from './connection'

// Workbook's own tables only. Each row belongs to the account that made
// it; the database lets an account reach nothing but its own rows, and
// fills in the owner itself.

const DATA_TIMEOUT_MS = 8000
const CACHE_KEY = 'workbook-kits-cache'
const DRAFTS_KEY = 'workbook-note-drafts'
const KIT_COLUMNS = 'id,title,kit_version,source,language,list,group_name,content,updated_at'

export const LISTS = ['active', 'pinned', 'archived']

// What counts in a kit lives in kitShape.js; handed on here for the screens.
export { phaseKeys, countedKeys, progressOf, listOf, partsOf, groupName, sameGroupAs } from './kitShape'

// The copy saved on this device carries the id of the account it belongs
// to and is only ever handed back to that account. It holds the kits with
// their ticks and notes.
// Pictures make kits large, and the phone keeps only about 5 MB for the
// app. Past CACHE_MAX the copy leaves the pictures out: offline, the kit
// still reads, its pictures show again once there is a connection.
const CACHE_MAX = 1500000
// Web photos are only an address, so they stay; drawings and embedded images go.
const withoutPictures = (kits) => kits.map(k => {
  const pics = k.content && typeof k.content === 'object' ? k.content.pictures : null
  if (!pics || typeof pics !== 'object') return k
  const kept = Object.fromEntries(Object.entries(pics).filter(([, p]) => p && typeof p.url === 'string' && !p.svg && !p.data))
  if (Object.keys(kept).length === Object.keys(pics).length) return k
  // The mark tells Share that this copy is missing pictures; it never leaves the phone.
  return { ...k, content: { ...k.content, pictures: Object.keys(kept).length ? kept : undefined, pictures_left_out: true } }
})
function saveCache(kits) {
  const owner = storedUserId()
  if (!owner) return // locked meanwhile: keep nothing
  try {
    let text = JSON.stringify({ owner, kits })
    if (text.length > CACHE_MAX) text = JSON.stringify({ owner, kits: withoutPictures(kits) })
    localStorage.setItem(CACHE_KEY, text)
  } catch {
    // Storage full or blocked: better no saved copy than an out-of-date one.
    try { localStorage.removeItem(CACHE_KEY) } catch { /* storage blocked */ }
  }
}
function readCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
    const owner = storedUserId()
    return saved && owner && saved.owner === owner && Array.isArray(saved.kits) ? saved.kits : null
  } catch { return null }
}
export function clearKitCache() {
  try {
    localStorage.removeItem(CACHE_KEY)
    localStorage.removeItem(DRAFTS_KEY)
  } catch { /* storage blocked */ }
  forgetAllGroups()
}
export function rememberKits(kits) {
  saveCache(kits)
}

// One try at a database call, with a deadline. The library answers with
// { error } rather than throwing; status 0 means no answer came back from
// the server. A try that runs out of time is cancelled where it still can be.
async function once(makeQuery) {
  const stop = new AbortController()
  let answer
  try {
    answer = await withTimeout(makeQuery(stop.signal), DATA_TIMEOUT_MS)
  } catch (err) {
    stop.abort()
    throw err
  }
  const { data, error, status } = answer
  if (status !== 0) heardFromServer() // any answer, even a refusal, shows the connection works
  if (error) {
    const err = new Error(error.message || 'Database error')
    err.code = error.code
    err.status = status
    throw err
  }
  return data
}

// Reads: the library itself sends a read again when no answer comes back.
const read = once

// Writes: the library never sends a write twice, so it is done here.
// Seen on a real phone: a write reaches the server while its answer gets
// lost on the way back (see connection.js). Every write below names its
// row, so sending it a second time changes nothing. A write therefore
// (1) waits for a harmless read to come back first when the connection has
// been quiet, and (2) is sent again, after another such read, when no
// answer came back, before anything is reported as failed.
const WRITE_AGAIN_AFTER_MS = [600, 1500]
async function write(makeQuery) {
  await wakeIfQuiet()
  for (let tries = 0; ; tries++) {
    try {
      return await once(makeQuery)
    } catch (err) {
      const noAnswer = err?.name === 'TimeoutError' || err?.status === 0
      if (!noAnswer || !navigator.onLine || tries >= WRITE_AGAIN_AFTER_MS.length) throw err
      await new Promise(resolve => setTimeout(resolve, WRITE_AGAIN_AFTER_MS[tries]))
      if (!(await wakeConnection())) throw err // the server cannot be reached at all
    }
  }
}

// The server hands out at most 1000 rows per request, so ticks and notes
// are read page by page; a short page is the last one.
const PAGE = 1000
async function allRows(table, columns, order) {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const page = await read(signal => {
      let query = supabase.from(table).select(columns)
      for (const column of order) query = query.order(column)
      return query.range(from, from + PAGE - 1).abortSignal(signal)
    })
    rows.push(...page)
    if (page.length < PAGE) return rows
  }
}

// True when the server could not be reached at all, as opposed to the
// server answering with a refusal.
export function isUnreachable(err) {
  return err?.name === 'TimeoutError' || err?.status === 0 || !navigator.onLine
}

/**
 * The account's kits, newest change first, each with its ticked keys and
 * its notes ({ bigStepKey: text }).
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
    const [kits, ticks, notes] = await Promise.all([
      read(signal => supabase.from('workbook_kits').select(KIT_COLUMNS).order('updated_at', { ascending: false }).abortSignal(signal)),
      allRows('workbook_ticks', 'kit_id,step_key', ['kit_id', 'step_key']),
      allRows('workbook_notes', 'kit_id,phase_key,body', ['kit_id', 'phase_key']),
    ])
    const ticksOf = new Map()
    for (const t of ticks) {
      if (!ticksOf.has(t.kit_id)) ticksOf.set(t.kit_id, [])
      ticksOf.get(t.kit_id).push(t.step_key)
    }
    const notesOf = new Map()
    for (const n of notes) {
      if (!notesOf.has(n.kit_id)) notesOf.set(n.kit_id, Object.create(null)) // no built-in names in the way while it is filled
      notesOf.get(n.kit_id)[n.phase_key] = n.body
    }
    const full = kits.map(k => ({ ...k, ticks: ticksOf.get(k.id) || [], notes: notesOf.get(k.id) || {} }))
    saveCache(full)
    pruneNoteDrafts(full)
    return { kits: full, saved: false }
  } catch (err) {
    const cached = isUnreachable(err) ? readCache() : null
    if (cached) return { kits: cached, saved: true }
    throw err
  }
}

// Adds one kit: the sample, or an imported one. `row` holds title,
// kit_version, source, language and content (see rowFromKit).
// The kit's id is made by the app, not by the database, so that sending
// the same request twice can never make two kits. A screen that may ask
// twice for the same kit (after an answer was lost) hands in the id itself.
export async function insertKit(row, id = crypto.randomUUID()) {
  await write(signal => supabase.from('workbook_kits')
    .upsert({ id, ...row }, { onConflict: 'id', ignoreDuplicates: true })
    .abortSignal(signal))
  let saved
  try {
    saved = await read(signal => supabase.from('workbook_kits').select(KIT_COLUMNS).eq('id', id).abortSignal(signal).single())
  } catch {
    // It is saved; only the read-back failed. Show it as sent.
    saved = { id, ...row, list: 'active', updated_at: new Date().toISOString() }
  }
  return { ...saved, ticks: [], notes: {} }
}

// A newer version of a kit you have replaces its instructions (4e). Its
// list, group, ticks and notes stay; its "updated" date moves, because its
// instructions changed. Sending it twice is harmless: the same text again.
// fromVersion: the version this phone saw. The server changes the kit only
// if it still holds that version, so an older file can never overwrite a
// newer kit updated on another phone. When nothing changed, the kit is read
// again: holding the new version means an earlier try got through (its
// answer was lost); anything else is said plainly.
export async function replaceKit(id, row, fromVersion) {
  const fields = { title: row.title, kit_version: row.kit_version, source: row.source, language: row.language, content: row.content, updated_at: new Date().toISOString() }
  try {
    return await write(signal => supabase.from('workbook_kits').update(fields).eq('id', id).eq('kit_version', fromVersion)
      .select(KIT_COLUMNS).abortSignal(signal).single())
  } catch (err) {
    if (err?.code !== 'PGRST116') throw err
    const now = await read(signal => supabase.from('workbook_kits').select(KIT_COLUMNS).eq('id', id).abortSignal(signal).maybeSingle())
    if (now && now.kit_version === row.kit_version) return now
    const why = new Error(now ? 'Kit changed meanwhile' : 'Kit is gone')
    why.notice = now ? 'errKitStale' : 'errKitGone'
    throw why
  }
}

// Moving a kit between lists is not a change to its instructions, so its
// "updated" date is left alone. Fails if the kit is no longer there.
export async function moveKit(id, list) {
  if (!LISTS.includes(list)) throw new Error('Unknown list: ' + list)
  await write(signal => supabase.from('workbook_kits').update({ list }).eq('id', id).select('id').abortSignal(signal).single())
}

// Puts a kit into a group, into another group, or (null) into none. Like
// a move between lists, this leaves the "updated" date alone.
export async function setKitGroup(id, group) {
  await write(signal => supabase.from('workbook_kits').update({ group_name: group }).eq('id', id).select('id').abortSignal(signal).single())
}

// Renames a group on every kit that carries it, or (to = null) takes all
// its kits out of it. One request; the lock limits it to your own kits.
// from: every spelling of the name the kits carry (capitals don't count).
// Answers how many kits changed.
export async function renameGroupOnKits(from, to) {
  const rows = await write(signal => supabase.from('workbook_kits').update({ group_name: to }).in('group_name', from).select('id').abortSignal(signal))
  return Array.isArray(rows) ? rows.length : 0
}

// The database removes the kit's ticks and notes with it. A kit that is
// already gone counts as deleted.
// Everything goes for good: the row with its pictures (they live inside it,
// P5), its ticks and notes (the database removes those with it), and on
// this phone any unsent note text for it (the saved list is rewritten
// without it straight after).
export async function deleteKit(id) {
  await write(signal => supabase.from('workbook_kits').delete().eq('id', id).abortSignal(signal))
  const texts = readDrafts()
  const mine = Object.keys(texts).filter(key => key.split('|')[0] === id)
  if (mine.length) { for (const key of mine) delete texts[key]; writeDrafts(texts) }
}

// A tick is one row; removing the tick removes the row. Ticking a line
// that is already ticked (from another device) is not an error. Neither
// touches the kit's "updated" date: that belongs to its instructions.
export async function setTick(kitId, stepKey, on) {
  if (on) {
    await write(signal => supabase.from('workbook_ticks')
      .upsert({ kit_id: kitId, step_key: stepKey }, { onConflict: 'kit_id,step_key', ignoreDuplicates: true })
      .abortSignal(signal))
  } else {
    await write(signal => supabase.from('workbook_ticks').delete().eq('kit_id', kitId).eq('step_key', stepKey).abortSignal(signal))
  }
}

// A shared kit's ticks and notes, written once the kit is in (P9, Bravo).
// Sending it twice is harmless: ticks already there stay, notes are the same text.
export async function addProgress(kitId, ticks, notes) {
  const rows = ticks.map(stepKey => ({ kit_id: kitId, step_key: stepKey }))
  if (rows.length) {
    await write(signal => supabase.from('workbook_ticks').upsert(rows, { onConflict: 'kit_id,step_key', ignoreDuplicates: true }).abortSignal(signal))
  }
  const at = new Date().toISOString()
  const noteRows = Object.entries(notes).map(([phaseKey, body]) => ({ kit_id: kitId, phase_key: phaseKey, body, updated_at: at }))
  if (noteRows.length) {
    await write(signal => supabase.from('workbook_notes').upsert(noteRows, { onConflict: 'kit_id,phase_key' }).abortSignal(signal))
  }
}

// One notes box per big step. The last save wins.
export async function saveNote(kitId, phaseKey, body) {
  await write(signal => supabase.from('workbook_notes')
    .upsert({ kit_id: kitId, phase_key: phaseKey, body, updated_at: new Date().toISOString() }, { onConflict: 'kit_id,phase_key' })
    .abortSignal(signal))
}


// Note text that has been typed but has not reached the server yet is
// kept on this device, so closing the kit or the app before it is saved
// does not lose it. Like the saved copy, it belongs to one account.
function readDrafts() {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFTS_KEY) || 'null')
    const owner = storedUserId()
    return saved && owner && saved.owner === owner && saved.texts ? saved.texts : {}
  } catch { return {} }
}
function writeDrafts(texts) {
  try {
    if (Object.keys(texts).length === 0) localStorage.removeItem(DRAFTS_KEY)
    else {
      const text = JSON.stringify({ owner: storedUserId(), texts })
      // Unsent note text matters more than the saved list: if the phone is
      // full, the saved list makes room (it is written again on the next load).
      try { localStorage.setItem(DRAFTS_KEY, text) } catch { localStorage.removeItem(CACHE_KEY); localStorage.setItem(DRAFTS_KEY, text) }
    }
  } catch { /* storage full or blocked */ }
}
// The unsent text for one notes box, or null when there is none.
export function noteDraft(kitId, phaseKey) {
  const text = readDrafts()[kitId + '|' + phaseKey]
  return typeof text === 'string' ? text : null
}
export function keepNoteDraft(kitId, phaseKey, text) {
  const texts = readDrafts()
  texts[kitId + '|' + phaseKey] = text
  writeDrafts(texts)
}
// Forgets the draft once exactly this text has been saved; newer typing stays.
export function dropNoteDraft(kitId, phaseKey, text) {
  const texts = readDrafts()
  if (texts[kitId + '|' + phaseKey] !== text) return
  delete texts[kitId + '|' + phaseKey]
  writeDrafts(texts)
}
// Unsent text for kits that no longer exist is thrown away.
function pruneNoteDrafts(kits) {
  const texts = readDrafts()
  const ids = new Set(kits.map(k => k.id))
  const stale = Object.keys(texts).filter(key => !ids.has(key.split('|')[0]))
  if (stale.length === 0) return
  for (const key of stale) delete texts[key]
  writeDrafts(texts)
}
