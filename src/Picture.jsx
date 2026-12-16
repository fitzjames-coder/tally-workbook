import { useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from './lib/i18n'
import { pictureRatio, pictureSrc } from './lib/pictures'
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
  const alt = typeof pic?.alt === 'string' ? pic.alt : ''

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
  if (brokenSrc === src) return <p className="kpic kpic--broken">{alt ? t('pictureBrokenAlt', { alt }) : t('pictureBroken')}</p>
  return (
    <figure className="kpic">
      <button type="button" ref={opener} className="kpic__btn" onClick={() => setBig(true)} aria-label={alt ? t('pictureOpen', { alt }) : t('pictureOpenPlain')}>
        <img src={src} alt={alt} loading="lazy" decoding="async" style={ratio ? { aspectRatio: String(ratio) } : undefined}
          onError={() => setBrokenSrc(src)} />
      </button>
      {alt && <figcaption className="kpic__cap">{alt}</figcaption>}
      {big && (
        <div className="sheet-back kpic__back" onClick={(e) => { if (e.target === e.currentTarget) setBig(false) }}>
          <div className="kpic__big" role="dialog" aria-modal="true" aria-label={alt || t('picture')}>
            <button type="button" className="kpic__close" autoFocus onClick={() => setBig(false)} aria-label={t('close')}><IconClose size={22} /></button>
            <img src={src} alt={alt} />
            {alt && <p className="kpic__cap kpic__cap--big">{alt}</p>}
          </div>
        </div>
      )}
    </figure>
  )
}
