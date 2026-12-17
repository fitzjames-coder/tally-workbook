// Walks the Roadmap tab (Step 9a) against a stand-in database.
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
    content: { format: 'tally-kit', format_version: 1, id: id + '-code', title, version: '1.0', language: 'en', phases: [{ key: '1', title: 'Only step', steps: [{ key: id + 'a', text: 'Line one' }] }] }, ...extra });
  const clip = text => page.evaluate(t => navigator.clipboard.writeText(t), text);
  const tabTops = () => page.locator('.tabs .tab').evaluateAll(ts => ts.map(t => Math.round(t.getBoundingClientRect().top)));
  const tabTexts = () => page.locator('.tabs .tab').allInnerTexts();
  const road = { format: 'tally-roadmap', format_version: 1, id: 'brief-app', title: 'TALLY BRIEF', version: '1.0', language: 'en', source: 'Claude Chat', origin: 'Cyberdeck build · TALLY BRIEF build · 17 Dec 2026',
    goal: 'News reader for aviation and disc golf.',
    features: [
      { key: '1', title: 'App shell and feeds', why: 'Something to open.', builds: [{ key: '1a', title: 'Repo and sign-in' }, { key: '1b', title: 'Aviation tab' }] },
      { key: '2', title: 'YouTube cards', builds: [{ key: '2a', title: 'Channel list' }, { key: '2b', title: 'Latest video' }, { key: '2c', title: 'Offline thumbnails', only_if: 'wanted' }] },
      { key: '3', title: 'Polish' } ] };

  kits = [kit('k1', 'A kit', new Date().toISOString(), null)];
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  say('1 tab labels', await tabTexts());
  say('1 one row at 390', new Set(await tabTops()).size === 1);
  await page.setViewportSize({ width: 320, height: 700 }); await page.waitForTimeout(200);
  say('1 one row at 320', new Set(await tabTops()).size === 1); await overflow('1 320');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /^Roadmap/ }).click();
  say('2 empty roadmap tab', await page.locator('.card__title').allInnerTexts());
  say('2 new button', await page.locator('.bar__new').innerText());
  await shot('19-2-empty');
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  say('3 new roadmap screen', [await page.locator('.bar__title').innerText(), await page.locator('.way').count(), await page.locator('.way--roadimport .card__title').innerText()]);
  await clip(JSON.stringify(road)); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  say('4 found', [await page.locator('.found__label').innerText(), await page.locator('.found__facts').first().innerText()]);
  await page.getByRole('button', { name: 'Import roadmap' }).click(); await page.waitForSelector('.road');
  say('4 stored', [kits.length, kits[0].content.format, kits[0].title, kits[0].kit_version]);
  say('4 on roadmap tab', [await page.locator('.road__title').allInnerTexts(), await page.locator('.road__count').allInnerTexts(), await tabTexts()]);
  await shot('19-4-list');
  await page.getByRole('button', { name: /^Active/ }).click();
  say('4 kits tab', await page.locator('.kit__title').allInnerTexts());
  await page.getByRole('button', { name: /^Roadmap/ }).click();
  await page.locator('.road__open').click(); await page.waitForSelector('.rfeat');
  say('5 open', [await page.locator('.bar__title').innerText(), await page.locator('.rfeat').count(), await page.locator('.rbuild').count(), await page.locator('.rhead__count').innerText(), await page.locator('.rfeat__no').allInnerTexts()]);
  await page.locator('.rbuild', { hasText: 'Repo and sign-in' }).click();
  await page.locator('.rfeat').first().locator('.rfeat__bar').click();
  await page.waitForTimeout(1500);
  say('5 ticks sent', ticks.map(t => t.step_key).sort());
  await page.locator('.rfeat').first().locator('.notes__box').fill('Works on the tablet');
  await page.locator('.rfeat').first().locator('.notes__box').blur(); await page.waitForTimeout(2500);
  say('5 note sent', notes.map(n => [n.phase_key, n.body]));
  say('5 count', await page.locator('.rhead__count').innerText());
  await shot('19-5-open', true); await overflow('5 open');
  await back();
  say('6 card count', await page.locator('.road__count').innerText());
  // 8 a newer version keeps the ticks
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  const v2 = JSON.parse(JSON.stringify(road)); v2.version = '1.1'; v2.features[1].builds.push({ key: '2d', title: 'Watch later' });
  await clip(JSON.stringify(v2)); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  say('8 newer', [await page.locator('.found__label').innerText(), await page.getByRole('button', { name: 'Update roadmap' }).count()]);
  await page.getByRole('button', { name: 'Update roadmap' }).click(); await page.waitForSelector('.rfeat');
  say('8 updated', [kits.length, kits[0].kit_version, await page.locator('.rbuild').count(), await page.locator('.rhead__count').innerText()]);
  await back();
  // 9 the same version again is turned down
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  await clip(JSON.stringify(v2)); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForTimeout(400);
  say('9 same version', await page.locator('.way__problem').innerText());
  // a kit pasted on the roadmap screen still goes to the kits
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  // 10 archive
  await page.locator('.road').getByRole('button', { name: 'Archive' }).click(); await page.waitForTimeout(600);
  say('10 archived', [kits.find(k => k.content.format === 'tally-roadmap').list, await page.locator('.ghead span').allInnerTexts(), await tabTexts()]);
  await page.getByRole('button', { name: /^Archived/ }).click();
  say('10 kit archive tab', [await page.locator('.road').count(), await page.locator('.kit').count()]);
  await page.getByRole('button', { name: /^Roadmap/ }).click();
  await page.locator('.road').getByRole('button', { name: 'Restore' }).click(); await page.waitForTimeout(600);
  // 11 German
  await page.evaluate(() => localStorage.setItem('workbook-lang', 'de')); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  say('11 de tabs', [await tabTexts(), new Set(await tabTops()).size === 1]);
  await page.setViewportSize({ width: 320, height: 700 }); await page.waitForTimeout(200);
  say('11 de one row at 320', new Set(await tabTops()).size === 1); await overflow('11 de 320');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.setItem('workbook-lang', 'en')); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  // 12 delete
  await page.getByRole('button', { name: /^Roadmap/ }).click();
  await page.locator('.road').getByRole('button', { name: 'Delete' }).click();
  say('12 ask', [await page.locator('.sheet__title').innerText()]);
  await page.locator('.sheet').getByRole('button', { name: 'Delete' }).click(); await page.waitForTimeout(800);
  say('12 deleted', [kits.length, ticks.length, notes.length, kits.map(k => k.title)]);
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
