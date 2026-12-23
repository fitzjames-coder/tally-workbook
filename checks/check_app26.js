// Walks Working Conventions (Step 13): upload, copy, download, replace, stale, offline, lists, German.
// Usage: node check_app26.js BASE_URL OUTPUT_DIR STORAGE_REF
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
  const fsx = require('fs'); const tmp = path.join(out, 'in'); fsx.mkdirSync(tmp, { recursive: true });
  const main = path.join(tmp, 'working-conventions UPDATED 18Dec26.md'); fsx.writeFileSync(main, '# Working conventions\n\nRule one: cards.\n');
  const annex = path.join(tmp, 'Annex-B-end-of-build 18Dec26.md'); fsx.writeFileSync(annex, '# Annex B\n\nEnd of build card.\n');
  const newer = path.join(tmp, 'working-conventions UPDATED 23Dec26.md'); fsx.writeFileSync(newer, '# Working conventions\n\nRule one: amber.\n');
  const pdf = path.join(tmp, 'notes.pdf'); fsx.writeFileSync(pdf, '%PDF-1.4');
  const must = (label, ok) => { if (!ok) problems.push('expected: ' + label); };
  const conv = () => kits.filter(k => k.content && k.content.format === 'tally-conventions');
  const card = () => page.locator('.way--conv');
  const adder = () => card().locator('.conv__file:not(.conv__file--one)');
  const swapper = () => card().locator('.conv__file--one');
  // Taps the real button, as on the phone, then answers the file chooser it opens.
  const choose = async (button, files) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), button.click()]); await fc.setFiles(files); };
  const addFiles = files => choose(card().getByRole('button', { name: /Upload conventions files|\+ Add a file/ }), files);
  const toNew = async () => { await page.locator('.bar').getByRole('button', { name: /New kit/ }).click(); await page.waitForSelector('.way--conv'); };
  // a real kit, so the lists have something
  kits.push({ id: 'k1', title: 'A kit', kit_version: '1.0', source: 'Claude Chat', language: 'en', list: 'archived', group_name: null, updated_at: '2026-12-01T00:00:00Z', content: { format: 'tally-kit', format_version: 1, id: 'a-kit', title: 'A kit', version: '1.0', language: 'en', phases: [{ key: '1', title: 'One', steps: [{ key: '1a', text: 'Do it.' }] }] } });
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await toNew();
  say('1 empty', [await card().locator('.conv__title').innerText(), await card().locator('.conv__empty').count(), await card().getByRole('button', { name: 'Upload conventions files' }).count(), await card().getByRole('button', { name: 'Copy conventions' }).count()]);
  must('1 empty card, upload only', (await card().locator('.conv__empty').count()) === 1 && (await card().getByRole('button', { name: 'Copy conventions' }).count()) === 0);
  await card().scrollIntoViewIfNeeded(); await shot('26-empty'); await overflow('empty');
  await addFiles([annex, main]); await page.waitForTimeout(1200);
  const c1 = conv()[0];
  say('2 stored', [conv().length, c1 && c1.list, c1 && c1.kit_version, c1 && c1.content.files.map(f => f.name)]);
  say('2 card', [await card().locator('.conv__count').innerText(), await card().locator('.conv__name').allInnerTexts(), await card().locator('.note').innerText()]);
  must('2 one row, archived, kept, main file first', conv().length === 1 && c1.list === 'archived' && c1.content.kept === true && c1.content.files[0].name.startsWith('working-conventions'));
  must('2 own cache key', await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('workbook-conventions-cache') || 'null'); const k = JSON.parse(localStorage.getItem('workbook-kits-cache') || 'null'); return !!c && c.rows.length === 1 && !!k && !k.kits.some(x => x.content && x.content.format === 'tally-conventions'); }));
  await card().scrollIntoViewIfNeeded(); await shot('26-card'); await overflow('card');
  await card().getByRole('button', { name: 'Copy conventions' }).click(); await page.waitForTimeout(300);
  const text = await readClip();
  say('3 copy', [text.split('\n')[0], text.includes('===== working-conventions UPDATED 18Dec26.md'), text.includes('Annex B'), text.indexOf('Rule one') < text.indexOf('End of build'), await card().locator('.note').innerText()]);
  must('3 copy note and both files', text.startsWith('MY WORKING CONVENTIONS') && text.includes('Annex B') && text.indexOf('Rule one') < text.indexOf('End of build'));
  const got = []; page.on('download', d => got.push(d.suggestedFilename()));
  await card().getByRole('button', { name: 'Download files' }).click(); await page.waitForTimeout(1200);
  say('4 download', [got, await card().locator('.note').innerText()]);
  must('4 two downloads', got.length === 2);
  await addFiles([pdf]); await page.waitForTimeout(500);
  say('5 bad file', [await card().locator('.note').innerText(), conv()[0].content.files.length]);
  must('5 pdf refused, files kept', conv()[0].content.files.length === 2);
  // 6 replace only the main file: Annex B stays
  await choose(card().locator('.conv__row').first().getByRole('button', { name: 'Replace' }), [newer]); await page.waitForTimeout(1200);
  say('6 replaced', [conv()[0].kit_version, conv()[0].content.files.map(f => [f.name, f.how || '']), await card().locator('.note').innerText(), await card().locator('.conv__when').allInnerTexts()]);
  must('6 one replaced, annex kept, version 2', conv()[0].kit_version === '2' && conv()[0].content.files.length === 2 && conv()[0].content.files[0].name === 'working-conventions UPDATED 23Dec26.md' && conv()[0].content.files[0].how === 'replaced' && conv()[0].content.files[1].name.startsWith('Annex-B'));
  await card().scrollIntoViewIfNeeded(); await shot('26-replaced'); await overflow('replaced');
  // 6b remove needs two taps
  await card().locator('.conv__row').nth(1).getByRole('button', { name: 'Remove' }).click(); await page.waitForTimeout(200);
  say('6b armed', [await card().locator('.conv__act--armed').innerText(), conv()[0].content.files.length]);
  must('6b first tap only arms', conv()[0].content.files.length === 2);
  await card().scrollIntoViewIfNeeded(); await shot('26-armed');
  await card().locator('.conv__act--armed').click(); await page.waitForTimeout(1200);
  say('6b removed', [conv()[0].content.files.map(f => f.name), await card().locator('.note').innerText()]);
  must('6b annex removed', conv()[0].content.files.length === 1 && conv()[0].kit_version === '3');
  // 6c add it back
  await addFiles([annex]); await page.waitForTimeout(1200);
  say('6c added', [conv()[0].content.files.map(f => [f.name, f.how]), await card().locator('.note').innerText()]);
  must('6c annex back at the end', conv()[0].content.files.length === 2 && conv()[0].content.files[1].name.startsWith('Annex-B') && conv()[0].content.files[1].how === 'added');
  // another device uploads meanwhile
  conv()[0].kit_version = '9'; conv()[0].content = { ...conv()[0].content, files: [{ name: 'from-mac.md', text: 'x' }] };
  await addFiles([main]); await page.waitForTimeout(1500);
  say('7 stale', [conv()[0].kit_version, conv()[0].content.files.map(f => f.name), await card().locator('.note').innerText(), await card().locator('.conv__name').allInnerTexts()]);
  must('7 stale refused, newest shown', conv()[0].kit_version === '9' && (await card().locator('.conv__name').allInnerTexts()).join() === 'from-mac.md');
  // lists never show it
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  say('8 tabs', await page.locator('.tabs button, .tabs [role=tab]').allInnerTexts());
  await page.getByRole('tab', { name: /Archived/ }).click().catch(() => page.getByRole('button', { name: /Archived/ }).click());
  await page.waitForTimeout(300);
  say('8 archived', await page.locator('.kit').allInnerTexts().then(a => a.map(x => x.split('\n')[0])));
  must('8 not in Archived', !(await page.locator('.kit').allInnerTexts()).some(x => /Working Conventions/.test(x)));
  await page.getByRole('tab', { name: /Roadmap/ }).click().catch(() => page.getByRole('button', { name: /Roadmap/ }).click());
  await page.waitForTimeout(300);
  say('8 roadmap', await page.locator('.kit').count());
  must('8 not in Roadmap', (await page.locator('.kit').count()) === 0);
  await shot('26-lists', true); await overflow('lists');
  // offline: copy works from the phone's copy, upload waits
  mode = 'down'; await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 20000 });
  await page.getByRole('tab', { name: /Active/ }).click().catch(() => {});
  await toNew();
  say('9 offline', [await card().locator('.conv__name').allInnerTexts(), await card().locator('.conv__upload').isDisabled(), await card().locator('.conv__hint').innerText()]);
  await card().getByRole('button', { name: 'Copy conventions' }).click(); await page.waitForTimeout(300);
  say('9 offline copy', (await readClip()).includes('from-mac.md'));
  must('9 offline copy', (await readClip()).includes('from-mac.md'));
  mode = 'ok';
  await page.evaluate(() => localStorage.setItem('workbook-lang', 'de')); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await page.locator('.bar').getByRole('button', { name: /Neues Kit|New kit/ }).click(); await page.waitForSelector('.way--conv');
  say('10 de', [await card().locator('.conv__title').innerText(), await card().locator('.conv__body').innerText(), await card().locator('button').allInnerTexts()]);
  await card().scrollIntoViewIfNeeded(); await shot('26-de'); await overflow('de');
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
