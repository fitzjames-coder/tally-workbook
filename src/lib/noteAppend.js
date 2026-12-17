// Adds text to the end of a big step's notes box (Step 7, P17 Alpha: a bot
// answer you keep becomes part of your notes there). The open notes box
// does the adding and saving itself, so typed text is never overwritten.

const boxes = new Map() // "kitId|phaseKey" -> add(text)

export function listenForAppend(kitId, phaseKey, add) {
  const key = kitId + '|' + phaseKey
  boxes.set(key, add)
  return () => { if (boxes.get(key) === add) boxes.delete(key) }
}

// true when that big step's notes box is open on screen right now.
export function isOpenBox(kitId, phaseKey) {
  return boxes.has(kitId + '|' + phaseKey)
}

// true when an open notes box took the text.
export function appendToNote(kitId, phaseKey, text) {
  const add = boxes.get(kitId + '|' + phaseKey)
  if (!add) return false
  add(text)
  return true
}
