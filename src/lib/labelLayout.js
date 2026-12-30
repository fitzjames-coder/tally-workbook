// Where the names go in the 3D view (Step 15a). Pure arithmetic in screen
// pixels, no three.js, so it can be checked on its own.
//
// The model's outline on screen is kept as four edges: for each strip of
// columns the highest and lowest point it covers, and for each strip of rows
// the leftmost and rightmost. A name may only sit outside those edges: above
// or below the model and, where the screen is wide, left or right of it.
export const STRIP = 4
const EDGE = 5 // room to the edge of the view
const PAD = 8 // room between a name and the model
const APART = 4 // room between two names

export function emptyOutline(w, h) {
  const cols = Math.max(1, Math.ceil(w / STRIP)), rows = Math.max(1, Math.ceil(h / STRIP))
  return {
    w, h,
    top: new Float32Array(cols).fill(Infinity), bottom: new Float32Array(cols).fill(-Infinity),
    left: new Float32Array(rows).fill(Infinity), right: new Float32Array(rows).fill(-Infinity),
  }
}

// The convex outline of a set of points [[x, y], ...].
export function hull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list) => {
    const out = []
    for (const q of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop()
      out.push(q)
    }
    out.pop()
    return out
  }
  return [...half(p), ...half(p.reverse())]
}

// Adds one part's outline to the model's edges.
export function addOutline(o, ring) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length]
    sweep(o.top, o.bottom, a[0], a[1], b[0], b[1])
    sweep(o.left, o.right, a[1], a[0], b[1], b[0])
  }
}
// Along one line, the lowest and highest cross value in every strip it passes.
function sweep(low, high, u0, v0, u1, v1) {
  if (u0 > u1) { [u0, u1] = [u1, u0]; [v0, v1] = [v1, v0] }
  const n = low.length
  if (u1 < 0 || u0 > n * STRIP) return
  const from = Math.max(0, Math.floor(u0 / STRIP)), to = Math.min(n - 1, Math.floor(u1 / STRIP))
  const slope = u1 - u0 > 1e-6 ? (v1 - v0) / (u1 - u0) : null
  for (let i = from; i <= to; i++) {
    let a = v0, b = v1
    if (slope !== null) {
      a = v0 + (Math.max(u0, i * STRIP) - u0) * slope
      b = v0 + (Math.min(u1, (i + 1) * STRIP) - u0) * slope
    }
    low[i] = Math.min(low[i], a, b); high[i] = Math.max(high[i], a, b)
  }
}

const least = (list, from, to) => { let m = Infinity; for (let i = from; i <= to; i++) if (list[i] < m) m = list[i]; return m }
const most = (list, from, to) => { let m = -Infinity; for (let i = from; i <= to; i++) if (list[i] > m) m = list[i]; return m }
const strips = (list, a, b) => [Math.max(0, Math.floor(a / STRIP)), Math.min(list.length - 1, Math.floor(b / STRIP))]

// Is this box clear of the model, by at least "pad"?
export function clearOfModel(o, x, y, w, h, pad = PAD) {
  const [c0, c1] = strips(o.top, x - pad, x + w + pad)
  if (y + h + pad <= least(o.top, c0, c1) || y - pad >= most(o.bottom, c0, c1)) return true
  const [r0, r1] = strips(o.left, y - pad, y + h + pad)
  return x + w + pad <= least(o.left, r0, r1) || x - pad >= most(o.right, r0, r1)
}

// The line from a name to its part leaves from the name's nearest edge.
export function lineFrom(b, a) {
  const inX = Math.min(8, b.w / 2), inY = Math.min(6, b.h / 2)
  if (a.x >= b.x && a.x <= b.x + b.w || a.y < b.y - 14 || a.y > b.y + b.h + 14) {
    return { x: Math.max(b.x + inX, Math.min(b.x + b.w - inX, a.x)), y: a.y < b.y + b.h / 2 ? b.y : b.y + b.h }
  }
  return { x: a.x < b.x ? b.x : b.x + b.w, y: Math.max(b.y + inY, Math.min(b.y + b.h - inY, a.y)) }
}

function lineHitsBox(p, q, b, pad) {
  let t0 = 0, t1 = 1
  const dx = q.x - p.x, dy = q.y - p.y
  for (const [d, lo, hi] of [[dx, b.x - pad - p.x, b.x + b.w + pad - p.x], [dy, b.y - pad - p.y, b.y + b.h + pad - p.y]]) {
    if (Math.abs(d) < 1e-9) { if (lo > 0 || hi < 0) return false; continue }
    let a = lo / d, c = hi / d
    if (a > c) [a, c] = [c, a]
    t0 = Math.max(t0, a); t1 = Math.min(t1, c)
    if (t0 > t1) return false
  }
  return true
}
function linesCross(a, b, c, d) {
  const s = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  return s(a, b, c) * s(a, b, d) < 0 && s(c, d, a) * s(c, d, b) < 0
}
const boxesTouch = (a, b) => a.x < b.x + b.w + APART && b.x < a.x + a.w + APART && a.y < b.y + b.h + APART && b.y < a.y + a.h + APART
const fits = (one, other) => !boxesTouch(one, other)
  && !lineHitsBox(one.from, one.a, other, 2) && !lineHitsBox(other.from, other.a, one, 2)
// Two lines may cross when there is no better way; it only costs.
const CROSS = 110
const MOST_CROSSINGS = 2
const tangles = (all) => all.reduce((s, a, i) => s + all.slice(0, i).filter(b => crossing(a, b)).length, 0)
// So does a line running over another name's point: it would look like its own.
const point = (a) => ({ x: a.x - 1, y: a.y - 1, w: 2, h: 2 })
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 14
const overPoint = (one, other) => !near(one.a, other.a) && (lineHitsBox(one.from, one.a, point(other.a), 6) || lineHitsBox(other.from, other.a, point(one.a), 6))
const crossing = (one, other) => (linesCross(one.from, one.a, other.from, other.a) || overPoint(one, other) ? CROSS : 0)

// Do these names, where they are now, still keep every rule?
export function stillGood(o, boxes) {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]
    if (!clearOfModel(o, b.x, b.y, b.w, b.h, 5)) return false
    for (let j = 0; j < i; j++) if (!fits(b, boxes[j])) return false
  }
  return true
}

// Every spot for one name, nearest to its part first.
function spots(o, it, sides) {
  const STEP = Math.max(8, Math.sqrt(o.w * o.h) / 60)
  const out = []
  const add = (x, y) => {
    if (y < EDGE || y + it.h > o.h - EDGE || x < EDGE || x + it.w > o.w - EDGE) return
    const b = { x, y, w: it.w, h: it.h, a: it.a }
    b.from = lineFrom(b, it.a)
    b.cost = Math.hypot(b.from.x - it.a.x, b.from.y - it.a.y)
    out.push(b)
  }
  const last = o.w - EDGE - it.w
  for (let x = EDGE; x <= last + STEP - 1; x += STEP) {
    const at = Math.min(x, last)
    const [c0, c1] = strips(o.top, at - PAD, at + it.w + PAD)
    const roof = Math.min(least(o.top, c0, c1) - PAD, o.h - EDGE) - it.h
    const floor = Math.max(most(o.bottom, c0, c1) + PAD, EDGE)
    for (let y = roof; y >= EDGE; y -= STEP) add(at, y)
    for (let y = floor; y <= o.h - EDGE - it.h; y += STEP) add(at, y)
  }
  if (sides) {
    for (let y = EDGE; y <= o.h - EDGE - it.h; y += STEP) {
      const [r0, r1] = strips(o.left, y - PAD, y + it.h + PAD)
      for (let x = Math.min(least(o.left, r0, r1) - PAD, o.w - EDGE) - it.w; x >= EDGE; x -= STEP * 2) add(x, y)
      for (let x = Math.max(most(o.right, r0, r1) + PAD, EDGE); x <= o.w - EDGE - it.w; x += STEP * 2) add(x, y)
    }
  }
  return out.sort((a, b) => a.cost - b.cost)
}

// Places all names, or returns null when they don't all fit.
// items: [{ w, h, a: { x, y } }], a being the point on the part.
//
// Each name takes the nearest free spot. A name with none left takes the spot
// with the fewest names in its way, and those have to find another.
const MOST_SPOTS = 420
export function layoutNames(o, items, budget = 120) {
  const until = performance.now() + budget // ms: better numbers at once than names after a wait
  const n = items.length
  if (!n) return []
  const area = items.reduce((s, it) => s + (it.w + APART) * (it.h + APART), 0)
  if (area > o.w * o.h * 0.6) return null
  const choices = items.map(it => {
    const all = spots(o, it, o.w > o.h * 1.15)
    if (all.length <= MOST_SPOTS) return all
    // The nearest ones, and an even pick of the rest.
    const near = MOST_SPOTS / 2, step = (all.length - near) / near
    return [...all.slice(0, near), ...Array.from({ length: near }, (_, i) => all[Math.floor(near + i * step)])]
  })
  if (choices.some(c => !c.length)) return null
  // A fixed shuffle, so the same view always gives the same answer.
  let seed = 7
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const index = items.map((_, i) => i)
  let best = null, bestCost = Infinity
  for (let round = 0; round < 6; round++) {
    if (performance.now() > until || (round > 2 && !best)) break
    const queue = round === 0 ? index.slice().sort((p, q) => choices[p].length - choices[q].length)
      : round === 1 ? index.slice().sort((p, q) => items[p].a.y - items[q].a.y)
      : index.map(i => [next(), i]).sort((a, b) => a[0] - b[0]).map(e => e[1])
    const res = new Array(n).fill(null)
    const moved = new Array(n).fill(0)
    let turns = n * 8
    while (queue.length && turns-- > 0 && performance.now() < until) {
      const i = queue.shift()
      let pick = null, pickCost = Infinity, pickOut = []
      for (const c of choices[i]) {
        if (c.cost >= pickCost) break // sorted by cost, so nothing later is better
        const out = []
        let cost = c.cost
        for (let k = 0; k < n && cost < pickCost; k++) if (res[k]) {
          if (fits(c, res[k])) cost += crossing(c, res[k])
          else { out.push(k); cost += 320 + moved[k] * 180 }
        }
        if (cost < pickCost) { pick = c; pickCost = cost; pickOut = out }
      }
      if (!pick) break
      for (const k of pickOut) { res[k] = null; moved[k]++; queue.push(k) }
      res[i] = pick
    }
    if (res.some(r => !r)) continue
    // Tidy: let each name move closer now that all have a place.
    const total = (c, i) => c.cost + res.reduce((s, r, k) => s + (k === i ? 0 : crossing(c, r)), 0)
    for (let pass = 0; pass < 2; pass++) for (const i of index) {
      let low = total(res[i], i) - 1
      for (const c of choices[i]) {
        if (c.cost >= low) break
        if (!res.every((r, k) => k === i || fits(c, r))) continue
        const all = total(c, i)
        if (all < low) { res[i] = c; low = all }
      }
    }
    let cost = 0
    res.forEach((r, i) => { cost += r.cost; for (let k = 0; k < i; k++) cost += crossing(r, res[k]) })
    if (cost < bestCost) { best = res; bestCost = cost }
  }
  // A tangle of lines tells you less than numbers do.
  return best && tangles(best) <= MOST_CROSSINGS ? best : null
}

// Numbered dots: moved apart just enough that no two sit on each other.
export function spreadDots(dots, size, w, h) {
  const need = size + 2
  const out = dots.map(d => ({ ...d, ax: d.x, ay: d.y }))
  for (let round = 0; round < 40; round++) {
    let moved = false
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j]
      let dx = b.x - a.x, dy = b.y - a.y
      let d = Math.hypot(dx, dy)
      if (d >= need) continue
      if (d < 0.01) { dx = Math.cos(i + j); dy = Math.sin(i + j); d = 1; }
      const push = (need - Math.min(d, Math.hypot(b.x - a.x, b.y - a.y))) / 2 + 0.1
      a.x -= (dx / d) * push; a.y -= (dy / d) * push; b.x += (dx / d) * push; b.y += (dy / d) * push
      moved = true
    }
    for (const p of out) { p.x = Math.max(size / 2, Math.min(w - size / 2, p.x)); p.y = Math.max(size / 2, Math.min(h - size / 2, p.y)) }
    if (!moved) break
  }
  return out
}
