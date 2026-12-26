// Keeps Tab inside the open view.
export function trapTab(e, box) {
  if (e.key !== 'Tab' || !box) return
  const all = [...box.querySelectorAll('button, input, [tabindex="0"]')].filter(el => !el.disabled && el.offsetParent !== null)
  if (!all.length) return
  const first = all[0], last = all[all.length - 1]
  if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus() }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
}
