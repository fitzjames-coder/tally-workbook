// Walks the sign-in against a stand-in server whose line behaves like the real phone's did.
// Usage: node check_app5.js BASE_URL
const { chromium } = require('playwright');
(async () => {
  const [base] = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const say = (label, v) => console.log(label + ' => ' + JSON.stringify(v));
  const session = () => ({ access_token: 'local-check', refresh_token: 'local-check', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: '00000000-0000-0000-0000-000000000000', aud: 'authenticated', role: 'authenticated', email: 'you@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } });

  // kind: 'broken' answers are lost until one read has failed | 'deaf' login answers are always lost | 'refuse' wrong password
  async function run(kind) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
    let brokenLine = kind === 'broken'; let tokenPosts = 0; let healthGets = 0;
    await page.route('**/auth/v1/health', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      healthGets++;
      if (brokenLine) { brokenLine = false; return route.abort('connectionreset'); }
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: '{}' });
    });
    await page.route('**/auth/v1/token**', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      tokenPosts++; // the server has logged the user in
      if (brokenLine || kind === 'deaf') return route.abort('connectionreset');
      if (kind === 'refuse') return route.fulfill({ status: 400, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }) });
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(session()) });
    });
    await page.route('**/rest/v1/**', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const check = new URL(route.request().url()).searchParams.get('limit') === '1';
      if (check) healthGets++;
      if (brokenLine) { brokenLine = false; return route.abort('connectionreset'); } // a lost read makes the phone fall back
      // Before login the server refuses the read; that still is an answer.
      return check && tokenPosts === 0
        ? route.fulfill({ status: 401, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ code: '42501', message: 'permission denied for table workbook_kits' }) })
        : route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: '[]' });
    });
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.fill('#login-email', 'you@example.com'); await page.fill('#login-password', 'local-check-only');
    const t0 = Date.now();
    await page.click('.login-card__btn');
    await Promise.race([page.waitForSelector('.bar__title', { timeout: 30000 }), page.waitForSelector('.login-card__error', { timeout: 30000 })]);
    const inApp = await page.locator('.bar__title').count() > 0;
    say(kind, { opened: inApp, message: inApp ? null : await page.innerText('.login-card__error'), afterMs: Date.now() - t0, loginsSent: tokenPosts, checksSent: healthGets, pageErrors: errors });
    await ctx.close();
  }
  await run('broken'); await run('deaf'); await run('refuse');
  await browser.close();
})().catch(e => { console.error('CHECK FAILED', String(e).slice(0, 600)); process.exit(1); });
