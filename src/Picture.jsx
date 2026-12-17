import { useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from './lib/i18n'
import { isWebPhoto, pictureRatio, pictureSrc, siteOf } from './lib/pictures'
import { IconClose } from './components/Icons'

// A picture that came inside the kit file (Step 5, brief L10). It is only
// ever shown through an <img>, so a drawing can't run code or fetch
// anything from the web. Tapping it opens it full size.

// name: what the step or big step calls it. A name the kit doesn't hold
// shows nothing (as when the kit is read from this phone's saved copy,
// which may leave pictures out to keep within the phone's storage).
export default function Picture({ kit, name }) {
  const { t } = useLang()
  const [big, setBig] = useState(false)
  const opener = useRef(null)
  const pictures = kit.content?.pictures
  const pic = typeof name === 'string' && pictures && typeof pictures === 'object' && Object.prototype.hasOwnProperty.call(pictures, name) ? pictures[name] : null
  // Worked out once per picture, not on every tick.
  const src = useMemo(() => pictureSrc(pic), [pic])
  const ratio = useMemo(() => pictureRatio(pic), [pic])
  const [brokenSrc, setBrokenSrc] = useState(null)
  // A web photo that failed offline is tried again once the connection is back.
  useEffect(() => {
    if (brokenSrc !== src || !isWebPhoto(pic)) return undefined
    const again = () => setBrokenSrc(null)
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [brokenSrc, src, pic])
  const alt = typeof pic?.alt === 'string' ? pic.alt : ''
  // A web photo loads from its site, which is told nothing about this app's page.
  const web = isWebPhoto(pic)
  const page = web ? (typeof pic.page === 'string' && /^https:\/\//i.test(pic.page) ? pic.page : pic.url) : null
  const credit = web && (
    <a className="kpic__credit" href={page} target="_blank" rel="noopener noreferrer">{t('photoFrom', { site: siteOf(page) })}</a>
  )
  const webProps = web ? { referrerPolicy: 'no-referrer' } : {}

  useEffect(() => {
    if (!big) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setBig(false) }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener.current?.focus() // back to the picture
    }
  }, [big])

  if (!src) return null
  if (brokenSrc === src) {
    return (
      <p className="kpic kpic--broken">
        {web ? t('photoBroken') : alt ? t('pictureBrokenAlt', { alt }) : t('pictureBroken')}
        {web && alt && <> {/[.!?]$/.test(alt) ? alt : alt + '.'}</>}
        {web && <> {credit}</>}
      </p>
    )
  }
  return (
    <figure className="kpic">
      <button type="button" ref={opener} className="kpic__btn" onClick={() => setBig(true)} aria-label={alt ? t('pictureOpen', { alt }) : t('pictureOpenPlain')}>
        {/* The address goes on last, after the referrer rule and lazy loading, so
            the photo's site is never told this app's page. */}
        <img {...webProps} loading="lazy" decoding="async" alt={alt} style={ratio ? { aspectRatio: String(ratio) } : undefined}
          onError={() => setBrokenSrc(src)} src={src} />
      </button>
      {(alt || web) && <figcaption className="kpic__cap">{alt}{alt && web ? ' · ' : ''}{credit}</figcaption>}
      {big && (
        <div className="sheet-back kpic__back" onClick={(e) => { if (e.target === e.currentTarget) setBig(false) }}>
          <div className="kpic__big" role="dialog" aria-modal="true" aria-label={alt || t('picture')}>
            <button type="button" className="kpic__close" autoFocus onClick={() => setBig(false)} aria-label={t('close')}><IconClose size={22} /></button>
            <img {...webProps} alt={alt} src={src} />
            {(alt || web) && <p className="kpic__cap kpic__cap--big">{alt}{alt && web ? ' · ' : ''}{credit}</p>}
          </div>
        </div>
      )}
    </figure>
  )
}
