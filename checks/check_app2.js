// Second walk: the cases the reviewer raised. No server can be reached from here,
// which stands in for "no internet" and for "offline with an expired login".
// Usage: node check_app2.js BASE_URL STORAGE_REF
const { chromium } = require('playwright');
(async () => {
  const [base, ref] = process.argv.slice(2);
  const key = 'sb-' + ref + '-auth-token';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e).slice(0, 200)));

  // A. Sign-in when the server cannot be reached: must NOT say "wrong password".
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.fill('#login-email', 'check@example.com');
  await page.fill('#login-password', 'local-check-only');
  const t0 = Date.now();
  await page.click('.login-card__btn');
  await page.waitForSelector('.login-card__error', { timeout: 20000 });
  console.log('A error text => ' + JSON.stringify(await page.innerText('.login-card__error')) + ' after ' + (Date.now() - t0) + ' ms');
  console.log('A button usable again => ' + (await page.isEnabled('.login-card__btn')));

  // B. Offline with an EXPIRED saved login: app still opens, About shows the address, Lock is instant.
  await page.evaluate((k) => {
    const past = Math.floor(Date.now() / 1000) - 7200;
    localStorage.setItem(k, JSON.stringify({ access_token: 'local-check', refresh_token: 'local-check', token_type: 'bearer', expires_in: 3600, expires_at: past,
      user: { id: '00000000-0000-0000-0000-000000000000', aud: 'authenticated', role: 'authenticated', email: 'you@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }));
  }, key);
  const t1 = Date.now();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.bar__title', { timeout: 15000 });
  console.log('B app opened with expired login after ' + (Date.now() - t1) + ' ms');
  await page.getByRole('button', { name: 'About', exact: true }).click();
  console.log('B About address => ' + JSON.stringify(await page.locator('.arow__value').nth(1).innerText()));
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Lock' }).click();
  console.log('B focus on Cancel => ' + (await page.evaluate(() => document.activeElement && document.activeElement.textContent)));
  await page.keyboard.press('Escape');
  console.log('B Escape closed the check => ' + ((await page.locator('.sheet').count()) === 0));
  await page.getByRole('button', { name: 'Lock' }).click();
  const t2 = Date.now();
  await page.getByRole('button', { name: 'Lock' }).last().click();
  await page.waitForSelector('.login-card', { timeout: 30000 });
  console.log('B Lock took ' + (Date.now() - t2) + ' ms to show sign-in');
  console.log('B saved login removed => ' + ((await page.evaluate((k) => localStorage.getItem(k), key)) === null));
  await page.waitForTimeout(3000);
  console.log('B still on sign-in 3 s later => ' + ((await page.locator('.login-card').count()) === 1));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.login-card', { timeout: 15000 });
  console.log('B after reload: sign-in screen => true');
  console.log('PAGE ERRORS: ' + JSON.stringify(pageErrors));
  await browser.close();
})().catch(e => { console.error('CHECK FAILED', e); process.exit(1); });
