import { useEffect, useState } from 'react'
import { useLang } from './lib/i18n'
import { canSpeak, speak, stopSpeaking } from './lib/speak'
import { IconSpeaker, IconStop } from './components/Icons'

// A Listen button (Step 6c): reads one part of the kit aloud with the
// phone's own voice; tap again to stop. Hidden where the phone has no voice.
// words() is asked for the text only when tapped.
let listeners = new Set() // every button hears which part is speaking
let speaking = null
function setSpeaking(id) { speaking = id; for (const l of listeners) l(id) }

export default function Listen({ id, words, lang, label }) {
  const { t } = useLang()
  const [now, setNow] = useState(speaking)
  useEffect(() => {
    listeners.add(setNow)
    return () => { listeners.delete(setNow) }
  }, [])
  if (!canSpeak()) return null
  const on = now === id
  function onTap() {
    if (on) { stopSpeaking(); return }
    setSpeaking(id)
    speak(id, words(), lang, (done) => { if (speaking === done) setSpeaking(null) })
  }
  return (
    <button type="button" className={'listen' + (on ? ' listen--on' : '')} onClick={onTap} aria-pressed={on}
      aria-label={on ? t('listenStop') : label}>
      {on ? <IconStop size={16} /> : <IconSpeaker size={16} />} {on ? t('listenStop') : t('listen')}
    </button>
  )
}

// Stops reading when the kit closes.
export function useStopOnLeave() {
  useEffect(() => () => stopSpeaking(), [])
}
