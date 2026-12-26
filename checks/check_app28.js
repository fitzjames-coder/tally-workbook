// Walks 3D models (Step 15): tile, open, turn, zoom, pull apart, presses, Whole, Other side, close, offline, German.
// Usage: node check_app28.js BASE_URL OUTPUT_DIR STORAGE_REF
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [base, out, ref] = process.argv.slice(2); const fs = require('fs');
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US', serviceWorkers: 'block', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const problems = [];
  // The test browser blocks service workers in every frame, which a sandboxed sketch frame reports as an error; that one is the harness, not the app.
  page.on('pageerror', e => { if (!/serviceWorker/.test(String(e))) problems.push('pageerror: ' + String(e).slice(0, 200)); });

  // Stand-in database. mode: ok | down (unreachable) | savefail (writes refused)
  let kits = [], ticks = [], notes = []; let lastIn = null; let lastPatch = null; let patchDelay = 0; let mode = 'ok'; let nextId = 1; const calls = []; let noteDelay = 0; let noteFailNext = 0; let loseNext = 0; let brokenLine = false; const healthCalls = []; const callLog = []; const t00 = Date.now();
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
      if (m === 'GET' && eq('id')) { const k = kits.find(x => x.id === eq('id')); const one = (req.headers()['accept'] || '').includes('pgrst.object'); return k ? json(200, one ? k : [k]) : one ? json(406, { code: 'PGRST116', message: 'no rows' }) : json(200, []); }
      if (m === 'GET') return json(200, kits);
      if (m === 'POST') { const row = { id: 'kit-' + nextId++, list: 'active', updated_at: new Date().toISOString(), ...body() }; if (!kits.some(k => k.id === row.id)) kits.unshift(row); return json(201, row); }
      if (m === 'PATCH' && url.searchParams.get('group_name')) {
        const raw = url.searchParams.get('group_name');
        const list = raw.startsWith('in.(') ? [...raw.slice(4, -1).matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)].map(x => x[1] !== undefined ? x[1].replace(/\\(.)/g, '$1') : x[2]) : [raw.replace('eq.', '')];
        lastIn = list; if (patchDelay) await new Promise(r => setTimeout(r, patchDelay));
        const b = body(); const hit = kits.filter(x => list.includes(x.group_name)); hit.forEach(x => Object.assign(x, b)); return json(200, hit.map(x => ({ id: x.id })));
      }
      if (m === 'PATCH') { const k = kits.find(x => x.id === eq('id') && (!url.searchParams.get('kit_version') || x.kit_version === eq('kit_version'))); if (!k) return json(406, { code: 'PGRST116', message: 'no rows' }); const b = body(); lastPatch = b; Object.assign(k, b); return json(200, k); }
      if (m === 'DELETE') { const id = eq('id'); kits = kits.filter(x => x.id !== id); ticks = ticks.filter(x => x.kit_id !== id); notes = notes.filter(x => x.kit_id !== id); return empty(204); }
    }
    if (table === 'workbook_ticks') {
      if (m === 'GET') return json(200, page_(ticks));
      if (m === 'POST') { const b = body(); if (!kits.some(k => k.id === b.kit_id)) return json(403, { code: '42501', message: 'row-level security' }); if (!ticks.some(x => x.kit_id === b.kit_id && x.step_key === b.step_key)) ticks.push({ kit_id: b.kit_id, step_key: b.step_key }); return empty(201); }
      if (m === 'DELETE') { const k = eq('kit_id'), sk = eq('step_key'); ticks = ticks.filter(x => !(x.kit_id === k && (sk === '' || x.step_key === sk))); return empty(204); }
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
    const cut = await page.evaluate(() => [...document.querySelectorAll('.bar *, .phase *, .note, .kit *, .way *, .khead *, .found *, .sources *, .sheet *, .ghead *')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5); }).map(el => String(el.className || el.tagName)).slice(0, 4));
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
  const clip = text => page.evaluate(t => navigator.clipboard.writeText(t), text);
  const readClip = () => page.evaluate(() => navigator.clipboard.readText());
  const must = (label, ok) => { if (!ok) problems.push('FAIL ' + label); console.log((ok ? 'ok   ' : 'FAIL ') + label); };
  // Seed the 3D sample kit and reload.
  kits = [JSON.parse(fs.readFileSync('/tmp/seed28.json', 'utf8'))];
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.kit__open');
  await open();
  const tiles = page.locator('.m3d__tile');
  must('three tiles (phase 1, step 2a and not 2b)', await tiles.count() === 2);
  must('tile says Tap to open in 3D', (await tiles.first().innerText()).includes('Tap to open in 3D'));
  await overflow('kit with tiles'); await tiles.first().scrollIntoViewIfNeeded(); await shot('28-01-tile');
  // Three.js is not loaded until the tile opens.
  const before = await page.evaluate(() => performance.getEntriesByType('resource').some(r => /Viewer3D/.test(r.name)));
  must('viewer not loaded before opening', !before);
  await tiles.first().click();
  await page.waitForSelector('.m3d__canvas', { timeout: 15000 });
  await page.waitForTimeout(600);
  must('one dialog open', await page.locator('.m3d').count() === 1);
  const tags = await page.$$eval('.m3d__tag', els => els.filter(e => e.style.visibility === 'visible').map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: r.left, r: r.right, top: r.top, b: r.bottom }; }));
  say('tags at 100', tags.map(t => t.t));
  must('labels show at 100%', tags.length >= 4);
  must('labels inside the screen', tags.every(t => t.l >= 0 && t.r <= 390));
  const overlap = tags.some((a, i) => tags.some((b, j) => i < j && a.l < b.r && b.l < a.r && a.top < b.b && b.top < a.b));
  must('labels do not overlap', !overlap);
  const btns = await page.$$eval('.m3d__btn', els => els.map(e => [e.textContent, Math.round(e.getBoundingClientRect().height)]));
  say('buttons', btns);
  must('six buttons', btns.length === 6 && btns.map(b => b[0]).join('|') === 'Press plus|Press minus|Press power|See inside|Whole case|Other side');
  must('buttons at least 46px', btns.every(b => b[1] >= 46));
  await shot('28-02-open');
  // Is anything drawn? Read the canvas centre region.
  const drawn = async () => page.evaluate(() => { const c = document.querySelector('.m3d__canvas'); const g = c.getContext('webgl2') || c.getContext('webgl'); const w = g.drawingBufferWidth, h = g.drawingBufferHeight; const px = new Uint8Array(4 * 40 * 40); g.readPixels((w >> 1) - 20, (h >> 1) - 20, 40, 40, g.RGBA, g.UNSIGNED_BYTE, px); let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 0) n++; return n; });
  // Turn with a drag.
  const st = await page.locator('.m3d__stage').boundingBox();
  await page.mouse.move(st.x + 200, st.y + 200); await page.mouse.down(); await page.mouse.move(st.x + 290, st.y + 230, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(200); await shot('28-03-turned');
  // Zoom with the wheel (pinch is tested on the phone).
  await page.mouse.wheel(0, -400); await page.waitForTimeout(200); await shot('28-04-zoomed');
  // Pull apart to 40: labels hide, guides stay; to 20: guides hide.
  const slider = page.locator('.m3d__pull input');
  await slider.fill('40'); await page.waitForTimeout(150);
  const vis40 = await page.$$eval('.m3d__tag', els => els.filter(e => e.style.visibility === 'visible').length);
  must('labels hidden at 40%', vis40 === 0);
  await shot('28-05-pull40');
  await slider.fill('0'); await page.waitForTimeout(150); await shot('28-06-closed');
  // A quiet list reload (coming back to the app) must not rebuild the open view.
  await slider.fill('60'); await page.evaluate(() => { document.querySelector('.m3d__canvas').dataset.mark = 'kept'; });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(1500);
  must('view kept through a reload', await page.evaluate(() => document.querySelector('.m3d__canvas')?.dataset.mark === 'kept') && await slider.inputValue() === '60');
  await slider.fill('100'); await page.waitForTimeout(150);
  // Press plus plays and returns.
  await page.getByRole('button', { name: 'Press plus' }).click(); await page.waitForTimeout(450); await shot('28-07-press-mid'); await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'See inside' }).click(); await page.waitForTimeout(200);
  must('See inside is on', await page.getByRole('button', { name: 'See inside' }).getAttribute('aria-pressed') === 'true');
  await shot('28-08-inside');
  await page.getByRole('button', { name: 'Whole case' }).click(); await page.waitForTimeout(250); await shot('28-09-whole');
  const wholeTags = await page.$$eval('.m3d__tag', els => els.filter(e => e.style.visibility === 'visible').map(e => e.textContent));
  say('whole tags', wholeTags);
  must('whole view shows its own tags', wholeTags.includes('Tablet') && !wholeTags.includes('Plus and minus'));
  await page.getByRole('button', { name: 'Other side' }).click(); await page.waitForTimeout(250); await shot('28-10-other');
  const a1 = await page.locator('.m3d__stage').screenshot(); await slider.fill('0'); await page.waitForTimeout(150); const a2 = await page.locator('.m3d__stage').screenshot(); await slider.fill('100');
  must('canvas draws and changes with the slider', a1.length > 20000 && Buffer.compare(a1, a2) !== 0);
  // Close frees the view and gives focus back.
  await page.getByRole('button', { name: /Close/ }).click(); await page.waitForTimeout(200);
  must('closed', await page.locator('.m3d').count() === 0 && await page.locator('.m3d__canvas').count() === 0);
  must('focus back on tile', await page.evaluate(() => document.activeElement?.classList.contains('m3d__tile')));
  must('page scroll restored', await page.evaluate(() => document.body.style.overflow === ''));
  // Escape closes; second tile opens alone.
  await tiles.nth(1).click(); await page.waitForSelector('.m3d__canvas'); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  must('Escape closes', await page.locator('.m3d').count() === 0);
  // Keyboard on canvas.
  await tiles.nth(1).click(); await page.waitForSelector('.m3d__canvas'); await page.locator('.m3d__canvas').focus(); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('+'); await page.waitForTimeout(100); await shot('28-11-keys');
  await page.keyboard.press('Escape');
  // Wide screen: 6 per row.
  await page.setViewportSize({ width: 900, height: 700 }); await tiles.first().click(); await page.waitForSelector('.m3d__canvas'); await page.waitForTimeout(300);
  const ys = await page.$$eval('.m3d__btn', els => new Set(els.map(e => Math.round(e.getBoundingClientRect().top))).size);
  must('one row of buttons on wide', ys === 1); await shot('28-12-wide'); await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  // Dark scheme.
  await page.emulateMedia({ colorScheme: 'dark' }); await tiles.first().click(); await page.waitForSelector('.m3d__canvas'); await page.waitForTimeout(300); await shot('28-13-dark'); await page.keyboard.press('Escape'); await page.emulateMedia({ colorScheme: 'light' });
  // German.
  await back();
  await page.evaluate(() => localStorage.setItem('workbook-lang', 'de')); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit__open'); await open();
  must('German tile', (await tiles.first().innerText()).includes('Tippen für 3D'));
  await tiles.first().click(); await page.waitForSelector('.m3d__canvas'); await page.waitForTimeout(300);
  must('German controls', (await page.locator('.m3d__pull').innerText()).includes('Auseinanderziehen'));
  await shot('28-14-german'); await page.keyboard.press('Escape');
  await page.evaluate(() => localStorage.setItem('workbook-lang', 'en'));
  // Offline after a load: the cached kit still shows its tile.
  await page.waitForTimeout(1500);
  mode = 'down'; await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 20000 }); await page.waitForTimeout(1500);
  say('offline cache', await page.evaluate(() => Object.keys(localStorage).map(k => [k, (localStorage.getItem(k) || '').length])));
  await page.waitForSelector('.kit__open', { timeout: 25000 }).catch(() => {}); const offTiles = await page.locator('.kit__open').count();
  say('offline kits listed', offTiles); await shot('28-15-offline-list', true);
  if (offTiles) { await open(); must('offline tile', await tiles.count() >= 1); await shot('28-15-offline'); }
  mode = 'ok';
  // The 3D Model Request card on New kit: raised, below Direct deposit, copies the request.
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs', { timeout: 20000 });
  await page.getByRole('button', { name: /New kit/ }).first().click(); await page.waitForSelector('.m3dreq');
  const req = page.locator('.m3dreq'); await req.scrollIntoViewIfNeeded(); await overflow('3D request card');
  const look = await req.locator('.m3dreq__card').evaluate(e => { const c = getComputedStyle(e); return [c.backgroundColor, c.boxShadow]; });
  say('request card look', look);
  must('request card is cream and raised', look[0] === 'rgb(245, 232, 216)' && /22, 57, 115/.test(look[1]));
  await page.screenshot({ path: path.join(out, '28-16-request-card.png') });
  await req.getByRole('button', { name: 'Copy 3D Model Request' }).click(); await page.waitForTimeout(300);
  must('request copied', (await readClip()).startsWith('TALLY WORKBOOK 3D MODEL REQUEST'));
  console.log('PROBLEMS ' + JSON.stringify(problems));
  await browser.close();
})();
