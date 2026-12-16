import { useEffect, useState } from 'react'
import { useLang } from './lib/i18n'
import { IconClose } from './components/Icons'

// A picture that came inside the kit file (Step 5, brief L10). It is only
// ever shown through an <img>, so a drawing can't run code or fetch
// anything from the web. Tapping it opens it full size.

export function pictureSrc(pic) {
  if (!pic || typeof pic !== 'object') return null
  if (typeof pic.svg === 'string' && pic.svg) {
    // A drawing shown as an image must name the SVG namespace, which kit
    // files written by hand often leave out.
    const svg = /<svg[^>]*\sxmlns=/i.test(pic.svg) ? pic.svg : pic.svg.replace(/<svg(?=[\s>])/i, '<svg xmlns="http://www.w3.org/2000/svg"')
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  }
  if (typeof pic.data === 'string' && /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i.test(pic.data)) return pic.data
  return null
}

// name: what the step or big step calls it. A name the kit doesn't hold shows nothing.
export default function Picture({ kit, name }) {
  const { t } = useLang()
  const [big, setBig] = useState(false)
  const [broken, setBroken] = useState(false)
  const pictures = kit.content?.pictures
  const pic = typeof name === 'string' && pictures && typeof pictures === 'object' && Object.prototype.hasOwnProperty.call(pictures, name) ? pictures[name] : null
  const src = pictureSrc(pic)
  const alt = typeof pic?.alt === 'string' ? pic.alt : ''

  useEffect(() => {
    if (!big) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setBig(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [big])

  if (!src) return null
  if (broken) return <p className="kpic kpic--broken">{alt ? t('pictureBrokenAlt', { alt }) : t('pictureBroken')}</p>
  return (
    <figure className="kpic">
      <button type="button" className="kpic__btn" onClick={() => setBig(true)} aria-label={t('pictureOpen', { alt: alt || name })}>
        <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setBroken(true)} />
      </button>
      {alt && <figcaption className="kpic__cap">{alt}</figcaption>}
      {big && (
        <div className="sheet-back kpic__back" onClick={(e) => { if (e.target === e.currentTarget) setBig(false) }}>
          <div className="kpic__big" role="dialog" aria-modal="true" aria-label={alt || name}>
            <button type="button" className="kpic__close" autoFocus onClick={() => setBig(false)} aria-label={t('close')}><IconClose size={22} /></button>
            <img src={src} alt={alt} />
            {alt && <p className="kpic__cap kpic__cap--big">{alt}</p>}
          </div>
        </div>
      )}
    </figure>
  )
}
