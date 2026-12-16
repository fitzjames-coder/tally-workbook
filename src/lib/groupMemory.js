import { storedUserId } from './session'
import { groupName } from './kitShape'

// Group names kept on this phone (brief 4g), so a group you made stays in
// the "Move to a group" box even while no kit is in it. Kept per account,
// at most 50 names, and removed on lock. A group that kits carry is known
// from the kits themselves and is added here whenever the kits are shown,
// so it stays on offer after its last kit leaves it.
const KEY = 'workbook-group-names'
const MAX = 50
const same = (a, b) => a.toLowerCase() === b.toLowerCase()

export function rememberedGroups() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || 'null')
    const owner = storedUserId()
    if (data && owner && data.owner === owner && Array.isArray(data.names)) {
      return data.names.filter(n => typeof n === 'string' && groupName(n) === n).slice(-MAX)
    }
  } catch { /* nothing kept, or storage blocked */ }
  return []
}

// Nothing is written once the phone is locked: an answer that comes back
// after the lock must not leave a name behind.
function keep(names) {
  const owner = storedUserId()
  if (!owner) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ owner, names: names.slice(-MAX) }))
  } catch { /* storage blocked: the names last until the app closes */ }
}

export function rememberGroup(name) {
  if (!name) return
  keep([...rememberedGroups().filter(n => !same(n, name)), name])
}

// Adds the names the kits carry that the list does not hold yet.
export function rememberGroups(names) {
  const kept = rememberedGroups()
  const add = []
  for (const n of names) {
    if (n && ![...kept, ...add].some(x => same(x, n))) add.push(n)
  }
  if (add.length) keep([...kept, ...add])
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
