import { supabase } from './supabaseClient'
import { withTimeout } from './withTimeout'

// The phone's side of the Workbook bot (Step 7). The bot itself runs on the
// server (api/bot.js), which holds the AI key and checks who is asking.
// Answers { ok: true, text } or { ok: false, error } where error is a word
// in the app's strings. Nothing is saved here.

const WAIT_MS = 300000 // a Detailed kit can take a minute or two

export async function askBot(body) {
  if (!navigator.onLine) return { ok: false, error: 'botOffline' }
  let token = ''
  try {
    const { data } = await withTimeout(supabase.auth.getSession(), 8000)
    token = data?.session?.access_token || ''
  } catch { token = '' }
  if (!token) return { ok: false, error: 'botSignIn' }
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), WAIT_MS)
  try {
    const r = await fetch('/api/bot', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
      signal: stop.signal,
    })
    let data = null
    try { data = await r.json() } catch { data = null }
    if (r.ok && typeof data?.text === 'string' && data.text.trim()) return { ok: true, text: data.text }
    return { ok: false, error: typeof data?.error === 'string' && data.error.startsWith('bot') ? data.error : 'botFailed' }
  } catch {
    return { ok: false, error: 'botLost' }
  } finally {
    clearTimeout(timer)
  }
}
