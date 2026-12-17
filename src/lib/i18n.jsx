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
    // t('stepOf', { n: 3, m: 6 }) fills the {n} and {m} marks.
    t: (key, vars) => {
      const text = STRINGS[lang][key] ?? STRINGS.en[key] ?? key
      return vars ? text.replace(/\{(\w+)\}/g, (mark, name) => (name in vars ? String(vars[name]) : mark)) : text
    },
  }), [lang, setLang])

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>
}

// The app's words in one given language, whatever the switch says: read
// aloud uses the kit's own language, so one voice reads it all.
export function wordsIn(lang) {
  const table = STRINGS[lang] || STRINGS.en
  return (key, vars) => {
    const text = table[key] ?? STRINGS.en[key] ?? key
    return vars ? text.replace(/\{(\w+)\}/g, (mark, name) => (name in vars ? String(vars[name]) : mark)) : text
  }
}

export function useLang() {
  return useContext(LangContext)
}
