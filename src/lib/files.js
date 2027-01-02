// Files for a kit or a roadmap (Step 17): print files, laser files, PDFs.
// The app never holds the file itself. It holds a small row, with a picture
// of the part, that opens the page the file is kept on. See docs/kit-format.md.
import { DATA_IMAGE, pictureSrc } from './pictures.js'

export const FILES_MAX = 40
// A small picture of the part, as base64 text: about 60 KB of picture.
export const FILE_IMAGE_MAX = 80000
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/
const isKey = (k) => KEY.test(k) && !(k in Object.prototype)
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
const cut = (s, n) => Array.from(s).slice(0, n).join('')
const own = (o, k) => isObject(o) && Object.prototype.hasOwnProperty.call(o, k)

// An https address a browser can open: no user name or password, a real
// host name with a dot, nothing the address reader refuses.
export function isWebAddress(v) {
  if (typeof v !== 'string' || v.length > 2000 || !/^https:\/\/[^\s]+$/i.test(v)) return false
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && !u.username && !u.password && /^[a-z0-9.-]+\.[a-z0-9-]{2,}$/i.test(u.hostname)
  } catch { return false }
}

// Reads "files". Answers { files } (a list, or undefined) or { error, vars }:
// a row that can't work is named, never left out without a word.
// pictures: the kit's own, which a file may name instead of carrying one.
export function readFiles(v, pictures = null) {
  if (v === undefined || v === null) return {}
  const list = Array.isArray(v) ? v : [v]
  if (list.length > FILES_MAX) return { error: 'errFilesMany', vars: { max: FILES_MAX } }
  const seen = new Set()
  // A row without a key gets the next number no other row uses.
  const written = new Set(list.map(f => text(f?.key)).filter(Boolean))
  let next = 1
  const freeKey = () => { while (written.has(String(next))) next += 1; return String(next++) }
  const out = []
  for (const [i, f] of list.entries()) {
    const n = i + 1
    if (!isObject(f)) return { error: 'errFileBad', vars: { n } }
    const name = text(f.file)
    const title = cut(text(f.title) || name, 120)
    const url = text(f.url)
    if (!title || !isWebAddress(url)) return { error: 'errFileBad', vars: { n } }
    const key = text(f.key) || freeKey()
    if (!isKey(key) || seen.has(key)) return { error: 'errFileKey', vars: { n, key: cut(key, 40) } }
    seen.add(key)
    const row = { key, title, url }
    if (name) row.file = cut(name, 200)
    if (text(f.size)) row.size = cut(text(f.size), 20)
    if (text(f.note)) row.note = cut(text(f.note), 300)
    const image = text(f.image).replace(/\s+/g, '')
    if (image.length > FILE_IMAGE_MAX) return { error: 'errFileImage', vars: { n } }
    if (DATA_IMAGE.test(image)) row.image = image
    else if (own(pictures, text(f.picture))) row.picture = text(f.picture)
    out.push(row)
  }
  return out.length ? { files: out } : {}
}

// The files a line, a big step or a feature names: "file": "a" or a list.
// A chat may write the file's own name in place of its key; both are found.
export function readFileRefs(v) {
  const keys = (Array.isArray(v) ? v : [v]).map(text).filter(k => k && k.length <= 200)
  return keys.length ? [...new Set(keys)].slice(0, 10) : undefined
}
export function filesNamed(content, refs) {
  const list = Array.isArray(content?.files) ? content.files : []
  return (Array.isArray(refs) ? refs : []).map(k => list.find(f => f?.key === k) || list.find(f => f?.file && f.file === k)).filter((f, i, all) => f && all.indexOf(f) === i)
}

// The badge: the file's ending, and what kind of work it is for.
const PRINT = ['3MF', 'STL', 'STEP', 'STP', 'OBJ', 'GCODE']
const LASER = ['SVG', 'DXF', 'XCS', 'LBRN', 'LBRN2', 'XS']
export function fileBadge(f) {
  const end = (/\.([A-Za-z0-9]{1,6})$/.exec(f?.file || '') || [])[1]
  const ext = end ? end.toUpperCase() : ''
  return { ext, kind: PRINT.includes(ext) ? 'print' : LASER.includes(ext) ? 'laser' : 'other' }
}
export function fileImage(content, f) {
  if (typeof f?.image === 'string' && DATA_IMAGE.test(f.image)) return f.image
  return own(content?.pictures, f?.picture) ? pictureSrc(content.pictures[f.picture]) : null
}

// A newer version that names the same file but sends no picture keeps the one
// it had: a conversation is not given the pictures, they are too long. Only
// the same file counts, so no part ever shows another part's picture.
const sameFile = (a, b) => (a.file && b.file && a.file.toLowerCase() === String(b.file).toLowerCase())
  || (a.title === b.title && (a.key === b.key || a.url === b.url))
export function keepImages(files, before) {
  if (!Array.isArray(files) || !Array.isArray(before)) return files
  return files.map(f => {
    if (f.image || f.picture) return f
    const was = before.find(b => b && b.key === f.key && sameFile(f, b)) || before.find(b => b && sameFile(f, b))
    return typeof was?.image === 'string' ? { ...f, image: was.image } : f
  })
}
export const withoutImages = (files) => files.map(({ image, ...rest }) => rest) // eslint-disable-line no-unused-vars
