import { useEffect, useRef, useState } from 'react'
import {
  BufferGeometry, Color, DirectionalLight, EdgesGeometry, Float32BufferAttribute, Group, HemisphereLight, Line,
  LineBasicMaterial, LineDashedMaterial, LineSegments, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Quaternion,
  Scene, Uint16BufferAttribute, Vector3, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useLang } from './lib/i18n'
import { addOutline, emptyOutline, hull, layoutNames, lineFrom, spreadDots, stillGood } from './lib/labelLayout'
import { decodePart } from './lib/models'
import { trapTab } from './lib/trapTab'

// Step 15: the live 3D view of one model, full screen. It draws only when
// something changes, never in a constant loop, and frees everything it
// made when it closes. The model is data only (checked in lib/models).
//
// Step 15a: names never cover the model. They sit in the empty space around
// it with a thin line to their part; when they don't all fit, the parts get
// numbered dots and the names go in a list beside the view.

const PRESS_MS = 900
const EDGE_ANGLE = 28
const LABEL_FROM = 0.45
const GUIDE_FROM = 0.3
const DOT = 22
const SETTLE_MS = 160 // names are placed afresh once the view has been still this long
const ROOMIER = [1, 1.12, 1.25, 1.4, 1.55, 1.7, 1.9, 2.1] // on opening, step back this far if that lets the names fit

// Directions spread over a ball: the farthest corner of a part in each gives
// its outline from any side without looking at every corner again.
const waysAround = (n) => Array.from({ length: n }, (_, i) => {
  const z = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - z * z), a = i * 2.399963
  return [r * Math.cos(a), r * Math.sin(a), z]
})
const FEW = waysAround(200), MANY = waysAround(420)
function outerCorners(pos) {
  const pick = new Set()
  if (pos.length <= 200 * 3) for (let i = 0; i < pos.length; i += 3) pick.add(i)
  else for (const [x, y, z] of pos.length > 60000 ? FEW : MANY) {
    let far = -Infinity, at = 0
    for (let i = 0; i < pos.length; i += 3) { const d = pos[i] * x + pos[i + 1] * y + pos[i + 2] * z; if (d > far) { far = d; at = i } }
    pick.add(at)
  }
  return [...pick].map(i => new Vector3(pos[i], pos[i + 1], pos[i + 2]))
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function Viewer3D({ model, onClose }) {
  const { t } = useLang()
  const stageRef = useRef(null)
  const viewRef = useRef(null)
  const tagsRef = useRef(null)
  const listRef = useRef(null)
  const api = useRef(null)
  const [error, setError] = useState(null)
  const [gap, setGap] = useState(100)
  const [whole, setWhole] = useState(false)
  const [glass, setGlass] = useState(false)
  const [side, setSide] = useState(1)
  const [labels, setLabels] = useState(true)
  const hasWhole = !!model.views.whole
  const hasGlass = model.parts.some(p => typeof p.glass === 'number')
  const glassLabel = model.glass_label || t('m3dGlass')
  const wholeLabel = model.views.whole?.label || t('m3dWhole')
  const closeBtn = useRef(null)
  const dialog = useRef(null)
  // Kept in refs so a re-render (a new language string function, a new close
  // function) never rebuilds the 3D scene; the scene picks up the current
  // slider and buttons whenever it is (re)built.
  const tRef = useRef(t); tRef.current = t
  const closeRef = useRef(onClose); closeRef.current = onClose
  const now = useRef(null); now.current = { gap, whole, glass, side, labels }

  // The page behind stays still while the view is open; Escape closes it.
  useEffect(() => {
    const html = document.documentElement, body = document.body
    const was = [html.style.overflow, body.style.overflow]
    html.style.overflow = 'hidden'; body.style.overflow = 'hidden'
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current(); else trapTab(e, dialog.current) }
    window.addEventListener('keydown', onKey)
    closeBtn.current?.focus()
    return () => { html.style.overflow = was[0]; body.style.overflow = was[1]; window.removeEventListener('keydown', onKey) }
  }, [])

  useEffect(() => {
    const stage = stageRef.current, view3d = viewRef.current, list = listRef.current
    const t = tRef.current
    let renderer
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      setError('m3dNoGL')
      return undefined
    }
    const made = [] // everything to free on close
    let undo = () => {}
    const freeAll = () => {
      api.current = null
      undo()
      for (const x of made) x.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
    try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    const canvas = renderer.domElement
    canvas.className = 'm3d__canvas'
    canvas.tabIndex = 0
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', t('m3dCanvas', { title: model.title }))
    stage.prepend(canvas)

    const scene = new Scene()
    const camera = new PerspectiveCamera(32, 1, 0.5, 5000)
    camera.up.set(...model.up)
    scene.add(new HemisphereLight('#ffffff', '#8c8475', 2.2))
    const sun = new DirectionalLight('#ffffff', 2.2)
    scene.add(sun)
    const controls = new OrbitControls(camera, canvas)
    controls.enableDamping = false // no drift
    controls.enablePan = false
    made.push(controls)

    const parts = new Map()
    for (const p of model.parts) {
      const { positions, index } = decodePart(p)
      let g = new BufferGeometry()
      g.setAttribute('position', new Float32BufferAttribute(positions, 3))
      g.setIndex(new Uint16BufferAttribute(index, 1))
      const flat = g.toNonIndexed()
      g.dispose()
      g = flat
      g.computeVertexNormals()
      const mat = new MeshStandardMaterial({ color: new Color(p.color), roughness: 0.7, flatShading: true, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
      const mesh = new Mesh(g, mat)
      const eg = new EdgesGeometry(g, EDGE_ANGLE)
      const em = new LineBasicMaterial({ color: new Color(p.edge || '#0b1530'), transparent: true, opacity: 0.45 })
      mesh.add(new LineSegments(eg, em))
      const o = new Group()
      o.matrixAutoUpdate = false // placed by a matrix: pull apart, then each press move in order
      o.add(mesh)
      scene.add(o)
      made.push(g, mat, eg, em)
      parts.set(p.id, { p, o, mat, em, corners: outerCorners(positions) })
    }
    const guides = model.guides.map(gd => {
      const geo = new BufferGeometry()
      geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(6), 3))
      geo.setAttribute('lineDistance', new Float32BufferAttribute(new Float32Array(2), 1))
      const mat = new LineDashedMaterial({ color: '#e8a33d', dashSize: 1.6, gapSize: 1.1 })
      const l = new Line(geo, mat)
      scene.add(l)
      made.push(geo, mat)
      return { gd, l }
    })
    // Each label: its name, its numbered dot, its line and its row in the list.
    const SVG = 'http://www.w3.org/2000/svg'
    const lines = document.createElementNS(SVG, 'svg')
    lines.setAttribute('class', 'm3d__lines')
    tagsRef.current.append(lines)
    const tagEls = model.tags.map((tag, i) => {
      const e = document.createElement('span')
      e.className = 'm3d__tag'
      e.textContent = tag.text
      const dot = document.createElement('span')
      dot.className = 'm3d__dot'
      dot.textContent = i + 1
      const line = document.createElementNS(SVG, 'path')
      const end = document.createElementNS(SVG, 'circle')
      end.setAttribute('r', '2.5')
      lines.append(line, end)
      tagsRef.current.append(e, dot)
      const row = document.createElement('li')
      const num = document.createElement('b')
      num.textContent = i + 1
      const name = document.createElement('span')
      name.textContent = tag.text
      const off = document.createElement('i')
      off.textContent = ' ' + t('m3dOffScreen')
      name.append(off)
      row.append(num, name)
      list.append(row)
      return { tag, e, dot, line, end, row }
    })

    const state = { gap: 1, whole: false, side: 1, press: null, labels: true, mode: 'none', held: false }
    const v = new Vector3()
    const disp = (id) => {
      const it = parts.get(id)
      if (!it) return [0, 0, 0]
      return it.p.dir.map(d => d * it.p.dist * state.gap)
    }
    const plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]

    const M = new Matrix4(), A = new Matrix4(), B = new Matrix4()
    function placeParts() {
      const moves = new Map()
      if (state.press) for (const mv of state.press.action.moves) { if (!moves.has(mv.part)) moves.set(mv.part, []); moves.get(mv.part).push(mv) }
      const k = state.press ? state.press.k : 0
      for (const { p, o } of parts.values()) {
        o.visible = p.view === 'both' || p.view === (state.whole ? 'whole' : 'close')
        const d = disp(p.id)
        M.makeTranslation(d[0], d[1], d[2])
        for (const mv of moves.get(p.id) || []) {
          if (mv.kind === 'slide') {
            M.premultiply(A.makeTranslation(mv.axis[0] * mv.amount * k, mv.axis[1] * mv.amount * k, mv.axis[2] * mv.amount * k))
            continue
          }
          // Tilt and squeeze work about the pivot, which travels with the pulled-apart part.
          const P = plus(mv.pivot, d)
          if (mv.kind === 'tilt') A.makeRotationAxis(v.set(...mv.axis), (mv.amount * k * Math.PI) / 180)
          else {
            const s = 1 - mv.amount * k
            const ax = mv.axis.map(Math.abs)
            const i = ax.indexOf(Math.max(...ax))
            A.makeScale(i === 0 ? s : 1, i === 1 ? s : 1, i === 2 ? s : 1)
          }
          B.makeTranslation(P[0], P[1], P[2]).multiply(A).multiply(A.clone().makeTranslation(-P[0], -P[1], -P[2]))
          M.premultiply(B)
        }
        o.matrix.copy(M)
        o.matrixWorldNeedsUpdate = true
      }
    }

    function draw() {
      placeParts()
      for (const { gd, l } of guides) {
        l.visible = state.gap > GUIDE_FROM && !!parts.get(gd.part)?.o.visible
        if (!l.visible) continue
        const a = gd.from, b = plus(gd.from, disp(gd.part))
        const pos = l.geometry.attributes.position, dist = l.geometry.attributes.lineDistance
        pos.array.set([...b, ...a]); pos.needsUpdate = true
        dist.array[1] = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); dist.needsUpdate = true
        l.geometry.computeBoundingSphere()
      }
      sun.position.copy(camera.position).add(v.set(30, 60, -120))
      renderer.render(scene, camera)
      placeTags()
    }

    // The labels that belong in this view now, with their point on screen. The
    // camera's picture is the whole view; the list only covers part of it.
    const full = { w: 1, h: 1 } // the whole view, list included
    const part2d = { w: 1, h: 1 } // what the list leaves free
    const toFull = (p) => {
      p.project(camera)
      return { x: (p.x + 1) / 2 * part2d.w + (full.w - part2d.w) / 2, y: (1 - p.y) / 2 * part2d.h + (full.h - part2d.h) / 2, behind: p.z >= 1 }
    }
    function wanted() {
      if (!state.labels || state.gap <= LABEL_FROM) return []
      const out = []
      for (const el of tagEls) {
        const at = state.whole ? el.tag.whole : el.tag.at
        const part = parts.get(el.tag.part)
        // A label shows where its part shows, or in the whole view where it gives its own "whole" spot.
        if (!at || !part || !(part.o.visible || (state.whole && el.tag.whole))) continue
        out.push({ el, a: toFull(v.set(...plus(at, disp(el.tag.part)))) })
      }
      return out
    }
    // The model's outline on screen, or null when it reaches behind the camera.
    function outline() {
      const o = emptyOutline(full.w, full.h)
      for (const { o: group, corners } of parts.values()) {
        if (!group.visible) continue
        const ring = []
        for (const c of corners) {
          const p = toFull(v.copy(c).applyMatrix4(group.matrix))
          if (p.behind) return null
          ring.push([p.x, p.y])
        }
        addOutline(o, hull(ring))
      }
      return o
    }
    const inStage = (a) => {
      const x = a.x - (full.w - part2d.w) / 2, y = a.y - (full.h - part2d.h) / 2
      return !a.behind && x >= 0 && x <= part2d.w && y >= 0 && y <= part2d.h
    }
    const onScreen = (a) => !a.behind && a.x >= 0 && a.x <= full.w && a.y >= 0 && a.y <= full.h

    // Names: a fresh placing, or null when they don't all fit.
    function findSpots(want, budget) {
      if (want.some(l => !onScreen(l.a))) return null
      const o = outline()
      return o && layoutNames(o, want.map(l => ({ w: l.el.e.offsetWidth, h: l.el.e.offsetHeight, a: l.a })), budget)
    }
    const hideAll = () => {
      for (const { e, dot, line, end } of tagEls) { e.style.visibility = 'hidden'; dot.style.visibility = 'hidden'; line.style.display = 'none'; end.style.display = 'none' }
    }
    function drawLine(el, from, a) {
      el.line.setAttribute('d', `M${from.x.toFixed(1)} ${from.y.toFixed(1)}L${a.x.toFixed(1)} ${a.y.toFixed(1)}`)
      el.end.setAttribute('cx', a.x.toFixed(1)); el.end.setAttribute('cy', a.y.toFixed(1))
      el.line.style.display = ''; el.end.style.display = ''
    }
    // Every frame: names stay put while their lines follow the parts. The
    // moment one would touch the model, all of them turn into dots.
    function placeTags() {
      hideAll()
      const want = wanted()
      if (!want.length) return
      if (state.mode === 'names') {
        const boxes = want.map(l => {
          const b = l.el.box && { ...l.el.box, a: l.a }
          if (b) b.from = lineFrom(b, l.a)
          return b
        })
        const o = boxes.every(Boolean) && want.every(l => onScreen(l.a)) ? outline() : null
        if (o && stillGood(o, boxes)) {
          want.forEach((l, i) => {
            l.el.e.style.transform = `translate(${Math.round(boxes[i].x)}px,${Math.round(boxes[i].y)}px)`
            l.el.e.style.visibility = 'visible'
            drawLine(l.el, boxes[i].from, l.a)
          })
          return
        }
        state.mode = 'dots'
      }
      if (state.mode !== 'dots') return
      const dx = (full.w - part2d.w) / 2, dy = (full.h - part2d.h) / 2
      const seen = []
      for (const l of want) {
        const x = l.a.x - dx, y = l.a.y - dy
        const ok = inStage(l.a)
        l.el.row.classList.toggle('is-off', !ok)
        if (ok) seen.push({ el: l.el, x, y })
      }
      for (const d of spreadDots(seen, DOT, part2d.w, part2d.h)) {
        d.el.dot.style.transform = `translate(${(d.x - DOT / 2).toFixed(1)}px,${(d.y - DOT / 2).toFixed(1)}px)`
        d.el.dot.style.visibility = 'visible'
        if (Math.hypot(d.x - d.ax, d.y - d.ay) > 5) drawLine(d.el, d, { x: d.ax, y: d.ay })
      }
    }

    // Shows the names, or the dots with the list, for the view as it is now.
    function setSpots(want, spots) {
      tagEls.forEach(el => { el.box = null })
      if (spots) want.forEach((l, i) => { l.el.box = spots[i] })
      state.mode = !want.length ? 'none' : spots ? 'names' : 'dots'
      const open = state.mode === 'dots'
      const inList = new Set(want.map(l => l.el))
      for (const el of tagEls) el.row.hidden = !inList.has(el)
      if (open || !list.hidden) {
        list.hidden = !open
        fit() // its height follows its rows
        list.tabIndex = list.scrollHeight > list.clientHeight + 1 ? 0 : -1
      }
    }
    // Once the view is still: keep the names where they are if they still
    // work, else place them again, else dots and the list.
    let still = 0
    function settle() {
      clearTimeout(still)
      placeParts(); camera.updateMatrixWorld()
      const want = wanted()
      const kept = state.mode === 'names' && want.length > 0 && want.every(l => l.el.box) && tagEls.every(el => !el.box || want.some(l => l.el === el))
      if (kept) { draw(); if (state.mode === 'names') return }
      setSpots(want, want.length ? findSpots(want) : null)
      draw()
    }
    function later() {
      clearTimeout(still)
      // A press ends with its own call; until then the parts are only half moved.
      if (!state.held && !state.press) still = window.setTimeout(settle, SETTLE_MS)
    }

    const viewNow = () => (state.whole && model.views.whole ? model.views.whole : model.views.close)
    const followed = (view) => (view.follow ? disp(view.follow) : [0, 0, 0])
    // The slider moves the followed part; the camera moves with it, keeping the turn and zoom.
    function setGap(g) {
      const view = viewNow()
      const was = followed(view)
      state.gap = g
      const d = followed(view).map((x, i) => x - was[i])
      controls.target.add(v.set(...d)); camera.position.add(v)
      controls.update()
      draw()
      later()
    }
    let ready = false
    const roomFor = () => Math.max(1, (0.95 * full.h) / full.w)
    function limits() {
      const view = viewNow()
      controls.minDistance = view.dist * 0.18
      controls.maxDistance = view.dist * 5 * roomFor()
      camera.near = Math.max(0.5, view.dist / 400)
      camera.far = view.dist * 12 * roomFor()
      camera.updateProjectionMatrix()
    }
    function aim() {
      const view = viewNow()
      const target = plus(view.target, followed(view))
      const dir = state.side > 0 ? view.front : view.back
      limits()
      ready = false // no drawing while the camera tries distances
      const until = performance.now() + 300
      const stand = (more) => {
        const d = view.dist * roomFor() * more
        controls.target.set(...target)
        camera.position.set(...target.map((x, i) => x + dir[i] * d))
        controls.update()
        camera.updateMatrixWorld()
      }
      placeParts()
      let want = [], spots = null
      for (const more of ROOMIER) {
        stand(more)
        want = wanted()
        spots = want.length ? findSpots(want, 120) : null
        if (spots || !want.length || performance.now() > until) break
      }
      setSpots(want, spots)
      // With the list open the view is smaller: stand just far enough back
      // that every labelled part is in it.
      if (!spots) {
        const base = Math.max(full.w / part2d.w, full.h / part2d.h)
        for (const more of want.length ? [...ROOMIER, 2.4, 2.8, 3.2] : [1]) {
          stand(base * more)
          if (wanted().every(l => inStage(l.a))) break
        }
      }
      clearTimeout(still)
      ready = true
      draw()
    }
    // The picture keeps its size when the list opens; the list only crops it.
    function fit() {
      const w = view3d.clientWidth, h = view3d.clientHeight
      const sw = stage.clientWidth, sh = stage.clientHeight
      if (!w || !h || !sw || !sh) return false
      const same = w === full.w && h === full.h
      if (same && sw === part2d.w && sh === part2d.h) return false
      full.w = w; full.h = h; part2d.w = sw; part2d.h = sh
      // Names keep one width whether the list is open or not.
      stage.style.setProperty('--tag', Math.round(Math.min(260, w * 0.44)) + 'px')
      renderer.setSize(sw, sh)
      camera.aspect = w / h
      if (sw === w && sh === h) camera.clearViewOffset(); else camera.setViewOffset(w, h, (w - sw) / 2, (h - sh) / 2, sw, sh)
      camera.updateProjectionMatrix()
      return !same
    }
    function size() {
      const was = roomFor()
      const turned = fit()
      if (!ready) return
      if (turned) {
        limits()
        // The phone was turned: keep the same turn and zoom in the new shape.
        camera.position.sub(controls.target).multiplyScalar(roomFor() / was).add(controls.target)
        controls.update()
        settleFresh()
      } else draw()
    }
    function settleFresh() { state.mode = 'none'; settle() }

    // Keys: arrows turn, + and - zoom.
    function onKey(e) {
      const off = camera.position.clone().sub(controls.target)
      const up = new Vector3(...model.up)
      const step = 0.12
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') off.applyQuaternion(new Quaternion().setFromAxisAngle(up, e.key === 'ArrowLeft' ? step : -step))
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const right = off.clone().cross(up).normalize()
        off.applyQuaternion(new Quaternion().setFromAxisAngle(right, e.key === 'ArrowUp' ? step : -step))
      } else if (e.key === '+' || e.key === '=' || e.key === '-') {
        const len = off.length() * (e.key === '-' ? 1.15 : 0.87)
        off.setLength(Math.max(controls.minDistance, Math.min(controls.maxDistance, len)))
      } else return
      e.preventDefault()
      camera.position.copy(controls.target).add(off)
      controls.update()
      draw()
      later()
    }
    canvas.addEventListener('keydown', onKey)

    let raf = 0, timer = 0
    function press(action) {
      cancelAnimationFrame(raf); clearTimeout(timer); clearTimeout(still)
      if (reducedMotion()) {
        state.press = { action, k: 1 }; draw()
        timer = window.setTimeout(() => { state.press = null; draw(); later() }, PRESS_MS)
        return
      }
      const t0 = performance.now()
      const step = (now) => {
        const s = Math.min(1, (now - t0) / PRESS_MS)
        state.press = s < 1 ? { action, k: Math.sin(Math.PI * s) } : null // a half sine: in and back out
        draw()
        if (s < 1) raf = requestAnimationFrame(step); else later()
      }
      raf = requestAnimationFrame(step)
    }
    function setGlassOn(on) {
      for (const { p, mat, em } of parts.values()) {
        if (typeof p.glass !== 'number') continue
        mat.opacity = on ? p.glass : 1
        mat.depthWrite = !on
        em.opacity = on ? 0.45 * Math.max(p.glass, 0.25) : 0.45
        mat.needsUpdate = true
      }
      draw()
    }

    controls.addEventListener('change', () => { if (ready) { draw(); later() } })
    controls.addEventListener('start', () => { state.held = true; clearTimeout(still) })
    controls.addEventListener('end', () => { state.held = false; later() })
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(size) : null
    if (ro) ro.observe(view3d); else window.addEventListener('resize', size)
    undo = () => {
      cancelAnimationFrame(raf); clearTimeout(timer); clearTimeout(still)
      if (ro) ro.disconnect(); else window.removeEventListener('resize', size)
      canvas.removeEventListener('keydown', onKey)
      lines.remove()
      for (const { e, dot, row } of tagEls) { e.remove(); dot.remove(); row.remove() }
      list.hidden = true
    }
    // Pick up the slider and buttons as they are now.
    const cur = now.current
    state.gap = cur.gap / 100; state.whole = cur.whole; state.side = cur.side; state.labels = cur.labels
    size()
    aim()
    if (cur.glass) setGlassOn(true)
    api.current = {
      setGap,
      setWhole: (on) => { state.whole = on; aim() },
      setSide: (s) => { state.side = s; aim() },
      setGlass: setGlassOn,
      setLabels: (on) => { state.labels = on; settleFresh() },
      press,
    }

    } catch {
      freeAll()
      setError('m3dNoGL')
      return undefined
    }
    return freeAll
  }, [model])

  const changeGap = (e) => { const g = Number(e.target.value); setGap(g); api.current?.setGap(g / 100) }

  return (
    <div ref={dialog} className="m3d" role="dialog" aria-modal="true" aria-label={model.title}>
      <div className="m3d__head">
        <div className="m3d__titles"><h2 className="m3d__title">{model.title}</h2><p className="m3d__hint">{t('m3dHint')}</p></div>
        <button ref={closeBtn} type="button" className="m3d__close" onClick={onClose}>✕ {t('m3dClose')}</button>
      </div>
      <div className="m3d__view" ref={viewRef}>
        <div className="m3d__stage" ref={stageRef}>
          <div ref={tagsRef} className="m3d__tags" aria-hidden="true" />
          {error && <p className="m3d__msg" role="alert">{t(error)}</p>}
        </div>
        <ol ref={listRef} role="list" className="m3d__list" aria-label={t('m3dLabels')} hidden />
      </div>
      {!error && (
        <div className="m3d__panel">
          <label className="m3d__pull">{t('m3dPull')}
            <input type="range" min="0" max="100" value={gap} onChange={changeGap} aria-valuetext={gap + '%'} />
          </label>
          <div className="m3d__btns">
            {model.actions.map((a, i) => (
              <button key={i} type="button" className="m3d__btn" onClick={() => api.current?.press(a)}>{a.label}</button>
            ))}
            {hasGlass && <button type="button" className="m3d__btn" aria-pressed={glass} onClick={() => { const on = !glass; setGlass(on); api.current?.setGlass(on) }}>{glassLabel}</button>}
            {hasWhole && <button type="button" className="m3d__btn" aria-pressed={whole} onClick={() => { const on = !whole; setWhole(on); api.current?.setWhole(on) }}>{wholeLabel}</button>}
            <button type="button" className="m3d__btn" aria-pressed={side < 0} onClick={() => { const s = -side; setSide(s); api.current?.setSide(s) }}>{t('m3dOther')}</button>
            {model.tags.length > 0 && <button type="button" className="m3d__btn" aria-pressed={labels} onClick={() => { const on = !labels; setLabels(on); api.current?.setLabels(on) }}>{t('m3dLabels')}</button>}
          </div>
        </div>
      )}
    </div>
  )
}

