import { Component, Suspense, lazy, useEffect, useRef, useState } from 'react'
import { trapTab } from './lib/trapTab'
import { useLang } from './lib/i18n'
import { modelOf } from './lib/models'
import { pictureSrc } from './lib/pictures'

// Step 15: a 3D model shown where a picture would sit: a still tile with
// "Tap to open in 3D". The live view, and three.js with it, loads only when
// it is opened; the app keeps the file on the phone, so it works offline.
const Viewer = lazy(() => import('./Viewer3D.jsx'))

// Only one live 3D view at a time: opening one closes any other.
let closeCurrent = null

class LoadGuard extends Component {
  constructor(props) { super(props); this.state = { failed: false } }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

export default function ModelTile({ kit, name }) {
  const { t } = useLang()
  // The model as it was when opened: a quiet reload of the list brings new
  // objects, and the open view must not start over because of that.
  const [open, setOpen] = useState(null)
  const opener = useRef(null)
  const content = kit?.content
  const model = modelOf(content, name)
  const close = (focusBack = true) => { setOpen(null); if (closeCurrent === doClose) closeCurrent = null; if (focusBack) setTimeout(() => opener.current?.focus(), 0) }
  const doClose = useRef(null)
  doClose.current = close
  function doOpen() {
    if (closeCurrent && closeCurrent !== doClose) closeCurrent.current?.(false)
    closeCurrent = doClose
    setOpen(model)
  }
  useEffect(() => () => { if (closeCurrent === doClose) closeCurrent = null }, [])

  if (!model) {
    // The phone's offline copy leaves models out when space runs short.
    if (content?.models_left_out === true && typeof name === 'string') return <p className="note m3d__left" role="status">{t('m3dLeftOut')}</p>
    return null
  }
  const pics = content?.pictures
  const still = model.still && pics && typeof pics === 'object' && Object.prototype.hasOwnProperty.call(pics, model.still) ? pictureSrc(pics[model.still]) : null

  return (
    <>
      <button ref={opener} type="button" className="m3d__tile" onClick={doOpen} aria-label={t('m3dOpenAria', { title: model.title })}>
        <span className="m3d__still" aria-hidden="true">
          {still ? <img src={still} alt="" /> : <StillDrawing model={model} />}
          <span className="m3d__badge">3D</span>
        </span>
        <span className="m3d__bar"><span className="m3d__name">{model.title}</span><span className="m3d__go">{t('m3dOpen')} ›</span></span>
      </button>
      {open && (
        <LoadGuard fallback={<Fallback onClose={close} text={t('m3dNoLoad')} />}>
          <Suspense fallback={<Fallback onClose={close} text={t('m3dLoading')} busy />}>
            <Viewer model={open} onClose={close} />
          </Suspense>
        </LoadGuard>
      )}
    </>
  )
}

// A plain drawing in the parts' own colours, so the tile shows what's inside
// without loading 3D.
function StillDrawing({ model }) {
  const colors = [...new Set(model.parts.filter(p => p.view !== 'whole').map(p => p.color))].slice(0, 6)
  return (
    <svg viewBox="0 0 120 80" width="120" height="80" role="img">
      {colors.map((c, i) => (
        <rect key={c + i} x={18 + i * 4} y={60 - i * 9} width={84 - i * 8} height={7} rx="2" fill={c} stroke="#0b1530" strokeOpacity=".35" />
      ))}
    </svg>
  )
}

function Fallback({ onClose, text, busy = false }) {
  const { t } = useLang()
  const box = useRef(null)
  const shut = useRef(onClose); shut.current = onClose
  useEffect(() => {
    box.current?.querySelector('button')?.focus()
    const onKey = (e) => { if (e.key === 'Escape') shut.current(); else trapTab(e, box.current) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div ref={box} className="m3d" role="dialog" aria-modal="true" aria-label={text}>
      <div className="m3d__head"><div /><button type="button" className="m3d__close" onClick={onClose}>✕ {t('m3dClose')}</button></div>
      <div className="m3d__stage"><p className="m3d__msg" role={busy ? 'status' : 'alert'}>{text}</p></div>
    </div>
  )
}
