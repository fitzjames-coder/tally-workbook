// Walks Available Tools (Step 14): add, edit, tick, copy, remove, changed elsewhere, lists, offline, German.
// Usage: node check_app27.js BASE_URL OUTPUT_DIR STORAGE_REF
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [base, out, ref] = process.argv.slice(2); const fs = require('fs');
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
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
  const must = (label, ok) => { if (!ok) problems.push('expected: ' + label); };
  const trow = () => kits.filter(k => k.content && k.content.format === "tally-tools");
  const card = () => page.locator('.way--tools');
  await page.locator('.bar').getByRole('button', { name: /New kit/ }).click(); await page.waitForSelector('.way--tools');
  const order = await page.locator('section.way').evaluateAll(a => a.map(x => x.className.replace('card way ', '')));
  say('1 order', order); must('1 tools last, after drift', order[order.length - 1] === 'way--tools' && order[order.length - 2] === 'way--drift');
  say('1 empty', await card().locator('.tools__empty').innerText());
  const add = async (name, detail) => {
    await card().getByRole('button', { name: '+ Add a tool' }).click();
    await card().getByLabel('Tool', { exact: true }).fill(name);
    await card().getByLabel('Detail (optional)').fill(detail);
    await card().getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(900);
  };
  await add('xTool M2 laser', '10 W diode, CMYK print module');
  await add('3D printer', 'multi-filament');
  await add('Raspberry Pi 4', '8" touchscreen');
  say('2 stored', [trow().length, trow()[0] && trow()[0].kit_version, trow()[0] && trow()[0].list, trow()[0] && trow()[0].content.kept, trow()[0] && trow()[0].content.tools.map(x => x.name)]);
  must('2 one row, 3 tools, archived, kept', trow().length === 1 && trow()[0].content.tools.length === 3 && trow()[0].list === 'archived' && trow()[0].content.kept === true);
  say('2 card', [await card().locator('.tools__head').innerText(), await card().locator('.tools__copy').innerText(), await card().locator('.note').innerText()]);
  await card().scrollIntoViewIfNeeded(); await shot('27-list'); await overflow('list');
  // duplicate name refused
  await card().getByRole('button', { name: '+ Add a tool' }).click();
  await card().getByLabel('Tool', { exact: true }).fill('3d PRINTER');
  await card().getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(300);
  say('3 duplicate', await card().locator('.note').innerText()); must('3 duplicate refused', trow()[0].content.tools.length === 3);
  await card().getByRole('button', { name: 'Cancel' }).click();
  // edit
  await card().getByRole('button', { name: 'Edit 3D printer' }).click();
  await card().getByLabel('Detail (optional)').fill('multi-filament, switchable');
  await card().scrollIntoViewIfNeeded(); await shot('27-edit');
  await card().getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(900);
  say('4 edited', [trow()[0].kit_version, trow()[0].content.tools[1].detail, await card().locator('.note').innerText()]);
  must('4 edited in place', trow()[0].content.tools[1].detail === 'multi-filament, switchable' && trow()[0].content.tools[1].name === '3D printer');
  // untick Pi, copy
  await card().locator('.tools__tick').filter({ hasText: 'Raspberry Pi 4' }).locator('input').uncheck();
  say('5 ticks', [await card().locator('.tools__head').innerText(), await card().locator('.tools__copy').innerText()]);
  await card().locator('.tools__copy').click(); await page.waitForTimeout(300);
  const text = await readClip();
  say('5 copy', text);
  must('5 copy note and ticked only', text.startsWith('MY AVAILABLE TOOLS') && text.includes('To get') && text.includes('- xTool M2 laser: 10 W diode, CMYK print module') && text.includes('- 3D printer: multi-filament, switchable') && !text.includes('Raspberry'));
  await page.reload({ waitUntil: 'networkidle' }); await page.locator('.bar').getByRole('button', { name: /New kit/ }).click(); await page.waitForSelector('.tools__list');
  say('5 ticks kept', await card().locator('.tools__head').innerText()); must('5 ticks kept after reload', (await card().locator('.tools__head').innerText()).startsWith('2 of 3'));
  await card().getByRole('button', { name: 'Tick all' }).click();
  must('5 tick all', (await card().locator('.tools__head').innerText()).startsWith('3 of 3'));
  // remove takes two taps
  await card().getByRole('button', { name: 'Edit Raspberry Pi 4' }).click();
  await card().getByRole('button', { name: 'Remove this tool' }).click(); await page.waitForTimeout(200);
  must('6 first tap only arms', trow()[0].content.tools.length === 3);
  await card().scrollIntoViewIfNeeded(); await shot('27-remove');
  await card().getByRole('button', { name: 'Tap again to remove' }).click(); await page.waitForTimeout(900);
  say('6 removed', [trow()[0].content.tools.map(x => x.name), await card().locator('.note').innerText()]);
  must('6 removed', trow()[0].content.tools.length === 2);
  // changed elsewhere
  trow()[0].kit_version = '9'; trow()[0].content = { ...trow()[0].content, tools: [{ id: 'mac', name: 'MacBook Pro', detail: '' }] };
  await add('Calipers', 'digital');
  say('7 stale', [trow()[0].kit_version, trow()[0].content.tools.map(x => x.name), await card().locator('.note').innerText(), await card().locator('.tools__name').allInnerTexts()]);
  must('7 stale refused, newest shown', trow()[0].kit_version === '9' && (await card().locator('.tools__name').allInnerTexts()).join() === 'MacBook Pro');
  // lists
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  const tabs = await page.locator('.tabs button, .tabs [role=tab]').allInnerTexts();
  say('8 tabs', tabs); must('8 no side rows in lists', tabs.join('|').includes('Archived 0'));
  // offline copy
  mode = 'down'; await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 20000 });
  await page.locator('.bar').getByRole('button', { name: /New kit/ }).click(); await page.waitForSelector('.way--tools');
  await page.waitForSelector('.way--tools .tools__name', { timeout: 8000 }).catch(() => {});
  say('9 offline', [await card().locator('.tools__name').allInnerTexts(), await card().getByRole('button', { name: '+ Add a tool' }).isDisabled(), await card().locator('.conv__hint').innerText()]);
  await card().locator('.tools__copy').click(); await page.waitForTimeout(300);
  must('9 offline copy', (await readClip()).includes('MacBook Pro'));
  mode = 'ok';
  await page.evaluate(() => localStorage.setItem('workbook-lang', 'de')); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await page.locator('.bar').getByRole('button', { name: /Neues Kit|New kit/ }).click(); await page.waitForSelector('.way--tools');
  say('10 de', [await card().locator('.card__title').innerText(), await card().locator('.card__meta').innerText(), await card().locator('button').allInnerTexts()]);
  await card().scrollIntoViewIfNeeded(); await shot('27-de'); await overflow('de');
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
