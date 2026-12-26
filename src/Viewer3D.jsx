import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BufferGeometry, Color, DirectionalLight, EdgesGeometry, Float32BufferAttribute, Group, HemisphereLight, Line,
  LineBasicMaterial, LineDashedMaterial, LineSegments, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Quaternion,
  Scene, Uint16BufferAttribute, Vector3, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useLang } from './lib/i18n'
import { decodePart } from './lib/models'
import { trapTab } from './lib/trapTab'

// Step 15: the live 3D view of one model, full screen. It draws only when
// something changes, never in a constant loop, and frees everything it
// made when it closes. The model is data only (checked in lib/models).

const PRESS_MS = 900
const EDGE_ANGLE = 28
const LABEL_FROM = 0.45
const GUIDE_FROM = 0.3

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function Viewer3D({ model, onClose }) {
  const { t } = useLang()
  const stageRef = useRef(null)
  const tagsRef = useRef(null)
  const api = useRef(null)
  const [error, setError] = useState(null)
  const [gap, setGap] = useState(100)
  const [whole, setWhole] = useState(false)
  const [glass, setGlass] = useState(false)
  const [side, setSide] = useState(1)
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
  const now = useRef({ gap, whole, glass, side }); now.current = { gap, whole, glass, side }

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
    const stage = stageRef.current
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
      parts.set(p.id, { p, o, mat, em })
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
    const tagEls = model.tags.map(tag => {
      const e = document.createElement('span')
      e.className = 'm3d__tag'
      e.textContent = tag.text
      tagsRef.current.append(e)
      return { tag, e }
    })

    const state = { gap: 1, whole: false, side: 1, press: null }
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

    // Labels follow their parts, stay inside the edges and never sit on top of each other.
    function placeTags() {
      const w = stage.clientWidth, h = stage.clientHeight
      const shown = []
      for (const { tag, e } of tagEls) {
        const at = state.whole ? tag.whole : tag.at
        const part = parts.get(tag.part)
        // A label shows where its part shows, or in the whole view where it gives its own "whole" spot.
        const here = part && (part.o.visible || (state.whole && tag.whole))
        if (!at || !here || state.gap <= LABEL_FROM) { e.style.visibility = 'hidden'; continue }
        v.set(...plus(at, disp(tag.part))).project(camera)
        if (v.z >= 1) { e.style.visibility = 'hidden'; continue }
        const tw = e.offsetWidth, th = e.offsetHeight
        const x = Math.max(6, Math.min(w - tw - 6, ((v.x + 1) / 2) * w - tw / 2))
        const y = Math.max(4, Math.min(h - th - 4, ((1 - v.y) / 2) * h - th / 2))
        shown.push({ e, x, y, tw, th })
      }
      shown.sort((a, b) => a.y - b.y)
      const placed = []
      const hitOf = (s) => placed.find(p => s.x < p.x + p.tw + 4 && p.x < s.x + s.tw + 4 && s.y < p.y + p.th + 3 && p.y < s.y + s.th + 3)
      for (const s of shown) {
        for (let tries = 0; tries < 12; tries++) {
          const hit = hitOf(s)
          if (!hit) break
          s.y = hit.y + hit.th + 3
          if (s.y + s.th > h - 4) { s.y = -1; break }
        }
        // A label that still has no free room is left out rather than drawn on another.
        if (s.y < 0 || hitOf(s)) { s.e.style.visibility = 'hidden'; continue }
        placed.push(s)
        s.e.style.transform = `translate(${Math.round(s.x)}px,${Math.round(s.y)}px)`
        s.e.style.visibility = 'visible'
      }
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
    }
    function aim() {
      const view = viewNow()
      const w = stage.clientWidth || 1, h = stage.clientHeight || 1
      const n = Math.max(1, (0.95 * h) / w)
      const target = plus(view.target, followed(view))
      const d = view.dist * n
      const dir = state.side > 0 ? view.front : view.back
      controls.target.set(...target)
      camera.position.set(...target.map((x, i) => x + dir[i] * d))
      controls.minDistance = view.dist * 0.18
      controls.maxDistance = view.dist * 4
      camera.near = Math.max(0.5, view.dist / 400)
      camera.far = view.dist * 12
      camera.updateProjectionMatrix()
      controls.update()
      draw()
    }
    function size() {
      const w = stage.clientWidth, h = stage.clientHeight
      if (!w || !h) return
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      draw()
    }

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
    }
    canvas.addEventListener('keydown', onKey)

    let raf = 0, timer = 0
    function press(action) {
      cancelAnimationFrame(raf); clearTimeout(timer)
      if (reducedMotion()) {
        state.press = { action, k: 1 }; draw()
        timer = window.setTimeout(() => { state.press = null; draw() }, PRESS_MS)
        return
      }
      const t0 = performance.now()
      const step = (now) => {
        const s = Math.min(1, (now - t0) / PRESS_MS)
        state.press = s < 1 ? { action, k: Math.sin(Math.PI * s) } : null // a half sine: in and back out
        draw()
        if (s < 1) raf = requestAnimationFrame(step)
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

    controls.addEventListener('change', draw)
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(size) : null
    if (ro) ro.observe(stage); else window.addEventListener('resize', size)
    undo = () => {
      cancelAnimationFrame(raf); clearTimeout(timer)
      if (ro) ro.disconnect(); else window.removeEventListener('resize', size)
      canvas.removeEventListener('keydown', onKey)
      for (const { e } of tagEls) e.remove()
    }
    // Pick up the slider and buttons as they are now.
    const cur = now.current
    state.gap = cur.gap / 100; state.whole = cur.whole; state.side = cur.side
    size()
    aim()
    if (cur.glass) setGlassOn(true)
    api.current = {
      setGap,
      setWhole: (on) => { state.whole = on; aim() },
      setSide: (s) => { state.side = s; aim() },
      setGlass: setGlassOn,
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
      <div className="m3d__stage" ref={stageRef}>
        <div ref={tagsRef} className="m3d__tags" aria-hidden="true" />
        {error && <p className="m3d__msg" role="alert">{t(error)}</p>}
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
          </div>
        </div>
      )}
    </div>
  )
}

