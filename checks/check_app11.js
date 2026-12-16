// Walks kit versions: a newer kit file replaces a kit you have (Step 4e) against a stand-in database.
// Usage: node check_app11.js BASE_URL OUTPUT_DIR STORAGE_REF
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
  const clip = text => page.evaluate(t => navigator.clipboard.writeText(t), text);
  const newKit = async () => { await page.locator('.bar__new').click(); await page.waitForSelector('.way'); };
  const problem = () => page.locator('.way__problem').innerText();
  const v = (version, phases) => JSON.stringify({ format: 'tally-kit', format_version: 1, id: 'shelf-kit', title: 'Shelf kit', version, language: 'en', source: 'Claude Chat', phases });
  const P1 = { key: '1', title: 'Cut the parts', steps: [{ key: '1a', text: 'Measure the wall.' }, { key: '1b', text: 'Mark the board.' }, { key: '1c', text: 'Cut along the line.' }], checkpoint: { key: 'C1', text: 'Both parts are the same length.' } };
  const P2 = { key: '2', title: 'Sand the edges', steps: [{ key: '2a', text: 'Sand with 120 grit.' }] };
  const P3 = { key: '3', title: 'Hang it', steps: [{ key: '3a', text: 'Drill two holes.' }, { key: '3b', text: 'Screw it to the wall.' }] };
  // the kit as you have it: v1.0, with 1b, 2a and C1 ticked and a note on big step 2
  const old = JSON.parse(v('1.0', [P1, P2, P3]));
  kits.push({ id: 'k1', title: 'Shelf kit', kit_version: '1.0', source: 'Claude Chat', language: 'en', list: 'archived', group_name: 'Workshop', updated_at: '2026-12-10T10:00:00Z', content: old });
  ticks.push({ kit_id: 'k1', step_key: '1b' }, { kit_id: 'k1', step_key: '2a' }, { kit_id: 'k1', step_key: 'C1' });
  notes.push({ kit_id: 'k1', phase_key: '2', body: 'Used the orbital sander' });
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');

  // 1 the same version again is turned down; an older one too
  await newKit(); await clip(v('1.0', [P1, P2, P3])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForTimeout(300);
  say('1 same version', await problem());
  await clip(v('0.9', [P1])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForTimeout(300);
  say('1 older version', await problem());

  // 2 v1.1: 1b removed, 1c changed, 1d new, big step 2 removed, 3c new
  const P1b = { ...P1, steps: [{ key: '1a', text: 'Measure the wall.' }, { key: '1c', text: 'Cut along the line with the fine blade.' }, { key: '1d', text: 'Label both parts.' }] };
  const P3b = { ...P3, steps: [...P3.steps, { key: '3c', text: 'Check it is level.' }] };
  await clip(v('1.1', [P1b, P3b])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  say('2 found card', await page.innerText('.found'));
  await overflow('found 390'); await shot('e2-found');
  await page.getByRole('button', { name: 'Update kit' }).click(); await page.waitForSelector('.phase', { timeout: 8000 });
  say('2 sent fields', lastPatch && Object.keys(lastPatch).sort());
  say('2 server row: version, list, group, title', [kits[0].kit_version, kits[0].list, kits[0].group_name, kits[0].title]);
  say('2 band', await page.innerText('.kupdate'));
  say('2 phases', await page.locator('.phase__title').allInnerTexts());
  say('2 big step 1 lines', await page.locator('.phase').first().locator('.step').evaluateAll(els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim())));
  say('2 removed 1b still ticked, disabled', await page.locator('.step--gone input').first().evaluate(e => [e.checked, e.disabled]));
  say('2 gone big step: label, lines, note', [await page.locator('.phase--gone .phase__label').innerText(), await page.locator('.phase--gone .step').allInnerTexts(), await page.locator('.phase--gone .notes__kept').innerText()]);
  say('2 counts per big step', await page.locator('.phase__count').allInnerTexts());
  await overflow('kit 390'); await shot('e2-kit', true);
  await page.setViewportSize({ width: 320, height: 640 }); await overflow('kit 320'); await shot('e2-kit-320', true); await page.setViewportSize({ width: 390, height: 844 });
  // ticks still work on a new line
  await page.locator('.step', { hasText: 'Label both parts' }).locator('input').check(); await page.waitForTimeout(400);
  say('2 tick on new line sent', ticks.filter(x => x.kit_id === 'k1').map(x => x.step_key).sort());
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  say('2 list: archived tab still holds it', [await page.locator('.tab', { hasText: 'Archived' }).innerText()]);
  await page.locator('.tab', { hasText: 'Archived' }).click(); say('2 card', await page.locator('.kit').first().innerText());

  // 3 v1.2: 1b stays crossed out from v1.1, 3b removed now, 2 comes back
  const P3c = { ...P3, steps: [{ key: '3a', text: 'Drill two holes.' }, { key: '3c', text: 'Check it is level.' }] };
  await newKit(); await clip(v('1.2', [P1b, P2, P3c])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  say('3 found counts', await page.innerText('.found__facts'));
  await page.getByRole('button', { name: 'Update kit' }).click(); await page.waitForSelector('.phase', { timeout: 8000 });
  say('3 band', await page.innerText('.kupdate'));
  say('3 phases', await page.locator('.phase__title').allInnerTexts());
  say('3 gone lines', await page.locator('.step--gone').allInnerTexts());
  say('3 tags', await page.locator('.vtag').allInnerTexts());
  say('3 note back on big step 2', await page.locator('#phase-2 .notes__box').inputValue());

  say('3 tags with back', await page.locator('.vtag').allInnerTexts());

  // 4 the update after a lost answer: sent again, one row
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  loseNext = 1; await newKit(); await clip(v('1.3', [P1b, P2, P3c])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Update kit' }).click(); await page.waitForSelector('.phase', { timeout: 20000 });
  say('4 lost answer: rows, version', [kits.length, kits[0].kit_version]);

  // 4b every answer lost: the kit still opens once the list holds the new version
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  loseNext = 3; await newKit(); await clip(v('1.3.1', [P1b, P2, P3c])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Update kit' }).click(); await page.waitForSelector('.phase', { timeout: 40000 });
  say('4b every answer lost: opened, version, notice', [await page.locator('.kupdate').innerText(), kits[0].kit_version, await page.locator('.note--red').count()]);
  loseNext = 0;

  // 4c changed on another phone meanwhile: turned down, nothing overwritten
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  kits[0].kit_version = '7.0'; await newKit(); await clip(v('2.0', [P1b, P3c])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Update kit' }).click(); await page.waitForTimeout(1500);
  say('4c stale: notice, server version', [await page.locator('.note--red').first().innerText(), kits[0].kit_version]);
  kits[0].kit_version = '1.3.1'; await page.getByRole('button', { name: 'Back' }).click(); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');

  // 4d versions: 1.3.10 as a bare number is newer than 1.3.1; 1.3.1.0 is the same as 1.3.1
  await newKit(); await clip(v('1.3.1.0', [P1b, P2, P3c])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForTimeout(300);
  say('4d 1.3.1.0 vs 1.3.1', await problem());
  await clip(v('1.3.1-beta', [P1b, P2, P3c])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForTimeout(300);
  say('4d 1.3.1-beta vs 1.3.1', await problem());
  // a changed command box counts as changed
  const P3d = { ...P3c, steps: [{ key: '3a', text: 'Drill two holes.', boxes: [{ label: 'Bit', text: '6 mm' }] }, { key: '3c', text: 'Check it is level.' }] };
  await clip(v('1.3.2', [P1b, P2, P3d])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  say('4d box change counted', await page.innerText('.found__facts'));
  await page.getByRole('button', { name: 'Cancel' }).click(); await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');

  // 5 German
  await page.locator('.strip__lang', { hasText: 'DE' }).click();
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  await clip(v('1.4', [P1b, P3c])); await page.getByRole('button', { name: 'Einfügen' }).click(); await page.waitForSelector('.found');
  say('5 German found', await page.innerText('.found')); await page.setViewportSize({ width: 320, height: 640 }); await overflow('found de 320'); await shot('e5-de-found');
  await page.getByRole('button', { name: 'Kit aktualisieren' }).click(); await page.waitForSelector('.phase', { timeout: 8000 });
  say('5 German band, tags', [await page.innerText('.kupdate'), await page.locator('.vtag').allInnerTexts(), await page.locator('.phase--gone .phase__label').allInnerTexts()]);
  await overflow('kit de 320'); await shot('e5-de-kit', true);
  await page.setViewportSize({ width: 390, height: 844 });

  // 6 Export carries the note on a removed big step
  await page.locator('.strip__lang', { hasText: 'EN' }).click();
  await page.locator('.kexport').click(); await page.waitForSelector('.sheet');
  say('6 export end', (await page.locator('.sheet pre').innerText()).split('\n').slice(-4));
  await page.keyboard.press('Escape');

  // 7 order kept over several updates: v2.1 drops 1c (after 1b, crossed out), v2.2 drops 1a
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  await newKit(); await clip(v('2.1', [{ ...P1b, steps: [{ key: '1a', text: 'Measure the wall.' }, { key: '1d', text: 'Label both parts.' }] }, P3c])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Update kit' }).click(); await page.waitForSelector('.phase', { timeout: 8000 }); await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  await newKit(); await clip(v('2.2', [{ ...P1b, steps: [{ key: '1d', text: 'Label both parts.' }] }, P3c])); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Update kit' }).click(); await page.waitForSelector('.phase', { timeout: 8000 });
  say('7 big step 1 order', await page.locator('.phase').first().locator('.chip').allInnerTexts());
  say('7 big step order', await page.locator('.phase__title').allInnerTexts());

  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
