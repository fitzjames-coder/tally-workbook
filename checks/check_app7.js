// Walks the status colours and the sort button on the kit list against a stand-in database.
// Usage: node check_app7.js BASE_URL OUTPUT_DIR STORAGE_REF
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [base, out, ref] = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', e => problems.push('pageerror: ' + String(e).slice(0, 200)));

  // Stand-in database. mode: ok | down (unreachable) | savefail (writes refused)
  let kits = [], ticks = [], notes = []; let mode = 'ok'; let nextId = 1; const calls = []; let noteDelay = 0; let noteFailNext = 0; let loseNext = 0; let brokenLine = false; const healthCalls = []; const callLog = []; const t00 = Date.now();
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
    if (m === 'GET' && table === 'workbook_kits' && url.searchParams.get('limit') === '1') healthCalls.push(Date.now()); calls.push(m + ' ' + table);
    // loseNext: the server does the write, but its answer never reaches the phone.
    const wasBroken = brokenLine;
    const drop = brokenLine ? (m === 'GET' ? (brokenLine = false, true) : true) : (m !== 'GET' && loseNext > 0 ? (loseNext--, true) : false);
    callLog.push([Date.now() - t00, m, url.pathname.split('/').pop(), drop ? 'answer lost' : 'answered', wasBroken ? 'line broken' : 'line ok'].join(' | '));
    const json = (status, body) => drop ? route.abort('connectionreset') : route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const empty = status => drop ? route.abort('connectionreset') : route.fulfill({ status, headers: cors });
    const eq = name => (url.searchParams.get(name) || '').replace('eq.', '');
    const page_ = rows => { const off = +(url.searchParams.get('offset') || 0); const lim = +(url.searchParams.get('limit') || 1000); return rows.slice(off, off + lim); };
    const body = () => { const b = JSON.parse(req.postData()); return Array.isArray(b) ? b[0] : b; };
    if (mode === 'savefail' && m !== 'GET') return json(500, { message: 'stand-in failure' });
    if (table === 'workbook_kits') {
      if (m === 'GET' && eq('id')) { const k = kits.find(x => x.id === eq('id')); return k ? json(200, k) : json(406, { code: 'PGRST116', message: 'no rows' }); }
      if (m === 'GET') return json(200, kits);
      if (m === 'POST') { const row = { id: 'kit-' + nextId++, list: 'active', updated_at: new Date().toISOString(), ...body() }; if (!kits.some(k => k.id === row.id)) kits.unshift(row); return json(201, row); }
      if (m === 'PATCH') { const k = kits.find(x => x.id === eq('id')); if (!k) return json(406, { code: 'PGRST116', message: 'no rows' }); Object.assign(k, body()); return json(200, { id: k.id }); }
      if (m === 'DELETE') { const id = eq('id'); kits = kits.filter(x => x.id !== id); ticks = ticks.filter(x => x.kit_id !== id); notes = notes.filter(x => x.kit_id !== id); return empty(204); }
    }
    if (table === 'workbook_ticks') {
      if (m === 'GET') return json(200, page_(ticks));
      if (m === 'POST') { const b = body(); if (!kits.some(k => k.id === b.kit_id)) return json(403, { code: '42501', message: 'row-level security' }); if (!ticks.some(x => x.kit_id === b.kit_id && x.step_key === b.step_key)) ticks.push({ kit_id: b.kit_id, step_key: b.step_key }); return empty(201); }
      if (m === 'DELETE') { const k = eq('kit_id'), sk = eq('step_key'); ticks = ticks.filter(x => !(x.kit_id === k && x.step_key === sk)); return empty(204); }
    }
    if (table === 'workbook_notes') {
      if (m === 'GET') return json(200, page_(notes));
      if (m === 'POST' && noteDelay) await new Promise(r => setTimeout(r, noteDelay));
      if (m === 'POST' && noteFailNext > 0) { noteFailNext--; return json(500, { message: 'stand-in failure' }); }
      if (m === 'POST') { const b = body(); const old = notes.find(x => x.kit_id === b.kit_id && x.phase_key === b.phase_key); if (old) old.body = b.body; else notes.push({ kit_id: b.kit_id, phase_key: b.phase_key, body: b.body }); return empty(201); }
    }
    return json(400, { message: 'stand-in: not handled ' + m + ' ' + table });
  });

  const shot = (n, full) => page.screenshot({ path: path.join(out, n + '.png'), fullPage: !!full });
  const overflow = async label => {
    const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (o > 0) problems.push(label + ': sideways overflow ' + o + 'px');
    const cut = await page.evaluate(() => [...document.querySelectorAll('.bar *, .phase *, .note, .kit *, .way *, .khead *, .found *, .sources *')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5); }).map(el => String(el.className || el.tagName)).slice(0, 4));
    if (cut.length) problems.push(label + ': off the screen edge ' + JSON.stringify(cut));
  };
  const say = (label, v) => console.log(label + ' => ' + JSON.stringify(v));
  const row = text => page.locator('.step__row', { hasText: text });
  const box = n => page.locator('#phase-' + n + ' .notes__box');
  const state = n => page.locator('#phase-' + n + ' .notes__state');
  const count = n => page.locator('#phase-' + n + ' .phase__count').innerText();
  const open = async () => { await page.locator('.kit__open').click(); await page.waitForSelector('.phase'); };
  const back = async () => { await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs'); };
  const sorted = a => [...a].sort();

  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate((k) => {
    const far = Math.floor(Date.now() / 1000) + 3600 * 24 * 365;
    localStorage.setItem('workbook-lang', 'en');
    localStorage.setItem(k, JSON.stringify({ access_token: 'local-check', refresh_token: 'local-check', token_type: 'bearer', expires_in: 3600, expires_at: far,
      user: { id: '00000000-0000-0000-0000-000000000000', aud: 'authenticated', role: 'authenticated', email: 'you@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }));
  }, 'sb-' + ref + '-auth-token');
  await page.reload({ waitUntil: 'networkidle' });

  const kit = (id, title, when, extra = {}) => ({ id, title, kit_version: '1.0', source: 'Claude Chat', language: 'en', list: 'active', updated_at: when,
    content: { format: 'tally-kit', format_version: 1, id: id + '-code', title, version: '1.0', language: 'en',
      phases: [{ key: '1', title: 'Only step', steps: [{ key: id + 'a', text: 'First line of ' + title }, { key: id + 'b', text: 'Second line' }, { key: id + 'x', only_if: 'needed', text: 'Extra line' }], checkpoint: { key: id + 'cp', text: 'Checked' } }] }, ...extra });
  const titles = () => page.locator('.kit__title').allInnerTexts();
  const edges = () => page.locator('.kit').evaluateAll(els => els.map(el => { const s = getComputedStyle(el); return el.querySelector('.kit__title').textContent + ': ' + [...el.classList].filter(c => c.startsWith('kit--')).join() + ' ' + s.borderLeftColor + ' ' + s.borderLeftWidth + ' / top ' + s.borderTopColor + ' ' + s.borderTopWidth; }));
  const sortBtn = () => page.locator('.sort');
  const card = title => page.locator('.kit', { hasText: title });

  // 1 no kits: no sort button
  await page.waitForSelector('.card');
  say('1 empty list: sort buttons, card', [await sortBtn().count(), await page.innerText('.card')]);

  // Three kits, newest change first: Bravo (under way), Charlie (done), Alpha (not started)
  kits.push(kit('b', 'Bravo kit', '2026-12-16T12:00:00Z'), kit('c', 'Charlie kit', '2026-12-15T12:00:00Z'), kit('a', 'Alpha kit', '2026-12-14T12:00:00Z'));
  ticks.push({ kit_id: 'b', step_key: 'ba' }, { kit_id: 'c', step_key: 'ca' }, { kit_id: 'c', step_key: 'cb' }, { kit_id: 'c', step_key: 'ccp' }, { kit_id: 'a', step_key: 'ax' });
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  say('2 sort button', [await sortBtn().innerText(), await sortBtn().getAttribute('aria-label')]); say('2 order', await titles());
  say('2 edges', await edges()); say('2 status words', await page.locator('.kit__meta').allInnerTexts());
  await overflow('list 390'); await shot('s2-list');

  // 3 the button steps through the three orders
  await sortBtn().click(); say('3 after one tap', [await sortBtn().innerText(), await titles()]);
  await shot('s3-least');
  await sortBtn().click(); say('3 after two taps', [await sortBtn().innerText(), await titles()]);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  say('4 after closing and opening the app', [await sortBtn().innerText(), await titles(), await page.evaluate(() => localStorage.getItem('workbook-sort'))]);
  await sortBtn().click(); say('4 third tap is back to', [await sortBtn().innerText(), await titles()]);

  // 5 a tick changes the colour, and the order follows
  await sortBtn().click(); await sortBtn().click(); // most done first
  await card('Alpha kit').locator('.kit__open').click(); await page.waitForSelector('.phase');
  await page.locator('.step__row', { hasText: 'First line of Alpha kit' }).click(); await page.waitForTimeout(250);
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  say('5 Alpha after one counted tick', (await edges()).filter(x => x.startsWith('Alpha'))); say('5 order, most done first, Alpha and Bravo equally far', await titles());
  await card('Alpha kit').locator('.kit__open').click(); await page.waitForSelector('.phase');
  await page.locator('.step__row', { hasText: 'Second line' }).click(); await page.locator('.band--green').click(); await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  say('5 Alpha with every counted line ticked, its only-if line too', (await edges()).filter(x => x.startsWith('Alpha'))); say('5 order', await titles());

  // 6 the other lists
  await card('Bravo kit').getByRole('button', { name: 'Pin' }).click(); await page.waitForTimeout(300);
  say('6 Active after pinning Bravo', await titles()); await page.getByRole('button', { name: /Pinned/ }).click();
  say('6 Pinned: order, sort button, edge', [await titles(), await sortBtn().innerText(), await edges()]);
  await page.getByRole('button', { name: /Archived/ }).click(); say('6 Archived, empty: sort button still there, hint', [await sortBtn().count(), await page.innerText('.hint')]);
  await page.getByRole('button', { name: /Active/ }).click();

  // 7 German and the narrow phone
  await page.getByRole('button', { name: 'Deutsch' }).click();
  const de = []; for (let i = 0; i < 3; i++) { de.push(await sortBtn().innerText()); await sortBtn().click(); }
  say('7 German labels', de); say('7 German aria', await sortBtn().getAttribute('aria-label'));
  await sortBtn().click(); await sortBtn().click(); say('7 label measured at 320', await sortBtn().innerText()); // the longest German label
  await page.setViewportSize({ width: 320, height: 700 }); await overflow('list de 320');
  say('7 at 320: button width, row width', await page.evaluate(() => [Math.round(document.querySelector('.sort').getBoundingClientRect().width), Math.round(document.querySelector('.sortrow').getBoundingClientRect().width)]));
  await shot('s7-de-320', true); await page.setViewportSize({ width: 390, height: 844 }); await page.getByRole('button', { name: 'English' }).click();

  // 8 with no connection the saved list keeps its colours and can still be sorted
  mode = 'down'; await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.kit', { timeout: 15000 });
  say('8 offline: note, edges, sort button works', [await page.innerText('.note'), (await edges()).map(x => x.split(' rgb')[0]), await sortBtn().innerText()]);
  const beforeTap = await titles(); await sortBtn().click(); say('8 offline after a tap', [await sortBtn().innerText(), beforeTap, await titles()]);
  mode = 'ok';

  // 9 a phone that blocks storage: the choice still holds while the app stays open
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForSelector('.note', { state: 'detached', timeout: 15000 });
  await page.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'workbook-sort') throw new Error('blocked'); return real.call(this, k, v); }; const get = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { if (k === 'workbook-sort') throw new Error('blocked'); return get.call(this, k); }; });
  const was = await sortBtn().innerText(); await sortBtn().click(); const now = await sortBtn().innerText();
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase'); await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  say('9 storage blocked: before, after a tap, after opening a kit and coming back', [was, now, await sortBtn().innerText()]);
  say('9 name read aloud starts with the words on the button', (await sortBtn().getAttribute('aria-label')).startsWith(await sortBtn().innerText()));

  say('calls', [...new Set(calls)].join(', '));
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
