// Walks the kit list at phone width against a stand-in database held in this script.
// Usage: node check_app3.js BASE_URL OUTPUT_DIR STORAGE_REF
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [base, out, ref] = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', e => problems.push('pageerror: ' + String(e).slice(0, 200)));

  // Stand-in database. mode: ok | down (unreachable) | savefail (writes refused) | getfail (reads refused)
  let kits = []; let mode = 'ok'; let nextId = 1; const calls = []; let tickRows = []; const tickPages = []; const aborted = []; let loseNext = 0; let brokenLine = false; const healthCalls = [];
  page.on('requestfailed', r => { if (r.url().includes('/rest/v1/')) aborted.push(r.method() + ' ' + (r.failure() || {}).errorText); });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

  // The harmless read the app sends first. brokenLine: answers are lost until one READ has failed (then the phone falls back).
  await page.route('**/auth/v1/health', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    healthCalls.push(Date.now());
    if (mode === 'down') return route.abort('internetdisconnected');
    if (brokenLine) { brokenLine = false; return route.abort('connectionreset'); }
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: '{}' });
  });
  await page.route('**/rest/v1/**', async route => {
    const req = route.request(); const url = new URL(req.url()); const m = req.method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (mode === 'down') return route.abort('internetdisconnected');
    const table = url.pathname.split('/').pop();
    if (m === 'GET' && table === 'workbook_kits' && url.searchParams.get('limit') === '1') healthCalls.push(Date.now());
    calls.push(m + ' ' + table);
    // loseNext: the server does the write, but its answer never reaches the phone.
    const drop = brokenLine ? (m === 'GET' ? (brokenLine = false, true) : true) : (m !== 'GET' && loseNext > 0 ? (loseNext--, true) : false);
    const json = (status, body) => drop ? route.abort('connectionreset') : route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const wantsRows = (req.headers()['prefer'] || '').includes('return=representation');
    if (mode === 'hangwrite' && m !== 'GET') return; // never answers
    if (mode === 'savefail' && m !== 'GET') return json(500, { message: 'stand-in failure' });
    if (mode === 'getfail' && m === 'GET') return json(401, { message: 'JWT expired', code: 'PGRST301' });
    if (table === 'workbook_notes') return json(200, []);
    if (table === 'workbook_ticks') { const off = +(url.searchParams.get('offset') || 0); const lim = +(url.searchParams.get('limit') || 1000); tickPages.push(off); return json(200, tickRows.slice(off, off + lim)); }
    const idEq = (url.searchParams.get('id') || '').replace('eq.', '');
    if (m === 'GET' && idEq) { const k = kits.find(x => x.id === idEq); return k ? json(200, k) : json(406, { code: 'PGRST116', message: 'no rows' }); }
    if (m === 'GET') return json(200, kits);
    if (m === 'POST') { const row = { id: 'kit-' + nextId++, list: 'active', updated_at: new Date().toISOString(), ...JSON.parse(req.postData()) }; if (!kits.some(k => k.id === row.id)) kits.unshift(row); return json(201, row); }
    if (m === 'PATCH') {
      const k = kits.find(x => x.id === idEq);
      if (!k) return json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: 'The result contains 0 rows' });
      Object.assign(k, JSON.parse(req.postData())); return json(200, { id: k.id });
    }
    if (m === 'DELETE') { kits = kits.filter(x => x.id !== idEq); return wantsRows ? json(200, []) : (drop ? route.abort('connectionreset') : route.fulfill({ status: 204, headers: cors })); }
    return json(400, {});
  });

  const shot = n => page.screenshot({ path: path.join(out, n + '.png') });
  const tabs = async () => (await page.locator('.tab').allInnerTexts()).join(' | ');
  const tab = name => page.locator('.tab', { hasText: name });
  const act = name => page.locator('.act', { hasText: name });
  const overflow = async label => {
    const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (o > 0) problems.push(label + ': sideways overflow ' + o + 'px');
    const cut = await page.evaluate(() => [...document.querySelectorAll('.bar *, .kit *, .tab, .note, .sheet *')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5); }).map(el => el.className || el.tagName).slice(0, 4));
    if (cut.length) problems.push(label + ': off the screen edge ' + JSON.stringify(cut));
  };
  const say = (label, v) => console.log(label + ' => ' + JSON.stringify(v));
  const seed = key => page.evaluate((k) => {
    const far = Math.floor(Date.now() / 1000) + 3600 * 24 * 365;
    localStorage.setItem('workbook-lang', 'en');
    localStorage.setItem(k, JSON.stringify({ access_token: 'local-check', refresh_token: 'local-check', token_type: 'bearer', expires_in: 3600, expires_at: far,
      user: { id: '00000000-0000-0000-0000-000000000000', aud: 'authenticated', role: 'authenticated', email: 'you@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }));
  }, key);

  await page.goto(base, { waitUntil: 'networkidle' });
  await seed('sb-' + ref + '-auth-token');
  await page.reload({ waitUntil: 'networkidle' });

  say('1 empty list', await page.innerText('.card')); say('1 tabs', await tabs()); await overflow('empty'); await shot('c1-empty');
  await page.getByRole('button', { name: 'New kit' }).click();
  say('2 new-kit screen', await page.innerText('.body')); await shot('c2-new-screen');
  loseNext = 1; // the answer to the very first write is lost on the way back
  await page.locator('.way__file').setInputFiles(require('path').join(__dirname, 'sample.kit.json')); await page.locator('.found').getByRole('button', { name: 'Import kit' }).click();
  await page.waitForSelector('.kit');
  say('3 added with its answer lost: cards, rows on server, red notices', [await page.locator('.kit').count(), kits.length, await page.locator('.note--red').count()]);
  say('3 card', await page.innerText('.kit')); say('3 tabs', await tabs()); await overflow('list 390'); await shot('c3-list');
  await page.getByRole('button', { name: 'New kit' }).click();
  say('3b screen when sample exists', await page.innerText('.body')); await page.getByRole('button', { name: 'Back' }).click();

  tickRows = Array.from({ length: 1000 }, (_, i) => ({ kit_id: 'another-kit', step_key: 'k' + i })).concat(['1a', '1b', 'cp1'].map(k => ({ kit_id: kits[0].id, step_key: k })));
  tickPages.length = 0;
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  say('3c with 1003 ticks on the server: card', await page.innerText('.kit')); say('3c tick pages asked for (offsets)', tickPages);
  say('3c version pill is amber once started', await page.locator('.pill').evaluate(el => el.className));
  say('3c bar label', await page.locator('.kit__bar').getAttribute('aria-label'));
  tickRows = []; await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');

  loseNext = 1;
  await act('Pin').click(); await page.waitForSelector('.hint');
  say('4 Pin with its answer lost: red notices', await page.locator('.note--red').count());
  say('4 after Pin: tabs', await tabs()); say('4 active list', await page.innerText('.hint'));
  await tab('Pinned').click();
  say('4 pinned card actions', await page.locator('.kit__acts').innerText());
  say('4 pressed tab', await page.locator('.tab[aria-pressed="true"]').innerText());
  await act('Archive').click(); await page.waitForSelector('.hint');
  say('5 after Archive: tabs', await tabs());
  await tab('Archived').click();
  say('5 archived card actions', await page.locator('.kit__acts').innerText());
  await act('Restore').click(); await page.waitForSelector('.hint');
  say('6 after Restore: tabs', await tabs());
  await tab('Active').click();

  // German, and the narrowest phone, in all three lists.
  await page.getByRole('button', { name: 'Deutsch' }).click();
  say('7 German card', await page.innerText('.kit')); say('7 German tabs', await tabs()); await overflow('de 390 active'); await shot('c7-list-de');
  await page.setViewportSize({ width: 320, height: 700 });
  await overflow('de 320 active'); await shot('c7-de-320-active');
  say('7 action row height at 320 (one line is about 44)', await page.locator('.kit__acts').evaluate(el => Math.round(el.getBoundingClientRect().height)));
  await act('Anpinnen').click(); await tab('Angepinnt').click(); await page.waitForSelector('.kit');
  await overflow('de 320 pinned'); await shot('c7-de-320-pinned');
  await act('Archivieren').click(); await tab('Archiviert').click(); await page.waitForSelector('.kit');
  await overflow('de 320 archived'); await shot('c7-de-320-archived');
  await act('Wiederherstellen').click(); await tab('Aktiv').click(); await page.waitForSelector('.kit');
  await act('Löschen').click();
  say('8 delete check', await page.innerText('.sheet')); await overflow('de 320 delete check'); await shot('c8-delete-de-320');
  say('8 focus', await page.evaluate(() => document.activeElement.textContent));
  await page.keyboard.press('Escape');
  say('8 after Escape: check gone, kits shown', [await page.locator('.sheet').count(), await page.locator('.kit').count()]);
  await page.getByRole('button', { name: 'Neues Kit' }).click(); await overflow('de 320 new-kit screen'); await page.getByRole('button', { name: 'Zurück' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'English' }).click();

  // A write the server refuses.
  mode = 'savefail';
  await act('Pin').click(); await page.waitForSelector('.note--red');
  say('9 save refused: notice', await page.innerText('.note--red')); say('9 tabs unchanged', await tabs());
  say('9 actions usable again', !(await act('Pin').isDisabled()));
  mode = 'ok';

  // A write the server never answers: gives up after the deadline and cancels the request.
  mode = 'hangwrite'; aborted.length = 0;
  let t0 = Date.now();
  await act('Pin').click(); await page.waitForSelector('.note--red', { timeout: 45000 });
  say('9b write never answered: notice after ms', Date.now() - t0); await page.waitForTimeout(300);
  say('9b request cancelled', aborted); say('9b tabs unchanged', await tabs());
  mode = 'ok';

  // The connection drops while the list is open, then a tap.
  mode = 'down';
  await act('Pin').click(); await page.waitForSelector('.note:not(.note--red)', { timeout: 40000 });
  say('10 connection lost on tap: notes', await page.locator('.note').allInnerTexts()); say('10 tabs unchanged', await tabs());
  say('10 actions switched off', await act('Pin').isDisabled()); await shot('c10-lost');
  mode = 'ok';
  await page.getByRole('button', { name: 'Try again' }).click(); await page.waitForSelector('.note', { state: 'detached', timeout: 15000 });
  say('10 after Try again: notes gone, actions on', !(await act('Pin').isDisabled()));
  mode = 'down';

  // Opening the app with no connection.
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.note', { timeout: 15000 });
  say('11 opened with no connection: note', await page.innerText('.note')); say('11 kits shown from device', await page.locator('.kit').count());
  say('11 actions switched off', await page.locator('.act').first().isDisabled());
  await page.getByRole('button', { name: 'New kit' }).click();
  say('11 new-kit screen offline', [await page.innerText('.body'), await page.getByRole('button', { name: 'Paste' }).isDisabled(), await page.getByRole('button', { name: 'Add sample kit' }).count()]); await page.getByRole('button', { name: 'Back' }).click();
  mode = 'ok';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForSelector('.note', { state: 'detached', timeout: 15000 });
  say('11 connection back, nothing tapped: note gone, actions on', !(await page.locator('.act').first().isDisabled()));

  // The server answers but refuses the read: the saved copy must not be passed off as "no connection".
  mode = 'getfail';
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.card', { timeout: 15000 });
  say('12 read refused: card', await page.innerText('.card')); say('12 kits shown', await page.locator('.kit').count());
  mode = 'ok';
  await page.getByRole('button', { name: 'Try again' }).click(); await page.waitForSelector('.kit');
  say('12 after Try again: kits shown', await page.locator('.kit').count());

  // A saved copy that belongs to another account is never shown.
  await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('workbook-kits-cache')); c.owner = 'someone-else'; localStorage.setItem('workbook-kits-cache', JSON.stringify(c)); });
  mode = 'down';
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.card', { timeout: 15000 });
  say('13 other account\'s saved copy: card', await page.innerText('.card')); say('13 kits shown', await page.locator('.kit').count());
  mode = 'ok';
  await page.getByRole('button', { name: 'Try again' }).click(); await page.waitForSelector('.kit');

  // The kit vanished on the server (deleted on another device), then a move, then a delete.
  const keep = kits; kits = [];
  await act('Pin').click(); await page.waitForSelector('.note--red');
  say('14 move of a vanished kit: notice', await page.innerText('.note--red')); say('14 list after re-read', await page.innerText('.card'));
  kits = keep; await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  kits = [];
  await act('Delete').click(); await page.locator('.sheet .btn--red').click(); await page.waitForSelector('.card');
  say('15 delete of a vanished kit: red notices', await page.locator('.note--red').count()); say('15 list', await page.innerText('.card'));

  // Ordinary delete, with Cancel first.
  await page.getByRole('button', { name: 'New kit' }).click(); await page.locator('.way__file').setInputFiles(require('path').join(__dirname, 'sample.kit.json')); await page.locator('.found').getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.kit');
  await act('Delete').click(); await page.getByRole('button', { name: 'Cancel' }).click();
  say('16 after Cancel: kits shown, rows on server', [await page.locator('.kit').count(), kits.length]);
  await act('Delete').click(); await page.locator('.sheet .btn--red').click(); await page.waitForSelector('.card');
  say('16 after Delete', await page.innerText('.card')); say('16 tabs', await tabs()); say('16 rows on server', kits.length);

  // Lock removes the saved copy.
  await page.getByRole('button', { name: 'Lock' }).click(); await page.locator('.sheet .btn--amber').click(); await page.waitForSelector('.login-card');
  say('17 after Lock: saved list on device', await page.evaluate(() => localStorage.getItem('workbook-kits-cache')));

  say('calls', [...new Set(calls)].join(', '));
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})().catch(e => { console.error('CHECK FAILED', String(e).slice(0, 700)); process.exit(1); });
