import { useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from './lib/i18n'
import { partsOf } from './lib/kitShape'
import { IconClose } from './components/Icons'

// Roadmap sketches (Step 11): whole HTML pages from the conversation that
// planned the roadmap. Each one runs in a sandboxed frame with no access to
// this app (no same-origin), and a content rule that lets it load nothing
// from the web. Links and forms inside it do nothing.
const RULE = "default-src 'none'; img-src data: blob:; media-src data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"
const GUARD = '<meta http-equiv="Content-Security-Policy" content="' + RULE + '">' +
  '<meta name="referrer" content="no-referrer">' +
  // Links inside the sketch: a jump to a place on the same page scrolls there
  // (and tells the app, which does the scrolling on an iPhone, where the frame
  // grows to the sketch's full length); any other link does nothing.
  '<script>document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href],a");if(!a)return;' +
  'var h=a.getAttribute("href")||a.getAttributeNS("http://www.w3.org/1999/xlink","href");if(!h)return;' +
  'e.preventDefault();if(h.charAt(0)!=="#"||h.length<2)return;' +
  'var id;try{id=decodeURIComponent(h.slice(1))}catch(x){return}var el=document.getElementById(id)||document.getElementsByName(id)[0];if(!el)return;' +
  'el.scrollIntoView({block:"start"});try{parent.postMessage({tallySketch:"jump",y:el.getBoundingClientRect().top+(window.scrollY||0)},"*")}catch(x){}},true);' +
  'document.addEventListener("submit",function(e){e.preventDefault()},true);</script>'

// The guard always goes first, before any part of the sketch, so nothing in
// it (a comment, a script, text) can run or load before the rule is in place.
export function sketchDoc(html) {
  const rest = html.replace(/^\uFEFF?\s*(<!doctype[^>]*>)?/i, '')
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' + GUARD + '</head>' + rest
}

// A sketch loads once. A second load means it tried to open another page,
// so the frame is taken away and says so, with a way to show it again.
function Frame({ html, title, className, mini = false, frameRef }) {
  const { t } = useLang()
  const doc = useMemo(() => sketchDoc(html), [html])
  // Counted per page: a new version of the sketch starts at nought again.
  const loads = useRef({ doc: null, n: 0 })
  const [left, setLeft] = useState(null)
  const [round, setRound] = useState(0)
  if (left === doc) {
    return (
      <div className={className + ' rsk__left'}>
        <p>{t('sketchLeft')}</p>
        {!mini && <button type="button" className="btn btn--navy" onClick={() => { loads.current = { doc: null, n: 0 }; setLeft(null); setRound(r => r + 1) }}>{t('sketchAgain')}</button>}
      </div>
    )
  }
  return <iframe key={doc + round} ref={frameRef} className={className} title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={doc}
    tabIndex={mini ? -1 : undefined} onLoad={() => {
      if (loads.current.doc !== doc) loads.current = { doc, n: 0 }
      loads.current.n += 1
      if (loads.current.n > 1) setLeft(doc)
    }} />
}

export function SketchTile({ sketch, note }) {
  const { t } = useLang()
  const [big, setBig] = useState(false)
  const opener = useRef(null)
  const frame = useRef(null)
  const scroller = useRef(null)
  useEffect(() => {
    if (!big) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setBig(false) }
    // A jump inside the sketch: on an iPhone the frame is as long as the
    // sketch, so the box around it does the scrolling.
    const onJump = (e) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const y = e.data && e.data.tallySketch === 'jump' ? Number(e.data.y) : NaN
      if (Number.isFinite(y) && scroller.current) scroller.current.scrollTop = Math.max(0, y)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('message', onJump)
    // The page behind stays still, so the close bar can't scroll away.
    const html = document.documentElement, body = document.body
    const was = [html.style.overflow, body.style.overflow]
    html.style.overflow = 'hidden'; body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('message', onJump)
      html.style.overflow = was[0]; body.style.overflow = was[1]
      opener.current?.focus()
    }
  }, [big])
  return (
    <figure className="rsk">
      <button type="button" ref={opener} className="rsk__btn" onClick={() => setBig(true)} aria-label={t('sketchOpen', { title: sketch.title })}>
        <span className="rsk__view" aria-hidden="true"><Frame html={sketch.html} title="" className="rsk__mini" mini /></span>
        <span className="rsk__cap"><span>{sketch.title}{note ? ' · ' + note : ''}</span><span>{t('sketchTap')}</span></span>
      </button>
      {big && (
        <div className="sheet-back rsk__back" onClick={(e) => { if (e.target === e.currentTarget) setBig(false) }}>
          <div className="rsk__big" role="dialog" aria-modal="true" aria-label={sketch.title}>
            <div className="rsk__bar">
              <span className="rsk__title">{sketch.title}</span>
              <button type="button" className="kpic__close rsk__close" autoFocus onClick={() => setBig(false)} aria-label={t('close')}><IconClose size={22} /></button>
            </div>
            <div className="rsk__scroll" ref={scroller}>
              <Frame html={sketch.html} title={sketch.title} className="rsk__full" frameRef={frame} />
            </div>
            <button type="button" className="rsk__done" onClick={() => setBig(false)}>{t('close')}</button>
          </div>
        </div>
      )}
    </figure>
  )
}

// label: what the sketches are for, read out before them.
export default function Sketches({ list, label }) {
  const sketches = partsOf(list).filter(s => s && typeof s.html === 'string')
  if (!sketches.length) return null
  return (
    <div className="rsks" role="group" aria-label={label}>
      {sketches.map((s, i) => <SketchTile key={i + ':' + s.title} sketch={s} />)}
    </div>
  )
}
