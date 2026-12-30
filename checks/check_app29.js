// Walks the names in the 3D view (Step 15a): never on the model, dots and list when they do not fit, turning, zooming, sideways, tablet, Labels off.
// Usage: node check_app29.js BASE_URL OUTPUT_DIR STORAGE_REF (needs /tmp/seed29.json, seeded from checks/data/labels.kit.json)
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
  kits = [JSON.parse(fs.readFileSync('/tmp/seed29.json', 'utf8'))];
  page.on('pageerror', e => problems.push('page error: ' + e.message));
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.kit__open'); await open();
  const tiles = page.locator('.m3d__tile');
  must('three tiles', await tiles.count() === 3);
  // Everything on screen now, and how many pixels of model lie under each name.
  const look = async () => {
    const s = await page.evaluate(() => {
      const box = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, text: e.textContent }; };
      const vis = q => [...document.querySelectorAll(q)].filter(e => e.style.visibility === 'visible').map(box);
      const list = document.querySelector('.m3d__list');
      return { names: vis('.m3d__tag'), dots: vis('.m3d__dot'), stage: box(document.querySelector('.m3d__stage')), view: box(document.querySelector('.m3d__view')), list: list.hidden ? null : { ...box(list), rows: [...list.children].filter(r => !r.hidden).length, off: list.querySelectorAll('.is-off:not([hidden])').length, wide: list.scrollWidth > list.clientWidth + 1, scrolls: list.scrollHeight > list.clientHeight + 1 }, canvas: box(document.querySelector('.m3d__canvas')), lines: [...document.querySelectorAll('.m3d__lines path')].filter(p => p.style.display !== 'none').length, sideways: document.documentElement.scrollWidth > innerWidth };
    });
    await page.addStyleTag({ content: '.m3d__tags{visibility:hidden!important}.m3d__tags *{visibility:hidden!important}' }).then(h => h.evaluate(e => { e.id = 'hide'; }));
    const png = (await page.screenshot()).toString('base64');
    await page.evaluate(() => document.getElementById('hide').remove());
    s.covered = await page.evaluate(async ({ png, names }) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + png; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      const k = im.width / innerWidth; const bg = [247, 235, 221];
      return names.map(n => { const d = g.getImageData(n.l * k, n.t * k, (n.r - n.l) * k, (n.b - n.t) * k).data; let hit = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 24) hit++; return hit; });
    }, { png, names: s.names });
    return s;
  };
  const touch = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const judge = (label, s, total) => {
    const bad = [];
    if (s.names.length && s.dots.length) bad.push('names and dots together');
    if (s.names.length && s.names.length !== total) bad.push('only ' + s.names.length + ' of ' + total + ' names');
    if (!s.names.length && !(s.list && s.list.rows === total)) bad.push('no names and no full list');
    if (s.names.length && s.list) bad.push('list open with names');
    if (s.covered.some(n => n > 0)) bad.push('name over the model ' + JSON.stringify(s.covered));
    if (s.names.some(n => n.l < s.stage.l || n.r > s.stage.r + .5 || n.t < s.stage.t || n.b > s.stage.b + .5)) bad.push('name outside the view');
    if (s.names.some((a, i) => s.names.some((b, j) => i < j && touch(a, b)))) bad.push('names overlap');
    if (s.dots.some((a, i) => s.dots.some((b, j) => i < j && Math.hypot(a.l - b.l, a.t - b.t) < 20))) bad.push('dots overlap');
    if (s.list && touch(s.list, s.stage)) bad.push('list over the view');
    if (s.names.length && s.lines !== total) bad.push('lines ' + s.lines);
    if (Math.abs(s.canvas.b - s.stage.b) > 1 || Math.abs(s.canvas.r - s.stage.r) > 1) bad.push('picture does not fill the view');
    if (s.sideways) bad.push('sideways overflow');
    if (s.list && s.list.wide) bad.push('list runs off sideways');
    if (/ open$/.test(label) && s.list && s.list.off) bad.push('labelled part off screen on opening');
    console.log((bad.length ? 'FAIL ' : 'ok   ') + label + ' => ' + (s.names.length ? s.names.length + ' names' : s.dots.length + ' dots, list ' + (s.list ? s.list.rows + ' rows, ' + s.list.off + ' off' + (s.list.scrolls ? ', scrolls' : '') : 'none')) + ' view ' + Math.round(s.stage.r - s.stage.l) + 'x' + Math.round(s.stage.b - s.stage.t) + (bad.length ? ' ' + bad.join('; ') : ''));
    if (bad.length) problems.push(label + ': ' + bad.join('; '));
  };
  const rest = () => page.waitForTimeout(450);
  const TOTAL = [8, 12, 15], NAME = ['b2', 'cam', 'bed'];
  for (const [sw, sh, sn] of [[390, 844, 'phone'], [375, 667, 'small'], [844, 390, 'phone-side'], [820, 1180, 'tablet'], [1180, 820, 'tablet-side']]) {
    await page.setViewportSize({ width: sw, height: sh });
    for (let m = 0; m < 3; m++) {
      const L = sn + ' ' + NAME[m];
      await tiles.nth(m).click(); await page.waitForSelector('.m3d__canvas'); await rest();
      judge(L + ' open', await look(), TOTAL[m]); await shot('29-' + sn + '-' + NAME[m]);
      const st = await page.locator('.m3d__stage').boundingBox();
      const cx = st.x + st.width / 2, cy = st.y + st.height / 2;
      // While the finger is still down: never a name on the model.
      await page.mouse.move(cx, cy); await page.mouse.down();
      for (const [dx, dy] of [[40, 0], [90, 15], [130, 40], [60, 70]]) {
        await page.mouse.move(cx + dx, cy + dy, { steps: 4 });
        const s = await look();
        if (s.covered.some(n => n > 0)) problems.push(L + ' turning: name over the model ' + JSON.stringify(s.covered));
        if (!s.names.length && !s.dots.length) problems.push(L + ' turning: nothing shown');
      }
      await page.mouse.up(); await rest(); judge(L + ' turned', await look(), TOTAL[m]);
      await page.mouse.move(cx, cy);
      for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -500);
      await rest(); judge(L + ' zoomed in', await look(), TOTAL[m]); await shot('29-' + sn + '-' + NAME[m] + '-in');
      for (let i = 0; i < 9; i++) await page.mouse.wheel(0, 500);
      await rest(); judge(L + ' zoomed out', await look(), TOTAL[m]);
      if (m === 0) {
        await page.locator('.m3d__pull input').fill('60'); await rest(); judge(L + ' pull 60', await look(), 8);
        await page.locator('.m3d__pull input').fill('40'); await rest();
        const lo = await look(); must(L + ' nothing below 45%', !lo.names.length && !lo.dots.length && !lo.list);
        await page.locator('.m3d__pull input').fill('60'); await rest(); judge(L + ' back to 60', await look(), 8);
        await page.getByRole('button', { name: 'Other side' }).click(); await rest(); judge(L + ' other side', await look(), 8);
        const lb = page.getByRole('button', { name: 'Labels', exact: true });
        await lb.click(); await rest(); const no = await look();
        must(L + ' Labels off is bare', !no.names.length && !no.dots.length && !no.lines && !no.list && await lb.getAttribute('aria-pressed') === 'false');
        await lb.click(); await rest(); judge(L + ' Labels on', await look(), 8);
      }
      await page.keyboard.press('Escape'); await page.waitForTimeout(120);
    }
  }
  // A notched phone held sideways.
  const cdp = await page.context().newCDPSession(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 47, right: 47, bottom: 21 } });
  for (let m = 0; m < 3; m++) {
    await tiles.nth(m).click(); await page.waitForSelector('.m3d__canvas'); await rest();
    const s = await look(); must('notch is applied', s.view.l === 47); judge('notch ' + NAME[m] + ' open', s, TOTAL[m]); await shot('29-notch-' + NAME[m]);
    await page.mouse.move(420, 180); for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -500); await rest(); judge('notch ' + NAME[m] + ' zoomed in', await look(), TOTAL[m]);
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  }
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: {} });
  // How long opening holds up the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { window.__long = 0; new PerformanceObserver(l => l.getEntries().forEach(e => { window.__long = Math.max(window.__long, e.duration); })).observe({ type: 'longtask' }); });
  for (let m = 0; m < 3; m++) { await page.evaluate(() => { window.__long = 0; }); await tiles.nth(m).click(); await page.waitForSelector('.m3d__canvas'); await rest(); say('longest hold opening ' + NAME[m] + ' ms', await page.evaluate(() => Math.round(window.__long))); await page.keyboard.press('Escape'); await page.waitForTimeout(100); }
  // Turned from upright to sideways and back while open.
  await page.setViewportSize({ width: 390, height: 844 }); await tiles.first().click(); await page.waitForSelector('.m3d__canvas'); await rest();
  await page.setViewportSize({ width: 844, height: 390 }); await rest(); judge('turned to sideways', await look(), 8); await shot('29-rotated');
  await page.setViewportSize({ width: 390, height: 844 }); await rest(); judge('turned back', await look(), 8);
  await page.emulateMedia({ colorScheme: 'dark' }); await rest(); await shot('29-dark'); await page.keyboard.press('Escape');
  console.log('PROBLEMS ' + JSON.stringify(problems));
  await browser.close();
})();
