import { useKits } from './KitsContext'
import { useLang } from './lib/i18n'
import { partsOf } from './lib/kitShape'
import { featureTick, roadmapProgress } from './lib/roadmapFormat'
import LangStrip from './components/LangStrip'
import { IconBack } from './components/Icons'
import { PhaseNotes } from './KitView'

// One open roadmap (Step 9): the big features in build order, each with its
// small builds. Ticks and notes work as in a kit and are kept the same way,
// offline included. Ticking is by hand: roadmaps are not linked to kits.
export default function RoadmapView({ kit, onBack, onAbout }) {
  const { t } = useLang()
  const { saved, waiting, notice, load, toggleTick } = useKits()
  const rm = kit.content
  const ticked = new Set(kit.ticks || [])
  const p = roadmapProgress(kit)
  const features = partsOf(rm.features)
  let number = 0
  const two = (n) => String(n).padStart(2, '0')

  return (
    <div className="app">
      <LangStrip onAbout={onAbout} />
      <header className="bar bar--road">
        <button type="button" className="bar__icon bar__icon--lead" onClick={onBack} aria-label={t('back')}><IconBack size={22} /></button>
        <h1 className="bar__title bar__title--kit">{kit.title}</h1>
        <span className="road__ver">v{kit.kit_version}</span>
      </header>
      <main className="body body--road">
        {saved && <p className="note" role="status">{waiting ? t('offlineKitWaiting', { n: waiting }) : t('offlineKit')} <button type="button" className="note__btn" onClick={() => load(true)}>{t('retry')}</button></p>}
        {notice && <p className="note note--red" role="alert">{t(notice)}</p>}
        <section className="rhead" aria-label={kit.title}>
          {rm.goal && <p className="rhead__goal">{rm.goal}</p>}
          <p className="rhead__meta">{[rm.source && t('fromSource', { source: rm.source }), rm.origin].filter(Boolean).join(' · ')}</p>
          <p className="rhead__count">{t('roadCount', { a: p.featuresDone, b: p.features, c: p.buildsDone, d: p.builds })}</p>
        </section>
        {features.map((f, slot) => {
          const optional = !!f.only_if
          if (!optional) number += 1
          const fKey = featureTick(f.key)
          const builds = partsOf(f.builds)
          const counted = builds.filter(b => !b.only_if)
          const done = counted.filter(b => ticked.has(b.key)).length
          const fOn = ticked.has(fKey)
          const label = optional ? t('roadOptional') : two(number)
          return (
            <section key={f.key} className={'rfeat' + (fOn ? ' is-done' : '')} aria-label={f.title}>
              <label className="rfeat__bar">
                <input type="checkbox" className="rbox rbox--feat" checked={fOn} onChange={() => toggleTick(kit.id, fKey)}
                  aria-label={optional ? t('roadOnlyIf', { title: f.title }) : t('roadFeatureAria', { n: label, title: f.title })} />
                <span className="rfeat__no">{label}</span>
                <span className="rfeat__text">
                  <span className="rfeat__title">{f.title}</span>
                  {f.why && <span className="rfeat__why">{f.why}</span>}
                  {counted.length > 0 && <span className="rfeat__count">{t('roadBuilds', { n: done, m: counted.length })}</span>}
                </span>
              </label>
              {builds.map(b => (
                <label key={b.key} className={'rbuild' + (b.only_if ? ' rbuild--opt' : '')}>
                  <input type="checkbox" className="rbox" checked={ticked.has(b.key)} onChange={() => toggleTick(kit.id, b.key)}
                    aria-label={b.key + ' ' + b.title} />
                  <span className="rbuild__key">{b.key}</span>
                  <span className="rbuild__title">{b.only_if ? t('roadOnlyIf', { title: b.title }) : b.title}</span>
                </label>
              ))}
              <div className="rnotes">
                <PhaseNotes kit={kit} phase={f} slot={'r' + slot} off={saved} label={t('roadNotesFor', { n: label })} />
              </div>
            </section>
          )
        })}
      </main>
    </div>
  )
}
