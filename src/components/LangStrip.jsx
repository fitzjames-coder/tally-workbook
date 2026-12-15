import { useLang } from '../lib/i18n'
import { IconInfo } from './Icons'

// The dark strip at the top of every screen: About on the left,
// the English and German switch on the right.
export default function LangStrip({ onAbout }) {
  const { lang, setLang, t } = useLang()
  return (
    <div className="strip">
      {onAbout
        ? <button type="button" className="strip__about" onClick={onAbout}><IconInfo size={15} /> {t('about')}</button>
        : <span className="strip__about" />}
      <button type="button" className={'strip__lang' + (lang === 'en' ? ' is-on' : '')}
        aria-pressed={lang === 'en'} aria-label="English" onClick={() => setLang('en')}>EN</button>
      <button type="button" className={'strip__lang' + (lang === 'de' ? ' is-on' : '')}
        aria-pressed={lang === 'de'} aria-label="Deutsch" onClick={() => setLang('de')}>DE</button>
    </div>
  )
}
