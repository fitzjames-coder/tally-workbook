import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    '[tally-workbook] Supabase env vars missing. ' +
    'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
  )
}

// Where the saved login sits on this device. Named here, and handed to the
// client, so the app and the library always mean the same entry.
function storageKeyFor(url) {
  try { return `sb-${new URL(url).hostname.split('.')[0]}-auth-token` } catch { return null }
}
export const AUTH_STORAGE_KEY = supabaseUrl ? storageKeyFor(supabaseUrl) : null

export const supabase = (supabaseUrl && supabaseAnonKey && AUTH_STORAGE_KEY)
  ? createClient(supabaseUrl, supabaseAnonKey, { auth: { storageKey: AUTH_STORAGE_KEY } })
  : null
