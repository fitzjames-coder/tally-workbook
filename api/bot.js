// The Workbook bot (Step 7): writes a new kit, or answers a question about
// the big step you're on. It calls Claude Haiku with the key kept in Vercel
// (ANTHROPIC_API_KEY), so no key ever reaches the phone.
//
// Only a signed-in owner may use it (brief P6): the phone sends its sign-in
// token, and this route asks the database who that is before it spends any
// AI credit. Strangers who find the address get "Sign in first".
import { BOT_SOURCE, LANGS, LEVELS, formatPrompt } from '../src/lib/aiPrompt.js'

// The shared database's PUBLIC address and key, the same ones the app ships
// with (brief L23). The lock is the owner check below, not these values.
const SUPABASE_URL = 'https://laarwveygjhgdtetputb.supabase.co'
const SUPABASE_KEY = 'sb_publishable_bbHHK39vsNlR7JjsitvNDA_3oS5j9VT'
// The accounts allowed to use the bot (brief L17, P10): yours only for now.
const OWNERS = new Set(['dccbffe3-139d-44e4-a87d-5ac545c44e5f'])

const MODEL = 'claude-haiku-5-5'
// The most a kit may come back as, by level, in tokens. A Detailed kit with
// drawings fits; the cost stays below about a cent.
const KIT_TOKENS = { simple: 6000, concise: 12000, detailed: 24000 }
const ASK_TOKENS = 1200
const MAX_QUESTION = 2000   // characters
const MAX_CONTEXT = 40000   // characters of the big step sent along with a question

async function ownerOf(req) {
  const auth = req.headers?.authorization || ''
  if (!/^Bearer \S+$/.test(auth)) return null
  try {
    const r = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: { apikey: SUPABASE_KEY, Authorization: auth }, signal: AbortSignal.timeout(10000) })
    if (!r.ok) return null
    const user = await r.json()
    return OWNERS.has(user?.id) ? user.id : null
  } catch {
    return null
  }
}

function askPrompt(lang) {
  return [
    'You help someone follow one big step of a step-by-step kit in the TALLY Workbook app.',
    'You get the kit\'s name, what it is for, and the full text of the big step they are on, with their ticks ([x] done, [ ] not yet) and their notes. Then their question.',
    'Answer the question about that step: short, plain and practical, in at most about 150 words. Say it straight; no greeting, no repeating the question.',
    `Answer in ${lang === 'de' ? 'German (as written in Germany)' : 'English'}, unless the question is clearly written in the other language; then answer in the language of the question.`,
    'You never change the kit: don\'t rewrite its steps or say they have been changed. If a step looks wrong, say so plainly and say what you would do instead.',
    'If you aren\'t sure, say so. Never invent menu names, values or file names.',
    'Plain text only. You may use `exact name` for something typed as written, and **strong**. No headings, no tables, no HTML.',
  ].join('\n')
}

async function claude(system, user, maxTokens) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
    signal: AbortSignal.timeout(280000), // inside the route's 300 s
  })
  if (!r.ok) {
    const busy = r.status === 429 || r.status === 529 || r.status >= 500
    const err = new Error('claude ' + r.status)
    err.code = busy ? 'botBusy' : r.status === 401 || r.status === 403 ? 'botKeyRefused' : r.status === 400 ? 'botNoCredit' : 'botFailed'
    // A 400 is also what an empty balance gives; the message says which.
    if (r.status === 400) {
      try { const b = await r.json(); if (!/credit|balance|billing/i.test(b?.error?.message || '')) err.code = 'botFailed' } catch { err.code = 'botFailed' }
    }
    console.error('bot: Claude answered ' + r.status + ' (' + err.code + ')') // the status only, never the key
    throw err
  }
  const body = await r.json()
  const text = (body.content || []).filter(c => c.type === 'text').map(c => c.text).join('')
  return { text, cut: body.stop_reason === 'max_tokens' }
}

const str = (v) => (typeof v === 'string' ? v : '')

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'botFailed' }); return }
  if (!(await ownerOf(req))) { res.status(401).json({ error: 'botSignIn' }); return }
  if (!process.env.ANTHROPIC_API_KEY) { console.error('bot: ANTHROPIC_API_KEY is not set in this deployment'); res.status(503).json({ error: 'botNotSetUp' }); return }
  let b = {}
  try { b = req.body && typeof req.body === 'object' ? req.body : {} } catch { b = {} } // a body that isn't JSON
  const question = str(b.question).trim()
  const lang = LANGS.includes(b.lang) ? b.lang : 'en'
  if (!question) { res.status(400).json({ error: 'botNoQuestion' }); return }
  if (question.length > MAX_QUESTION) { res.status(400).json({ error: 'botTooLong' }); return }
  try {
    if (b.mode === 'kit') {
      const level = LEVELS.includes(b.level) ? b.level : 'concise'
      // The format prompt is the bot's standing instruction; the question is the message.
      const prompt = formatPrompt(level, lang, true)
      const system = prompt.slice(0, prompt.lastIndexOf('MY QUESTION:')).trim()
      const { text, cut } = await claude(system, 'MY QUESTION:\n' + question, KIT_TOKENS[level])
      if (cut) { res.status(502).json({ error: 'botCut' }); return }
      res.status(200).json({ text, source: BOT_SOURCE })
      return
    }
    if (b.mode === 'ask') {
      const context = str(b.context)
      if (!context.trim() || context.length > MAX_CONTEXT) { res.status(400).json({ error: 'botFailed' }); return }
      const { text } = await claude(askPrompt(lang), context + '\n\nMY QUESTION:\n' + question, ASK_TOKENS)
      res.status(200).json({ text: text.trim() })
      return
    }
    res.status(400).json({ error: 'botFailed' })
  } catch (err) {
    res.status(502).json({ error: err?.code || 'botFailed' })
  }
}
