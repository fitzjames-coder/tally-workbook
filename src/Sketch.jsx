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
  '<script>document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");' +
  'if(a&&a.getAttribute("href").charAt(0)!=="#")e.preventDefault()},true);' +
  'document.addEventListener("submit",function(e){e.preventDefault()},true);</script>'

// The guard always goes first, before any part of the sketch, so nothing in
// it (a comment, a script, text) can run or load before the rule is in place.
export function sketchDoc(html) {
  const rest = html.replace(/^\uFEFF?\s*(<!doctype[^>]*>)?/i, '')
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' + GUARD + '</head>' + rest
}

// A sketch loads once. A second load means it tried to open another page,
// so the frame is taken away and says so.
function Frame({ html, title, className, mini = false }) {
  const { t } = useLang()
  const doc = useMemo(() => sketchDoc(html), [html])
  // Counted per page: a new version of the sketch starts at nought again.
  const loads = useRef({ doc: null, n: 0 })
  const [left, setLeft] = useState(null)
  if (left === doc) return <div className={className + ' rsk__left'}>{t('sketchLeft')}</div>
  return <iframe key={doc} className={className} title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={doc}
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
  useEffect(() => {
    if (!big) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setBig(false) }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); opener.current?.focus() }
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
            <Frame html={sketch.html} title={sketch.title} className="rsk__full" />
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
