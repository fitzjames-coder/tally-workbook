// 3D models (Step 15): a kit or a roadmap can carry models next to its
// pictures, and a big step, a line or a roadmap feature can show one by
// name. A model is data only: shapes, colours, names and numbers. It never
// runs code, never loads anything from the web and is never treated as
// HTML. Everything is checked here when the file is read.
//
// Shapes are packed: each part's corner points are stored as whole numbers
// from 0 to 65535 inside the part's own box, two bytes each, and its
// triangles as two-byte point numbers, both as base64. That is about a
// quarter of the size of plain numbers.

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v) => (typeof v === 'string' ? v.trim() : '')
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,11}$/
const isKey = (k) => typeof k === 'string' && KEY.test(k) && !(k in Object.prototype)
const COLOR = /^#[0-9a-f]{6}$/i
const B64 = /^[A-Za-z0-9+/]*={0,2}$/

export const MAX_MODELS = 8
export const MAX_PARTS = 64
export const MAX_POINTS_PART = 65535
export const MAX_TRIANGLES = 200000 // all parts of one model together
const MAX_TAGS = 40
const MAX_GUIDES = 40
const MAX_ACTIONS = 12
const MAX_MOVES = 8
const LABEL_MAX = 60
const BIG = 100000 // millimetres: no coordinate, distance or size beyond 100 m

const KINDS = ['slide', 'tilt', 'squeeze']
const VIEWS = ['close', 'whole', 'both']

class ModelProblem extends Error {
  constructor(why) { super(why); this.why = why }
}
const bad = (why) => { throw new ModelProblem(why) }

const num = (v, min = -BIG, max = BIG) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null)
function vec(v, what) {
  if (!Array.isArray(v) || v.length !== 3) bad(what)
  const out = v.map(x => num(x))
  if (out.some(x => x === null)) bad(what)
  return out
}
function dirVec(v, what) {
  const d = vec(v, what)
  const len = Math.hypot(d[0], d[1], d[2])
  if (!(len > 1e-6)) bad(what)
  return d.map(x => x / len)
}
const label = (v) => Array.from(text(v)).slice(0, LABEL_MAX).join('')

function bytesOf(b64) {
  if (typeof b64 !== 'string' || !b64 || b64.length % 4 !== 0 || !B64.test(b64)) return null
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return (b64.length / 4) * 3 - pad
}

function b64ToBytes(b64) {
  if (typeof atob === 'function') {
    const s = atob(b64)
    const out = new Uint8Array(s.length)
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
    return out
  }
  return new Uint8Array(Buffer.from(b64, 'base64'))
}
const u16 = (bytes) => {
  const out = new Uint16Array(bytes.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = bytes[2 * i] | (bytes[2 * i + 1] << 8)
  return out
}

function readView(v, what) {
  if (!isObject(v)) bad(what)
  const out = { target: vec(v.target, what), dist: num(v.dist, 1, BIG) ?? bad(what), front: dirVec(v.front, what) }
  out.back = v.back === undefined ? out.front.map(x => -x) : dirVec(v.back, what)
  if (v.follow !== undefined) { if (!isKey(v.follow)) bad(what); out.follow = v.follow }
  if (v.label !== undefined) out.label = label(v.label)
  return out
}

function readPart(p, i) {
  const what = 'part ' + (i + 1)
  if (!isObject(p) || !isKey(p.id)) bad(what)
  const part = { id: p.id }
  if (text(p.label)) part.label = label(p.label)
  part.color = COLOR.test(text(p.color)) ? text(p.color).toLowerCase() : bad(what + ' colour')
  if (p.edge !== undefined) part.edge = COLOR.test(text(p.edge)) ? text(p.edge).toLowerCase() : bad(what + ' edge colour')
  part.view = p.view === undefined ? 'both' : VIEWS.includes(p.view) ? p.view : bad(what + ' view')
  part.dir = p.dir === undefined ? [0, 0, 1] : dirVec(p.dir, what + ' direction')
  part.dist = p.dist === undefined ? 0 : num(p.dist, -BIG, BIG) ?? bad(what + ' distance')
  if (p.glass !== undefined) part.glass = num(p.glass, 0, 1) ?? bad(what + ' see-through')
  if (!Array.isArray(p.box) || p.box.length !== 6) bad(what + ' box')
  part.box = p.box.map(x => num(x) ?? bad(what + ' box'))
  for (let k = 0; k < 3; k++) if (part.box[k + 3] < part.box[k]) bad(what + ' box')
  const vb = bytesOf(p.v)
  const fb = bytesOf(p.f)
  if (vb === null || vb === 0 || vb % 6 !== 0) bad(what + ' points')
  if (fb === null || fb === 0 || fb % 6 !== 0) bad(what + ' triangles')
  const points = vb / 6
  if (points > MAX_POINTS_PART) bad(what + ' has too many points')
  // Every triangle must name points the part has.
  const index = u16(b64ToBytes(p.f))
  for (let k = 0; k < index.length; k++) if (index[k] >= points) bad(what + ' triangles')
  part.v = p.v
  part.f = p.f
  part.points = points
  part.triangles = fb / 6
  return part
}

function readModel(m, name) {
  if (!isObject(m)) bad('model')
  const model = { title: label(m.title) || name }
  model.up = m.up === undefined ? [0, 0, 1] : dirVec(m.up, 'up direction')
  if (!Array.isArray(m.parts) || m.parts.length === 0) bad('parts')
  if (m.parts.length > MAX_PARTS) bad('too many parts')
  const ids = new Set()
  model.parts = m.parts.map((p, i) => {
    const part = readPart(p, i)
    if (ids.has(part.id)) bad('part ' + part.id + ' twice')
    ids.add(part.id)
    return part
  })
  const tri = model.parts.reduce((n, p) => n + p.triangles, 0)
  if (tri > MAX_TRIANGLES) bad('too many triangles')
  const known = (id, what) => (ids.has(id) ? id : bad(what))
  if (!isObject(m.views)) bad('views')
  model.views = { close: readView(m.views.close, 'close view') }
  if (m.views.whole !== undefined) model.views.whole = readView(m.views.whole, 'whole view')
  for (const v of Object.values(model.views)) if (v.follow) known(v.follow, 'view follows an unknown part')
  if (isKey(text(m.still))) model.still = text(m.still)
  model.tags = (Array.isArray(m.tags) ? m.tags : []).slice(0, MAX_TAGS).map((t, i) => {
    if (!isObject(t) || !text(t.text)) bad('label ' + (i + 1))
    const tag = { text: label(t.text), part: known(t.part, 'label ' + (i + 1) + ' part'), at: vec(t.at, 'label ' + (i + 1)) }
    if (t.whole !== undefined) tag.whole = vec(t.whole, 'label ' + (i + 1))
    return tag
  })
  model.guides = (Array.isArray(m.guides) ? m.guides : []).slice(0, MAX_GUIDES).map((g, i) => {
    if (!isObject(g)) bad('guide ' + (i + 1))
    return { from: vec(g.from, 'guide ' + (i + 1)), part: known(g.part, 'guide ' + (i + 1) + ' part') }
  })
  model.actions = (Array.isArray(m.actions) ? m.actions : []).slice(0, MAX_ACTIONS).map((a, i) => {
    const what = 'button ' + (i + 1)
    if (!isObject(a) || !text(a.label) || !Array.isArray(a.moves) || !a.moves.length || a.moves.length > MAX_MOVES) bad(what)
    return {
      label: label(a.label),
      moves: a.moves.map(mv => {
        if (!isObject(mv) || !KINDS.includes(mv.kind)) bad(what)
        const move = { part: known(mv.part, what + ' part'), kind: mv.kind, axis: dirVec(mv.axis, what + ' axis') }
        move.amount = mv.kind === 'tilt' ? num(mv.amount, -180, 180) ?? bad(what)
          : mv.kind === 'squeeze' ? num(mv.amount, 0, 0.95) ?? bad(what)
            : num(mv.amount, -BIG, BIG) ?? bad(what)
        if (mv.kind !== 'slide') move.pivot = vec(mv.pivot, what + ' pivot')
        // A squeeze shrinks along x, y or z only.
        if (mv.kind === 'squeeze' && Math.max(...move.axis.map(Math.abs)) < 0.999) bad(what + ' squeeze axis')
        return move
      }),
    }
  })
  if (m.glass_label !== undefined) model.glass_label = label(m.glass_label)
  return model
}

/** Reads a kit's or roadmap's "models". Answers { models } or { error, vars }. */
export function readModels(v) {
  if (v === undefined || v === null) return { models: {} }
  if (!isObject(v)) return { error: 'errModelBad', vars: { name: '', why: 'models' } }
  const out = {}
  const names = Object.keys(v)
  if (names.length > MAX_MODELS) return { error: 'errModelTooMany', vars: { n: MAX_MODELS } }
  for (const name of names) {
    if (!isKey(name)) return { error: 'errModelBad', vars: { name: name.slice(0, 20), why: 'name' } }
    try {
      out[name] = readModel(v[name], name)
    } catch (err) {
      if (err instanceof ModelProblem) {
        const big = /too many/.test(err.why)
        return { error: big ? 'errModelTooBig' : 'errModelBad', vars: { name, why: err.why } }
      }
      throw err
    }
  }
  return { models: out }
}

export const modelOf = (content, name) => {
  const models = content?.models
  return typeof name === 'string' && isObject(models) && Object.prototype.hasOwnProperty.call(models, name) && isObject(models[name]) ? models[name] : null
}

/** The shapes of one part as plain numbers, for the viewer. */
export function decodePart(part) {
  const q = u16(b64ToBytes(part.v))
  const index = u16(b64ToBytes(part.f))
  const [x0, y0, z0, x1, y1, z1] = part.box
  const s = [(x1 - x0) / 65535, (y1 - y0) / 65535, (z1 - z0) / 65535]
  const o = [x0, y0, z0]
  const positions = new Float32Array(q.length)
  for (let i = 0; i < q.length; i++) positions[i] = o[i % 3] + q[i] * s[i % 3]
  return { positions, index }
}

/** Packs plain points [x,y,z,...] and triangles [a,b,c,...] the way a model stores them. */
export function packPart(points, triangles) {
  const n = points.length / 3
  if (!Number.isInteger(n) || n < 1 || n > MAX_POINTS_PART) throw new Error('points')
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (let i = 0; i < points.length; i++) {
    const k = i % 3
    box[k] = Math.min(box[k], points[i]); box[k + 3] = Math.max(box[k + 3], points[i])
  }
  const q = new Uint8Array(points.length * 2)
  for (let i = 0; i < points.length; i++) {
    const k = i % 3
    const span = box[k + 3] - box[k]
    const v = span > 0 ? Math.round(((points[i] - box[k]) / span) * 65535) : 0
    q[2 * i] = v & 255; q[2 * i + 1] = v >> 8
  }
  const f = new Uint8Array(triangles.length * 2)
  for (let i = 0; i < triangles.length; i++) {
    if (!(triangles[i] >= 0 && triangles[i] < n)) throw new Error('triangles')
    f[2 * i] = triangles[i] & 255; f[2 * i + 1] = triangles[i] >> 8
  }
  const b64 = (u8) => (typeof Buffer !== 'undefined' ? Buffer.from(u8).toString('base64') : btoa(String.fromCharCode(...u8)))
  return { box: box.map(x => Math.round(x * 10000) / 10000), v: b64(q), f: b64(f) }
}

/** Every model name a kit's steps, lines or a roadmap's features point to. */
export function modelNames(content) {
  const names = new Set()
  for (const p of Array.isArray(content?.phases) ? content.phases : []) {
    if (p?.model) names.add(p.model)
    for (const s of Array.isArray(p?.steps) ? p.steps : []) if (s?.model) names.add(s.model)
  }
  for (const f of Array.isArray(content?.features) ? content.features : []) if (f?.model) names.add(f.model)
  return names
}
