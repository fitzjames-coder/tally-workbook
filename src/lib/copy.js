// Puts text on the phone's clipboard. Must be called straight from a tap:
// the browser allows it only while the tap is still going on, so nothing
// may be awaited before the copy starts. Settles with true when copied.
export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return false // the tap is over by now, so the older way would fail too
    }
  }
  return copyTheOldWay(text) // browsers without the modern way, e.g. a plain-http test address
}

function copyTheOldWay(text) {
  const before = document.activeElement
  try {
    const box = document.createElement('textarea')
    box.value = text
    box.style.position = 'fixed'
    box.style.top = '0'
    box.style.opacity = '0'
    box.style.fontSize = '16px' // smaller text makes iOS zoom the page
    document.body.appendChild(box)
    box.select()
    box.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    box.remove()
    return ok
  } catch {
    return false
  } finally {
    if (before && typeof before.focus === 'function') before.focus({ preventScroll: true })
  }
}
