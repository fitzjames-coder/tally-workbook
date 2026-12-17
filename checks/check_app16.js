// Walks Pause, Resume and Stop on the read-aloud buttons (Step 6c) against a stand-in database.
// Usage: node check_app16.js BASE_URL OUTPUT_DIR STORAGE_REF
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [base, out, ref] = process.argv.slice(2); const fs = require('fs');
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', e => problems.push('pageerror: ' + String(e).slice(0, 200)));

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

  const kit = (id, title, when, group, extra = {}) => ({ id, title, kit_version: '1.0', source: 'Claude Chat', language: 'en', list: 'active', group_name: group, updated_at: when,
    content: { format: 'tally-kit', format_version: 1, id: id + '-code', title, version: '1.0', language: 'en', phases: [{ key: '1', title: 'Only step', steps: [{ key: id + 'a', text: 'Line one' }, { key: id + 'b', text: 'Line two' }] }] }, ...extra });
  const titles = () => page.locator('.kit__title').allInnerTexts();
  const heads = () => page.locator('.ghead span').allInnerTexts();
  const card = title => page.locator('.kit', { hasText: title });
  const layout = async () => page.locator('.gsec').evaluateAll(secs => secs.map(s => (s.querySelector('.ghead span')?.textContent || '(no heading)') + ': ' + [...s.querySelectorAll('.kit__title')].map(x => x.textContent).join(' | ')));
  const openGroup = async title => { await card(title).locator('.gpill').click(); await page.waitForSelector('.sheet'); };
  const options = () => page.locator('.gopt').allInnerTexts();
  const pick = label => page.locator('.gopt', { hasText: new RegExp('^' + label + '$') }).locator('input').check();
  const save = () => page.locator('.sheet').getByRole('button', { name: 'Save' }).click();
  const patches = () => calls.filter(c => c === 'PATCH workbook_kits').length;


  const editBtn = () => page.locator('.gedit');
  const rows = () => page.locator('.grow__name').allInnerTexts();
  const rowOf = name => page.locator('.grow', { has: page.locator('.grow__name', { hasText: new RegExp('^' + name + '$') }) });
  // The phone's voice, stood in: it keeps what it was asked to say and
  // speaks one sentence at a time when told to.
  await page.addInitScript(() => {
    window.__said = []; window.__cancels = 0; let queue = [];
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: function (text) { this.text = text; this.lang = ''; this.voice = null; } });
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => [{ lang: 'en_US', name: 'Phone EN', default: true }],
      speak: (u) => { window.__said.push(u.text); queue.push(u); if (queue.length === 1) u.onstart && u.onstart(); },
      cancel: () => { window.__cancels++; const q = queue; queue = []; q.forEach(u => u.onerror && u.onerror({ error: 'interrupted' })); },
    } });
    // The phone breaks in, or a sentence fails, while reading.
    window.__interrupt = () => { const u = queue[0]; u && u.onerror && u.onerror({ error: 'interrupted' }); };
    window.__fail = () => { const u = queue[0]; u && u.onerror && u.onerror({ error: 'synthesis-failed' }); };
    // The sentence now speaking ends; the next one starts.
    window.__next = () => { const u = queue.shift(); u && u.onend && u.onend(); queue[0] && queue[0].onstart && queue[0].onstart(); };
  });

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const referers = [];
  await page.route('https://images.example.org/**', r => { referers.push(r.request().headers()['referer'] || null); return r.request().url().endsWith('gone.jpg') ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ status: 200, contentType: 'image/png', body: png }); });
  const kitFile = { format: 'tally-kit', format_version: 1, id: 'photo-test', title: 'Photo test: shelf', version: '1.0', language: 'en', source: 'ChatGPT',
    summary: 'A **floating** shelf on `drywall`, with [anchors](https://example.org/a).', needs: ['A drill', 'Two anchors'], watch: 'Find the studs first.',
    pictures: { p1: { alt: 'The shelf bracket', url: 'https://images.example.org/bracket.png', page: 'https://www.shop.example.org/bracket' }, p2: { alt: 'Old photo', url: 'https://images.example.org/gone.jpg' }, p3: { alt: 'Not https', url: 'http://images.example.org/x.png' } },
    phases: [{ key: '1', title: 'Mark', tool: 'Wall', intro: 'Mark the line.', picture: 'p1', steps: [{ key: '1a', text: 'Hold the bracket level.', boxes: [{ label: 'Height', text: '120 cm' }] }, { key: '1b', text: 'Mark the holes.', picture: 'p2' }, { key: '1c', text: 'Not shown.', picture: 'p3' }], checkpoint: { key: 'C1', text: 'Both marks are level.', items: ['Bubble centred'] } },
      { key: '2', title: 'Drill', steps: [{ key: '2a', text: 'Drill the holes.' }] }] };
  const clip = text => page.evaluate(t => navigator.clipboard.writeText(t), text);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  await clip(JSON.stringify(kitFile)); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.kit');
  say('0 stored pictures', Object.keys(kits[0].content.pictures));
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase'); await page.waitForTimeout(800);
  const head = () => page.locator('.khead .listen');
  const said = () => page.evaluate(() => window.__said.splice(0));
  // 1 Listen, then Pause in the second sentence
  await page.getByRole('button', { name: 'Listen to the opening part' }).click(); await page.waitForTimeout(100);
  say('1 sentences queued', await said());
  say('1 buttons while reading', [await head().allInnerTexts(), await head().first().getAttribute('aria-label')]);
  await page.evaluate(() => window.__next()); await page.waitForTimeout(50);
  await head().first().click(); await page.waitForTimeout(100);
  say('1 paused: buttons, aria', [await head().allInnerTexts(), await head().first().getAttribute('aria-label')]);
  // 2 Resume goes on from the second sentence
  await head().first().click(); await page.waitForTimeout(100);
  say('2 resumed from', await said());
  say('2 buttons', await head().allInnerTexts());
  // 3 the rest finishes: back to Listen
  await page.evaluate(() => { for (let i = 0; i < 10; i++) window.__next(); }); await page.waitForTimeout(100);
  say('3 finished: buttons', await head().allInnerTexts());
  // 4 Stop while paused: the next Listen starts from the beginning
  await head().first().click(); await page.evaluate(() => window.__next()); await head().first().click(); await page.waitForTimeout(50);
  await page.locator('.khead .listen--stop').click(); await page.waitForTimeout(50);
  say('4 stopped: buttons', await head().allInnerTexts());
  await said(); await head().first().click(); await page.waitForTimeout(50);
  say('4 Listen again starts at', (await said())[0]);
  // 5 another part's Listen drops the paused one
  await head().first().click(); await page.waitForTimeout(50);
  await page.getByRole('button', { name: /^Listen to Step 1/ }).click(); await page.waitForTimeout(50);
  const s1 = page.locator('.phase').first().locator('.listen');
  say('5 head buttons, step 1 buttons', [await head().allInnerTexts(), await s1.allInnerTexts()]);
  // 6 the screen locks: reading pauses, Resume picks up there
  await page.evaluate(() => window.__next()); await said();
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForTimeout(100);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); });
  say('6 after lock: buttons', await s1.allInnerTexts());
  await s1.first().click(); await page.waitForTimeout(50);
  say('6 resumed at', (await said())[0]);
  await s1.first().click(); await page.waitForTimeout(50);
  await overflow('kit 390 paused'); await shot('p6-paused', true);
  await page.setViewportSize({ width: 320, height: 640 }); await overflow('kit 320 paused'); await shot('p6-paused-320', true);
  // 7 leaving the kit stops it
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase');
  say('7 reopened: buttons', await page.locator('.phase').first().locator('.listen').allInnerTexts());
  // 8 German labels while paused
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  await page.locator('.strip__lang', { hasText: 'DE' }).click();
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase');
  await page.locator('.khead .listen').first().click(); await page.waitForTimeout(50);
  const deRead = await page.locator('.khead .listen').allInnerTexts();
  await page.locator('.khead .listen').first().click(); await page.waitForTimeout(50);
  say('8 German: reading, paused, aria', [deRead, await page.locator('.khead .listen').allInnerTexts(), await page.locator('.khead .listen').first().getAttribute('aria-label')]);
  // 9 Stop moves focus to the main button, not the page top
  await page.locator('.khead .listen--stop').click(); await page.waitForTimeout(50);
  say('9 focus after Stop', await page.evaluate(() => [document.activeElement.className, document.activeElement.innerText]));
  // 10 the phone breaks in (a call): the place is kept
  await page.evaluate(() => { window.__said = [] });
  await page.locator('.khead .listen').first().click(); await page.waitForTimeout(50);
  await page.evaluate(() => { window.__next(); window.__interrupt(); }); await page.waitForTimeout(50);
  const afterCall = await page.locator('.khead .listen').allInnerTexts();
  await page.evaluate(() => { window.__said = [] }); await page.locator('.khead .listen').first().click(); await page.waitForTimeout(50);
  say('10 after a call: buttons, resumed at', [afterCall, await page.evaluate(() => window.__said[0])]);
  // 11 any other failure stops it
  await page.evaluate(() => window.__fail()); await page.waitForTimeout(50);
  say('11 after a failure: buttons', await page.locator('.khead .listen').allInnerTexts());
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
