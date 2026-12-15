import { AUTH_STORAGE_KEY } from './supabaseClient'

// The saved login on this device, read straight from storage so it is
// there even when the library cannot answer (offline, expired token).

function readStoredLogin() {
  try {
    const raw = AUTH_STORAGE_KEY && localStorage.getItem(AUTH_STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

export function hasStoredLogin() {
  return readStoredLogin() !== null
}

export function storedEmail() {
  return readStoredLogin()?.user?.email || ''
}

// The id of the account whose login is saved here; '' when there is none.
export function storedUserId() {
  return readStoredLogin()?.user?.id || ''
}

export function clearStoredLogin() {
  try { if (AUTH_STORAGE_KEY) localStorage.removeItem(AUTH_STORAGE_KEY) } catch { /* storage blocked */ }
}
