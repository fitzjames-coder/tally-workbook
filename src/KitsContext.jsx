import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { isIdea } from './lib/ideaFormat'
import { forgetGroup, rememberGroups, renameRememberedGroup } from './lib/groupMemory'
import { addProgress as sendProgress, clearTicks, deleteKit, insertKit, loadKits, moveKit, queueTick, rememberKits, renameGroupOnKits, replaceKit, deleteIdea, setIdeaContent, setKitContent, setKitGroup, syncWaiting, waitingCount } from './lib/kits'
import { storedUserId } from './lib/session'
import { conventionsRow, isConventions } from './lib/conventions'
import { isTools, toolsRow } from './lib/tools'

// Side rows (Steps 13 and 14): kept in workbook_kits, never kits or roadmaps.
const SIDES = {
  conventions: { is: isConventions, makeRow: conventionsRow, stamp: 'uploaded_at', prefix: 'conv' },
  tools: { is: isTools, makeRow: toolsRow, stamp: 'saved_at', prefix: 'tools' },
}
const isSide = (k) => isConventions(k) || isTools(k)

// The account's kits, held once for the whole app: the list shows them and
// an open kit ticks and notes on the same copy, so both always agree.

const KitsContext = createContext(null)
export function useKits() {
  return useContext(KitsContext)
}

export function KitsProvider({ children }) {
  const [kits, setKits] = useState([])
  const [state, setState] = useState('loading') // loading | ready | error
  const [saved, setSaved] = useState(false)     // true: no connection, showing this device's copy (ticks and notes wait on the phone)
  const [waiting, setWaiting] = useState(() => waitingCount()) // ticks and notes on this phone not sent yet
  const [busyId, setBusyId] = useState(null)    // a list action is being saved
  const [notice, setNotice] = useState(null)    // a key of the strings table
  const latest = useRef([])        // the kits as they stand now, for work that finishes later
  const loadNo = useRef(0)         // only the newest load may fill the list
  const offline = useRef(false)    // mirrors `saved` for callbacks
  const [syncNo, setSyncNo] = useState(0) // counts finished sends of waiting ticks and notes; open notes boxes look again
  const loadRef = useRef(null)    // load, for the sender's own re-read

  const [groupsNo, setGroupsNo] = useState(0) // counts changes to the group names kept on the phone
  // Every group the kits carry is kept on the phone too, so it stays on
  // offer after its last kit leaves it (4g).
  // Working Conventions (Step 13) ride in the same table as one row, but
  // never in the kit or roadmap lists: they are held apart here. Only a
  // load from the server or the phone's copy says what they are.
  const [sides, setSides] = useState({ conventions: null, tools: null })
  const sideRef = useRef({ conventions: null, tools: null })
  const convNo = useRef(0) // counts side-row saves on this phone: a load that began before one never brings back the old copy
  const setSide = useCallback((kind, row) => { sideRef.current = { ...sideRef.current, [kind]: row }; setSides(sideRef.current) }, [])
  const sideRows = () => Object.values(sideRef.current).filter(Boolean)
  const show = useCallback((next, fromLoad = false) => {
    if (fromLoad) { // newest first, so the newest copy
      sideRef.current = { conventions: next.find(isConventions) || null, tools: next.find(isTools) || null }
      setSides(sideRef.current)
    }
    const list = next.filter(k => !isSide(k))
    latest.current = list; rememberGroups(list.map(k => k.group_name)); setKits(list)
  }, [])
  const keep = useCallback((next) => { show(next); rememberKits([...latest.current, ...sideRows()]) }, [show])
  const setOffline = useCallback((value) => { offline.current = value; setSaved(value) }, [])

  // quiet: re-read without swapping the screen for "Loading…", and keep
  // what is on screen if the re-read fails. Never rejects.
  const load = useCallback(async (quiet = false) => {
    const mine = ++loadNo.current
    const convAt = convNo.current
    if (!quiet) { setState('loading'); setNotice(null) }
    try {
      const { kits: list, saved: fromDevice } = await loadKits()
      if (loadNo.current !== mine) return
      show(list, convNo.current === convAt)
      // Back online with nothing waiting: the band goes. With something
      // waiting it stays until the sender has got it all through, so a
      // connection whose writes still fail doesn't flicker on and off.
      if (fromDevice || waitingCount() === 0) {
        if (offline.current && !fromDevice) setNotice(null) // an old "not saved" no longer applies
        setOffline(fromDevice)
      }
      setState('ready')
      // Back online: what was ticked and written without a connection goes now (P14).
      if (!fromDevice) sync()
    } catch {
      if (loadNo.current === mine && !quiet) setState('error')
    }
  }, [show, setOffline]) // sync is a function declaration below, read when the load finishes
  loadRef.current = load

  // Sends everything waiting on this phone: one sender at a time, for the
  // account that started it only. Lost answers put the app back to "no
  // connection", whose re-check loop tries again.
  async function sync() {
    const owner = storedUserId()
    let refused = false
    const result = await syncWaiting(owner, {
      note: (kitId, phaseKey, body) => {
        if (storedUserId() !== owner) return
        keep(latest.current.map(k => (k.id !== kitId ? k : { ...k, notes: { ...k.notes, [phaseKey]: body } })))
      },
      refused: () => { refused = true },
    })
    if (storedUserId() !== owner) return
    setWaiting(waitingCount())
    setSyncNo(n => n + 1)
    if (result === 'ok' && offline.current) { setNotice(null); setOffline(false) }
    if (result === 'offline') setOffline(true)
    // The server answered but couldn't take it: it stays waiting and goes on the next try.
    if (result === 'error') setNotice('errSaveLater')
    if (refused) { setNotice('errSave'); loadRef.current?.(true) } // show what the server really holds
  }
  const syncRef = useRef(sync)
  syncRef.current = sync

  useEffect(() => {
    load()
    return () => { loadNo.current += 1 } // a load still on its way is dropped
  }, [load])

  // Back in the front with a connection: read the list again, quietly, so a
  // kit that Claude put in directly (Claude Direct Deposit, P3) shows up
  // without closing the app. At most once every 10 seconds.
  const lastLook = useRef(0)
  useEffect(() => {
    if (saved) return undefined
    const look = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastLook.current < 10000) return
      lastLook.current = Date.now()
      load(true)
    }
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [saved, load])

  // While the saved copy is on screen, look again by itself: as soon as the
  // connection is back or the app returns to the front, and every few
  // seconds besides, because a phone does not always say when it is back.
  useEffect(() => {
    if (!saved) return undefined
    const again = () => { if (document.visibilityState === 'visible') load(true) }
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
    const soon = setTimeout(again, 3000)
    const every = setInterval(again, 15000)
    return () => {
      window.removeEventListener('online', again)
      document.removeEventListener('visibilitychange', again)
      clearTimeout(soon)
      clearInterval(every)
    }
  }, [saved, load])

  // List actions go one at a time: everything is switched off until this settles.
  const act = useCallback(async (id, work, change) => {
    setNotice(null)
    setBusyId(id)
    try {
      const result = await work()
      keep(change(latest.current, result))
      return true
    } catch (err) {
      setNotice(typeof err?.notice === 'string' ? err.notice : 'errSave')
      await load(true) // show what the server really holds
      return false
    } finally {
      setBusyId(null)
    }
  }, [keep, load])

  const move = useCallback((kit, list) =>
    act(kit.id, () => moveKit(kit.id, list), (all) => all.map(k => (k.id === kit.id ? { ...k, list } : k))), [act])

  // group: a cleaned name, or null for no group.
  const regroup = useCallback((kit, group) =>
    act(kit.id, () => setKitGroup(kit.id, group), (all) => all.map(k => (k.id === kit.id ? { ...k, group_name: group } : k))), [act])

  // Renames a group on all its kits, or (to = null) deletes it and its kits
  // go to no group. Every spelling of the name counts (capitals don't). The
  // name kept on the phone changes only once the server has the kits.
  // Answers true when it worked.
  const renameGroup = useCallback(async (from, to) => {
    const same = (n) => !!n && n.toLowerCase() === from.toLowerCase()
    const forget = () => { if (to) renameRememberedGroup(from, to); else forgetGroup(from); setGroupsNo(n => n + 1) }
    const spellings = [...new Set(latest.current.map(k => k.group_name).filter(same))]
    if (!spellings.length) { forget(); return true } // only on the phone: nothing to send
    const expected = latest.current.filter(k => same(k.group_name)).length
    let changed = 0
    const ok = await act('groups', async () => { changed = await renameGroupOnKits(spellings, to); forget() },
      (all) => all.map(k => (same(k.group_name) ? { ...k, group_name: to } : k)))
    if (ok && changed !== expected) load(true) // another phone changed them meanwhile: show what the server holds
    return ok
  }, [act, load])

  // Keep (Step 12): a kept kit can't be deleted until Keep is switched off.
  const setKept = useCallback((kit, on) => {
    const content = { ...kit.content }
    if (on) content.kept = true; else delete content.kept
    return act(kit.id, () => setKitContent(kit.id, content, kit.kit_version, kit.content), (all) => all.map(k => (k.id === kit.id ? { ...k, content } : k)))
  }, [act])

  // An idea's state (Step 16): banked, chewing, promoted or rejected.
  const setIdeaState = useCallback((idea, status) => {
    const content = { ...idea.content, status }
    return act(idea.id, () => setIdeaContent(idea.id, content, idea.kit_version, idea.content.status), (all) => all.map(k => (k.id === idea.id ? { ...k, content } : k)))
  }, [act])

  // Start over (Step 12): the ticks go, the notes stay, and the kit
  // remembers when this run started.
  const startOver = useCallback(async (kit) => {
    const content = { ...kit.content, last_run: new Date().toISOString() }
    // The version-guarded write goes first, so a kit changed elsewhere keeps its ticks.
    const ok = await act(kit.id, async () => { await setKitContent(kit.id, content, kit.kit_version, kit.content); await clearTicks(kit.id) },
      (all) => all.map(k => (k.id === kit.id ? { ...k, ticks: [], content } : k)))
    setWaiting(waitingCount())
    return ok
  }, [act])

  const remove = useCallback(async (kit) => {
    if (kit?.content?.kept) { setNotice('errKept'); return false }
    const ok = await act(kit.id, () => (isIdea(kit) ? deleteIdea(kit.id, kit.kit_version) : deleteKit(kit.id)), (all) => all.filter(k => k.id !== kit.id))
    setWaiting(waitingCount()) // its waiting ticks and notes went with it
    return ok
  }, [act])

  // row, id: what insertKit takes. Used for the sample kit and for Import.
  // Asking again with the same id never shows or stores the kit twice.
  const addKit = useCallback((row, id) =>
    act('new', () => insertKit(row, id), (all, saved) => [saved, ...all.filter(k => k.id !== saved.id)]), [act])

  // The ticks and notes a shared kit carried. Answers true when it worked.
  const addProgress = useCallback((kitId, progress) =>
    act(kitId, () => sendProgress(kitId, progress.ticks, progress.notes), (all) => all.map(k => (k.id === kitId
      ? { ...k, ticks: [...new Set([...(k.ticks || []), ...progress.ticks])], notes: { ...(k.notes || {}), ...progress.notes } }
      : k))), [act])

  // A newer version of a kit: the instructions change, ticks and notes stay.
  // Answers true when it worked.
  const updateKit = useCallback((kit, row) =>
    act(kit.id, () => replaceKit(kit.id, row, kit.kit_version), (all, saved) => {
      const next = all.map(k => (k.id === kit.id ? { ...k, ...saved, ticks: k.ticks, notes: k.notes } : k))
      // Newest change first, as the list arrives from the server.
      const mine = next.find(k => k.id === kit.id)
      return mine ? [mine, ...next.filter(k => k.id !== kit.id)] : next
    }), [act])

  // A tick shows at once and is sent behind it by the one sender, so a
  // quick tick and untick always end on the newest. Without a connection
  // it waits on the phone and goes once the connection is back (P14, Alpha).
  // If the server refuses it for good, the screen shows what the server holds.
  const toggleTick = useCallback((kitId, stepKey) => {
    const kit = latest.current.find(k => k.id === kitId)
    if (!kit) return
    const on = !kit.ticks.includes(stepKey)
    keep(latest.current.map(k => (k.id !== kitId ? k : {
      ...k,
      ticks: on ? [...k.ticks.filter(x => x !== stepKey), stepKey] : k.ticks.filter(x => x !== stepKey),
    })))
    setNotice(null)
    queueTick(kitId, stepKey, on)
    setWaiting(waitingCount())
    if (!offline.current) syncRef.current()
  }, [keep])

  // Called by an open kit once a note has reached the server.
  const noteSaved = useCallback((kitId, phaseKey, body) => {
    keep(latest.current.map(k => (k.id !== kitId ? k : { ...k, notes: { ...k.notes, [phaseKey]: body } })))
  }, [keep])

  // A change to a side row (the conventions files, the tools list) writes
  // the whole row again. Its id is made once, so a first save sent twice
  // after a lost answer is still one row. fromVersion: the version the card
  // showed when the change began; if it changed elsewhere since, nothing is
  // written. Answers null when it worked, or the key of what went wrong,
  // which the card shows itself.
  const sideId = useRef({})
  const saveSide = useCallback(async (kind, payload, fromVersion = null) => {
    const side = SIDES[kind]
    const before = sideRef.current[kind]
    if ((before?.kit_version ?? null) !== fromVersion) { await load(true); return side.prefix + 'Stale' }
    const row = side.makeRow(payload, before)
    setNotice(null)
    setBusyId(kind)
    try {
      let saved
      if (before) {
        saved = await replaceKit(before.id, row, before.kit_version)
        // Another device saved the same next version meanwhile: its content
        // came back, not ours, so ours was not stored.
        if (saved?.content?.[side.stamp] !== row.content[side.stamp]) { const e = new Error('Changed elsewhere'); e.notice = 'errKitStale'; throw e }
      } else {
        if (!sideId.current[kind]) sideId.current[kind] = crypto.randomUUID()
        saved = await insertKit(row, sideId.current[kind])
        // A retry after a lost answer: the row is there, but maybe with the
        // content of the earlier try. Then this content goes over it.
        if (saved?.content?.[side.stamp] !== row.content[side.stamp]) saved = await replaceKit(saved.id, side.makeRow(payload, saved), saved.kit_version)
        sideId.current[kind] = null
      }
      convNo.current += 1
      setSide(kind, saved)
      rememberKits([...latest.current, ...sideRows()])
      return null
    } catch (err) {
      await load(true) // show what the server really holds
      return err?.notice === 'errKitStale' ? side.prefix + 'Stale' : err?.notice === 'errKitGone' ? side.prefix + 'Gone' : 'errSave'
    } finally {
      setBusyId(null)
    }
  }, [load, setSide])
  const saveConventions = useCallback((files, fromVersion) => saveSide('conventions', files, fromVersion), [saveSide])
  const saveTools = useCallback((tools, fromVersion) => saveSide('tools', tools, fromVersion), [saveSide])
  const conventions = sides.conventions
  const toolsRowNow = sides.tools

  const lostConnection = useCallback(() => setOffline(true), [setOffline])
  const recount = useCallback(() => setWaiting(waitingCount()), [])
  const clearNotice = useCallback(() => setNotice(null), [])
  const flag = useCallback((key) => setNotice(key), [])
  const hasKit = useCallback((id) => latest.current.some(k => k.id === id), [])

  const value = useMemo(() => ({
    kits, state, saved, busyId, notice, waiting, recount, syncNo, conventions, saveConventions, toolsRow: toolsRowNow, saveTools,
    groupsNo, load, move, regroup, renameGroup, remove, setKept, setIdeaState, startOver, addKit, addProgress, updateKit, toggleTick, noteSaved, lostConnection, clearNotice, flag, hasKit,
  }), [kits, state, saved, busyId, notice, waiting, recount, syncNo, conventions, saveConventions, toolsRowNow, saveTools, groupsNo, load, move, regroup, renameGroup, remove, setKept, setIdeaState, startOver, addKit, addProgress, updateKit, toggleTick, noteSaved, lostConnection, clearNotice, flag, hasKit])

  return <KitsContext.Provider value={value}>{children}</KitsContext.Provider>
}
