import { storedUserId } from './session'
import { groupName } from './kitShape'

// Group names kept on this phone (brief 4g), so a group you made stays in
// the "Move to a group" box even while no kit is in it. Kept per account,
// at most 50 names, and removed on lock. A group that kits carry is known
// from the kits themselves; this list only adds the empty ones.
const KEY = 'workbook-group-names'
const MAX = 50
const same = (a, b) => a.toLowerCase() === b.toLowerCase()

export function rememberedGroups() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (data && data.owner === storedUserId() && Array.isArray(data.names)) {
      return data.names.filter(n => typeof n === 'string' && groupName(n) === n)
    }
  } catch { /* nothing kept, or storage blocked */ }
  return []
}

function keep(names) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ owner: storedUserId(), names: names.slice(-MAX) }))
  } catch { /* storage blocked: the names last until the app closes */ }
}

export function rememberGroup(name) {
  if (!name) return
  keep([...rememberedGroups().filter(n => !same(n, name)), name])
}

export function forgetGroup(name) {
  keep(rememberedGroups().filter(n => !same(n, name)))
}

export function renameRememberedGroup(from, to) {
  keep([...rememberedGroups().filter(n => !same(n, from) && !same(n, to)), to])
}

export function forgetAllGroups() {
  try { localStorage.removeItem(KEY) } catch { /* storage blocked */ }
}
