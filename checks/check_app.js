// Walks the built Workbook app at phone width and saves a picture of each screen.
// Usage: node check_app.js BASE_URL OUTPUT_DIR STORAGE_REF
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [base, out, ref] = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text().slice(0, 200)); });
  page.on('pageerror', e => problems.push('pageerror: ' + String(e).slice(0, 200)));
  const shot = n => page.screenshot({ path: path.join(out, n + '.png') });
  const overflow = async label => {
    const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (o > 0) problems.push(label + ': sideways overflow ' + o + 'px');
  };
  const say = async (label, sel) => console.log(label + ' => ' + JSON.stringify(await page.locator(sel).first().innerText()));

  // 1. Signed out: the sign-in screen, English then German.
  await page.goto(base, { waitUntil: 'networkidle' });
  await say('sign-in button EN', '.login-card__btn'); await overflow('login en'); await shot('1-login-en');
  await page.getByRole('button', { name: 'Deutsch' }).click();
  await say('sign-in button DE', '.login-card__btn'); await say('foot DE', '.login-page__foot'); await overflow('login de'); await shot('2-login-de');
  await page.reload({ waitUntil: 'networkidle' });
  await say('language kept after reload', '.login-card__btn');
  await page.getByRole('button', { name: 'English' }).click();

  // 2. A stand-in saved login (no real account, no network), to see the signed-in screens.
  await page.evaluate((key) => {
    const far = Math.floor(Date.now() / 1000) + 3600 * 24 * 365;
    localStorage.setItem(key, JSON.stringify({ access_token: 'local-check', refresh_token: 'local-check', token_type: 'bearer', expires_in: 3600, expires_at: far,
      user: { id: '00000000-0000-0000-0000-000000000000', aud: 'authenticated', role: 'authenticated', email: 'you@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }));
  }, 'sb-' + ref + '-auth-token');
  await page.reload({ waitUntil: 'networkidle' });
  await say('home title', '.bar__title'); await say('home card', '.card'); await overflow('home'); await shot('3-home-en');
  await page.getByRole('button', { name: 'About', exact: true }).click();
  await say('about rows', '.body'); await overflow('about'); await shot('4-about-en');
  await page.getByRole('button', { name: 'Deutsch' }).last().click();
  await say('about rows DE', '.body'); await overflow('about de'); await shot('5-about-de');
  await page.getByRole('button', { name: 'Zurück' }).click();
  await say('home card DE', '.card');
  await page.getByRole('button', { name: 'Sperren' }).click();
  await say('lock sheet DE', '.sheet'); await overflow('lock sheet'); await shot('6-lock-de');
  await page.getByRole('button', { name: 'Sperren' }).last().click();
  await page.waitForSelector('.login-card', { timeout: 5000 });
  await say('after lock: back at sign-in', '.login-card__btn');
  const left = await page.evaluate((key) => localStorage.getItem(key), 'sb-' + ref + '-auth-token');
  console.log('saved login removed after lock => ' + (left === null));
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})().catch(e => { console.error('CHECK FAILED', e); process.exit(1); });
