// Walks ticks and notes without a connection (Step 8a, P14 Alpha): kept on the phone, sent when back, against a stand-in database.
// Usage: node check_app18.js BASE_URL OUTPUT_DIR STORAGE_REF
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
  let kits = [], ticks = [], notes = []; let lastIn = null; let lastPatch = null; let patchDelay = 0; let mode = 'ok'; let nextId = 1; const calls = []; let noteDelay = 0; let tickDelay = 0; let writesLost = false; let fail500 = 0; let noteFailNext = 0; let loseNext = 0; let brokenLine = false; const healthCalls = []; const callLog = []; const t00 = Date.now();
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
    if (m !== 'GET' && writesLost) return route.abort('connectionreset');
    if (m !== 'GET' && fail500 > 0) { fail500--; return json(500, { message: 'stand-in 500' }); }
    if (table === 'workbook_ticks') {
      if (m !== 'GET' && tickDelay) await new Promise(r => setTimeout(r, tickDelay));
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
  const sorted2 = a => [...a].sort();
  const goOffline = async () => { mode = 'down'; }; // the database can't be reached; the page itself still loads
  const goOnline = async () => { mode = 'ok'; await page.evaluate(() => window.dispatchEvent(new Event('online'))); };
  const band = () => page.locator('.body > .note').first().innerText();
  const tickBox = key => page.locator('.step__row', { hasText: key }).locator('input.tick');

  kits = [kit('k1', 'Offline kit', '2026-12-17T10:00:00Z', null), kit('k2', 'Other kit', '2026-12-16T10:00:00Z', null)];
  kits[0].content.phases.push({ key: '2', title: 'Second', steps: [{ key: 'k1c', text: 'Line three' }] });
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await open().catch(async () => { await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase'); });
  await back();

  // 1 no connection: the kit opens from the phone, ticks and notes still work
  await goOffline(); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 40000 });
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase');
  say('1 offline band', await band());
  await tickBox('k1a').check(); await page.waitForTimeout(200);
  say('1 ticked offline: box, band, server ticks', [await tickBox('k1a').isChecked(), await band(), ticks.length]);
  await box(1).fill('Wrote this with no signal'); await page.waitForTimeout(1300);
  say('1 note offline: state, band', [await state(1).innerText(), await band()]);
  await tickBox('k1c').check(); await tickBox('k1c').uncheck(); await page.waitForTimeout(200);
  say('1 ticked and unticked: band', await band());
  await overflow('kit offline 390'); await shot('o1-offline', true);

  // 2 leave and come back, still offline: nothing lost
  await back(); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 40000 });
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase');
  say('2 after reload offline: 1a ticked, 1c not, note', [await tickBox('k1a').isChecked(), await tickBox('k1c').isChecked(), await box(1).inputValue()]);
  await back();

  // 3 back online with the kit closed: everything goes to the server
  await goOnline(); await page.waitForTimeout(4500);
  say('3 server after reconnect: ticks, notes', [sorted2(ticks.map(t => t.kit_id + ':' + t.step_key)), notes.map(n => n.kit_id + ':' + n.phase_key + ':' + n.body)]);
  say('3 waiting on the phone', await page.evaluate(() => [localStorage.getItem('workbook-tick-outbox'), localStorage.getItem('workbook-note-drafts')]));
  say('3 list band gone', await page.locator('.body > .note').count());

  // 4 untick offline, then online again
  await goOffline(); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 40000 });
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase');
  await tickBox('k1a').uncheck(); await page.waitForTimeout(500);
  say('4 unticked: box, server still has it', [await tickBox('k1a').isChecked(), ticks.length]);
  await goOnline(); await page.waitForTimeout(4500);
  say('4 after reconnect: server ticks, band', [ticks.length, await page.locator('.body > .note').count()]);

  // 5 the server can't be reached mid-tick while the phone thinks it's online
  mode = 'down';
  await tickBox('k1b').check(); await page.waitForTimeout(9000);
  say('5 lost answer: still ticked, band', [await tickBox('k1b').isChecked(), await page.locator('.body > .note').first().innerText().catch(() => '(none)')]);
  mode = 'ok'; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForTimeout(4500);
  say('5 sent once back', sorted2(ticks.map(t => t.step_key)));

  // 6 a kit deleted elsewhere while a tick waits: dropped quietly
  await back();
  await goOffline(); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 40000 });
  await page.locator('.kit__open').nth(1).click(); await page.waitForSelector('.phase');
  await tickBox('k2a').check(); await page.waitForTimeout(200); await back();
  kits = kits.filter(k => k.id !== 'k2');
  await goOnline(); await page.waitForTimeout(4500);
  say('6 deleted kit: waiting, problems on screen', [await page.evaluate(() => localStorage.getItem('workbook-tick-outbox')), await page.locator('.note--red').count()]);

  // 7 German wording, offline
  await page.locator('.strip__lang', { hasText: 'DE' }).click();
  await goOffline(); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 40000 });
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase');
  await box(1).fill('Neu offline'); await page.waitForTimeout(1300);
  say('7 German band and note state', [await band(), await state(1).innerText()]);
  await page.setViewportSize({ width: 320, height: 640 }); await overflow('kit offline de 320'); await shot('o7-de-320', true);
  await goOnline(); await page.waitForTimeout(4000);
  // 8 races the review found (Step 8a fixes)
  await page.locator('.strip__lang', { hasText: 'EN' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  ticks = []; notes = [];
  kits = [kit('k1', 'Offline kit', '2026-12-17T10:00:00Z', null), kit('k3', 'Third kit', '2026-12-15T10:00:00Z', null)];
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  // 8a: two ticks waiting; back online with slow writes; untick the second meanwhile
  await goOffline(); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 40000 });
  await page.locator('.kit', { hasText: 'Offline kit' }).locator('.kit__open').click(); await page.waitForSelector('.phase');
  await tickBox('k1a').check(); await tickBox('k1b').check(); await page.waitForTimeout(200);
  tickDelay = 1500; await goOnline(); await page.waitForTimeout(800);
  await tickBox('k1b').uncheck(); await page.waitForTimeout(6000); tickDelay = 0;
  say('8a screen vs server', [[await tickBox('k1a').isChecked(), await tickBox('k1b').isChecked()], sorted2(ticks.map(t => t.step_key))]);
  await back();
  // 8b: notes waiting in two kits; while the first is slow, open the other and write newer text
  await goOffline(); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 40000 });
  await page.locator('.kit', { hasText: 'Third kit' }).locator('.kit__open').click(); await page.waitForSelector('.phase');
  await box(1).fill('B old'); await page.waitForTimeout(1200); await back();
  await page.locator('.kit', { hasText: 'Offline kit' }).locator('.kit__open').click(); await page.waitForSelector('.phase');
  await box(1).fill('A old'); await page.waitForTimeout(1200); await back();
  noteDelay = 2500; await goOnline(); await page.waitForTimeout(600);
  await page.locator('.kit', { hasText: 'Offline kit' }).locator('.kit__open').click(); await page.waitForSelector('.phase');
  await box(1).fill('A newer'); await page.waitForTimeout(9000); noteDelay = 0; await back(); await page.waitForTimeout(1500);
  await page.locator('.kit', { hasText: 'Offline kit' }).locator('.kit__open').click(); await page.waitForSelector('.phase');
  say('8b server notes, box on reopening', [sorted2(notes.map(n => n.kit_id + ':' + n.body)), await box(1).inputValue()]);
  await back();
  // 8c: back online but every write loses its answer: the band comes back, and it goes later
  await goOffline(); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 40000 });
  await page.locator('.kit', { hasText: 'Third kit' }).locator('.kit__open').click(); await page.waitForSelector('.phase');
  await tickBox('k3a').check(); await page.waitForTimeout(200); await back();
  writesLost = true; await goOnline(); await page.waitForTimeout(12000);
  say('8c writes lost: band back on the list', await page.locator('.body > .note').first().innerText().catch(() => '(none)'));
  writesLost = false; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForTimeout(6000);
  say('8c sent once writes work', [ticks.some(t => t.step_key === 'k3a'), await page.locator('.body > .note').count()]);
  // 8d: a passing server error keeps the tick waiting
  await goOffline(); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 40000 });
  await page.locator('.kit', { hasText: 'Third kit' }).locator('.kit__open').click(); await page.waitForSelector('.phase');
  await tickBox('k3b').check(); await page.waitForTimeout(200);
  fail500 = 1; await goOnline(); await page.waitForTimeout(4000);
  say('8d after a 500: still ticked, waiting kept', [await tickBox('k3b').isChecked(), await page.evaluate(() => localStorage.getItem('workbook-tick-outbox'))]);
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForTimeout(16000);
  say('8d sent later', ticks.some(t => t.step_key === 'k3b'));
  console.log('PROBLEMS: ' + JSON.stringify(problems.filter(p => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|net::/.test(p))));
  await browser.close();
})();
