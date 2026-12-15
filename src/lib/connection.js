import { supabase } from './supabaseClient'
import { withTimeout } from './withTimeout'

// Seen on a real phone behind a VPN (server log, 15 Dec 2026): on a fresh
// connection of the newest kind the request reaches the server and is
// carried out, but the answer never comes back. A read that fails that way
// makes the phone fall back to a connection that works. A write or a login
// that fails that way has already happened on the server, while the app is
// told it has not.
// So a harmless read goes out first. The library sends a read again by
// itself until an answer comes back; only then is the real request sent,
// on a connection that has just been seen to work.

const QUIET_MS = 15000 // after this long without any answer, check before writing
const WAKE_MS = 3500   // room for the first try, the library's pause and a second try

let lastAnswerAt = 0

// Called whenever the server has answered anything at all.
export function heardFromServer() {
  lastAnswerAt = Date.now()
}

/**
 * Sends the harmless read: one id from the kit list. Settles true as soon
 * as the server answers (any answer counts, "not allowed" included, which
 * is what comes back before login), false if none came. Never rejects.
 */
export async function wakeConnection() {
  if (!supabase || !navigator.onLine) return false
  try {
    const { status } = await withTimeout(supabase.from('workbook_kits').select('id').limit(1), WAKE_MS)
    if (status !== 0) {
      heardFromServer()
      return true
    }
  } catch {
    // ran out of time
  }
  return false
}

// The check is skipped while answers have been coming in.
export async function wakeIfQuiet() {
  if (Date.now() - lastAnswerAt > QUIET_MS) await wakeConnection()
}
