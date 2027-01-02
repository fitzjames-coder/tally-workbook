import { useEffect, useState } from 'react'
import { useLang } from './lib/i18n'
import { partsOf } from './lib/kitShape'
import { fileBadge, fileImage, filesNamed, isWebAddress } from './lib/files'

// Files of a kit or a roadmap (Step 17, sketch approved 2 Jan 2027). A row is
// a plain link, so the phone opens the page the file is on straight away.

function Badge({ file }) {
  const { t } = useLang()
  const { ext, kind } = fileBadge(file)
  return <span className={'fbadge fbadge--' + kind}>{ext || t('fileWord')}</span>
}

function Arrow() {
  return <svg className="farrow" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 14L14 6M7.5 6H14v6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

function Still({ content, file }) {
  const src = fileImage(content, file)
  const [broken, setBroken] = useState(null)
  useEffect(() => {
    if (!broken) return undefined
    const again = () => setBroken(null)
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [broken])
  if (src && broken !== src) return <img className="frow__pic" alt="" width="60" height="60" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(src)} src={src} />
  return (
    <span className="frow__pic frow__pic--none" aria-hidden="true">
      <svg width="28" height="28" viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM14 3v4h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
    </span>
  )
}

const usable = (list) => partsOf(list).filter(f => isWebAddress(f.url))

// The box near the top: every file of the kit or roadmap.
export function FilesBox({ content, road = false }) {
  const { t } = useLang()
  const files = usable(content?.files)
  if (!files.length) return null
  return (
    <section className="files" aria-labelledby="files-title">
      <h2 className="files__head" id="files-title">{t(road ? 'filesRoad' : 'filesKit')} · {files.length}</h2>
      {files.map(f => (
        <a key={f.key} className="frow" href={f.url} target="_blank" rel="noopener noreferrer">
          <Still content={content} file={f} />
          <span className="frow__main">
            <span className="frow__head"><span className="frow__title">{f.title}</span><Badge file={f} /></span>
            {(f.file || f.size) && <span className="frow__file">{[f.file, f.size].filter(Boolean).join(' · ')}</span>}
            {f.note && <span className="frow__file">{f.note}</span>}
          </span>
          <Arrow />
        </a>
      ))}
    </section>
  )
}

// The same file as a small button where it is needed.
export function FileButtons({ content, refs }) {
  const files = usable(filesNamed(content, refs))
  if (!files.length) return null
  return (
    <div className="fbtns">
      {files.map(f => (
        <a key={f.key} className="fbtn" href={f.url} target="_blank" rel="noopener noreferrer"><Badge file={f} /><span className="fbtn__title">{f.title}</span><Arrow /></a>
      ))}
    </div>
  )
}
