import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { LANGS, STRINGS } from './strings'

const STORE_KEY = 'workbook-lang'
const LangContext = createContext(null)

// First visit: follow the phone's own language. After that: the last choice.
function firstLang() {
  try {
    const saved = localStorage.getItem(STORE_KEY)
    if (LANGS.includes(saved)) return saved
  } catch { /* storage blocked */ }
  const phone = (typeof navigator !== 'undefined' && navigator.language) || 'en'
  return phone.toLowerCase().startsWith('de') ? 'de' : 'en'
}

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(firstLang)

  const setLang = useCallback((next) => {
    if (!LANGS.includes(next)) return
    setLangState(next)
    try { localStorage.setItem(STORE_KEY, next) } catch { /* storage blocked */ }
  }, [])

  useEffect(() => { document.documentElement.lang = lang }, [lang])

  const value = useMemo(() => ({
    lang,
    setLang,
    t: (key) => STRINGS[lang][key] ?? STRINGS.en[key] ?? key,
  }), [lang, setLang])

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>
}

export function useLang() {
  return useContext(LangContext)
}
