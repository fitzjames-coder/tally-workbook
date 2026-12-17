import { useEffect, useRef, useState } from 'react'
import { useLang } from './lib/i18n'
import { canSpeak, speak, pauseSpeaking, resumeSpeaking, stopSpeaking, speakingNow, watchSpeaking } from './lib/speak'
import { IconSpeaker, IconStop, IconPause, IconPlay } from './components/Icons'

// A Listen button (Step 6c): reads one part of the kit aloud with the
// phone's own voice. While it reads, the button is Pause; tapped, it keeps
// the place and becomes Resume, with Stop beside it to end the reading.
// Hidden where the phone has no voice. words() is asked for the text only
// when Listen is tapped.
export default function Listen({ id, words, lang, label }) {
  const { t } = useLang()
  const [now, setNow] = useState(speakingNow)
  const main = useRef(null)
  const stopRef = useRef(null)
  const refocus = useRef(false)
  // Stop goes away when reading ends; if it had focus, focus moves to the
  // main button instead of the top of the page.
  useEffect(() => watchSpeaking((next) => {
    if (stopRef.current && document.activeElement === stopRef.current) refocus.current = true
    setNow(next)
  }), [])
  useEffect(() => {
    if (refocus.current && !stopRef.current) { refocus.current = false; main.current?.focus() }
  })
  if (!canSpeak()) return null
  const mine = now?.id === id ? now : null
  const paused = !!mine?.paused
  function onTap() {
    if (!mine) speak(id, words(), lang)
    else if (paused) resumeSpeaking()
    else pauseSpeaking()
  }
  const what = !mine ? label : paused ? t('listenResumeWhat', { what: label }) : t('listenPauseWhat', { what: label })
  return (
    <span className="listen-row">
      <button ref={main} type="button" className={'listen' + (mine ? ' listen--on' : '')} onClick={onTap} aria-label={what}>
        {!mine ? <IconSpeaker size={16} /> : paused ? <IconPlay size={16} /> : <IconPause size={16} />}{' '}
        {!mine ? t('listen') : paused ? t('listenResume') : t('listenPause')}
      </button>
      {mine && (
        <button ref={stopRef} type="button" className="listen listen--stop" onClick={stopSpeaking} aria-label={t('listenStopWhat', { what: label })}>
          <IconStop size={16} /> {t('listenStop')}
        </button>
      )}
    </span>
  )
}

// Pauses reading when the screen locks or another app comes up, so Resume
// can pick up again; stops it when the kit closes.
export function useStopOnLeave() {
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') pauseSpeaking() }
    document.addEventListener('visibilitychange', onHide)
    return () => { document.removeEventListener('visibilitychange', onHide); stopSpeaking() }
  }, [])
}
