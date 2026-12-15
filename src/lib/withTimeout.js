// Copied from TALLY Logbook (src/lib/loadWithFallback.js).
// Airplane mode on an iPhone does not reliably flip navigator.onLine,
// and a Supabase call (a token refresh especially) can hang rather
// than fail. Every such call is given a deadline.

export const ONLINE_TIMEOUT_MS = 4000

/**
 * Settles with the promise, or rejects once ms have passed. The
 * rejection carries name 'TimeoutError' so a caller can tell a
 * deadline from a real failure.
 */
export function withTimeout(promise, ms = ONLINE_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      const err = new Error(`Timed out after ${ms}ms`)
      err.name = 'TimeoutError'
      reject(err)
    }, ms)
    Promise.resolve(promise).then(
      (value) => { if (!settled) { settled = true; clearTimeout(timer); resolve(value) } },
      (error) => { if (!settled) { settled = true; clearTimeout(timer); reject(error) } }
    )
  })
}
