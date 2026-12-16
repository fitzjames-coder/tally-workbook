// Walks groups on the kit list (move in, between, out; import into a group) against a stand-in database.
// Usage: node check_app9.js BASE_URL OUTPUT_DIR STORAGE_REF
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

  // 1 no groups: the list looks as before
  kits.push(kit('a', 'Alpha kit', '2026-12-16T12:00:00Z', null), kit('b', 'Bravo kit', '2026-12-15T12:00:00Z', null), kit('c', 'Charlie kit', '2026-12-14T12:00:00Z', null));
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  say('1 no groups: headings, order, pills', [await heads(), await titles(), await page.locator('.gpill').allInnerTexts()]);
  await overflow('list 390'); await shot('g1-no-groups');

  // 2 a new group from "+ Group"
  await openGroup('Bravo kit'); say('2 box: title, kit, options', [await page.innerText('.sheet__title'), await page.innerText('.sheet__body'), await options()]);
  await save(); say('2 Save with nothing changed: box closed, nothing sent', [await page.locator('.sheet').count(), patches()]);
  await openGroup('Bravo kit'); await pick('New group'); await save(); await page.waitForSelector('.gproblem'); say('2 New group with no name', await page.innerText('.gproblem'));
  await page.locator('.gname').fill('  TALLY   DECK '); say('2 typing chose New group, problem gone', [await page.locator('.gopt', { hasText: 'New group' }).locator('input').isChecked(), await page.locator('.gproblem').count()]);
  await save(); await page.waitForSelector('.ghead'); await page.waitForTimeout(200);
  say('2 after Save: layout, stored name', [await layout(), kits.find(k => k.id === 'b').group_name]);
  await overflow('groups 390'); await shot('g2-one-group');

  // 3 another kit into the same group, written in small letters
  await openGroup('Charlie kit'); await page.locator('.gname').fill('tally deck'); await save(); await page.waitForTimeout(300);
  say('3 small letters join the same group', [await layout(), kits.find(k => k.id === 'c').group_name]);

  // 4 an existing group from the list, and moving between groups
  await openGroup('Alpha kit'); say('4 options now', await options()); await page.locator('.gname').fill('Laser test corner'); await save(); await page.waitForTimeout(300);
  say('4 two groups', await layout());
  await openGroup('Charlie kit'); say('4 Charlie box: checked option', await page.locator('.gopt input:checked').evaluate(el => el.parentElement.textContent));
  await pick('Laser test corner'); await save(); await page.waitForTimeout(300);
  say('4 Charlie moved to the other group', await layout());

  // 5 out of every group, and an empty group disappears
  await openGroup('Bravo kit'); await pick('No group'); await save(); await page.waitForTimeout(300);
  say('5 Bravo out: TALLY DECK gone', [await layout(), kits.find(k => k.id === 'b').group_name]);
  await openGroup('Bravo kit'); say('5 options no longer list TALLY DECK', await options()); await page.keyboard.press('Escape'); say('5 Escape closes', await page.locator('.sheet').count());

  // 6 deleting one kit leaves the rest of its group
  await card('Charlie kit').getByRole('button', { name: 'Delete' }).click(); await page.locator('.sheet .btn--red').click(); await page.waitForTimeout(300);
  say('6 after deleting Charlie', await layout());

  // 7 sort applies inside and across groups
  ticks.push({ kit_id: 'b', step_key: 'ba' }, { kit_id: 'b', step_key: 'bb' });
  kits.push(kit('d', 'Delta kit', '2026-12-13T12:00:00Z', 'Laser test corner'));
  ticks.push({ kit_id: 'd', step_key: 'da' });
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  say('7 newest first', await layout());
  await page.locator('.sort').click(); say('7 least done first', [await page.locator('.sort').innerText(), await layout()]);
  await page.locator('.sort').click(); say('7 most done first', [await page.locator('.sort').innerText(), await layout()]);
  await page.locator('.sort').click();

  // 8 other lists: a pinned kit keeps its group
  await card('Delta kit').getByRole('button', { name: 'Pin' }).click(); await page.waitForTimeout(300);
  await page.getByRole('button', { name: /Pinned/ }).click(); say('8 Pinned list', await layout()); await page.getByRole('button', { name: /Active/ }).click();

  // 9 the open kit shows its group; the Ask block is unchanged
  await card('Alpha kit').locator('.kit__open').click(); await page.waitForSelector('.phase');
  say('9 kit head group', await page.locator('.khead__group').innerText()); await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');

  // 10 a refused save shows the notice and the server's truth
  mode = 'savefail'; await openGroup('Bravo kit'); await page.locator('.gname').fill('Will fail'); await save(); await page.waitForSelector('.note--red');
  say('10 refused: notice, layout, stored', [await page.innerText('.note--red'), await layout(), kits.find(k => k.id === 'b').group_name]); mode = 'ok';

  // 11 import a kit file that names a group, in other capitals
  await page.getByRole('button', { name: 'New kit' }).click(); await page.waitForSelector('.way');
  const k = { format: 'tally-kit', format_version: 1, id: 'echo', title: 'Echo kit', version: '1.0', language: 'en', group: '  laser TEST corner ', phases: [{ key: '1', title: 'Step', steps: [{ key: '1a', text: 'Do it' }] }] };
  await page.locator('.way__file').setInputFiles({ name: 'echo.kit.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(k)) });
  await page.waitForSelector('.found'); await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.tabs');
  say('11 imported kit filed into the existing group', [await layout(), kits.find(x => x.content.id === 'echo').group_name]);

  // 12 offline: pills switched off
  mode = 'down'; await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.kit', { timeout: 15000 });
  say('12 offline: headings kept, pills disabled', [await heads(), await page.locator('.gpill').evaluateAll(els => els.every(e => e.disabled))]); mode = 'ok';
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForSelector('.note', { state: 'detached', timeout: 15000 });

  // 13 German and the narrow phone, with a long name
  await openGroup('Bravo kit'); await page.locator('.gname').fill('A very long group name that goes on and on to sixty chars xx'); await save(); await page.waitForTimeout(300);
  say('13 long name stored, length', [kits.find(x => x.id === 'b').group_name, kits.find(x => x.id === 'b').group_name.length]);
  await page.locator('.strip__lang', { hasText: 'DE' }).click(); await page.setViewportSize({ width: 320, height: 640 });
  say('13 German headings and pills', [await heads(), await page.locator('.gpill').allInnerTexts()]);
  await overflow('list de 320'); await shot('g13-de-320', true);
  await openGroup('Alpha kit'); say('13 German box', [await page.innerText('.sheet__title'), await options(), await page.locator('.gname').getAttribute('placeholder'), await page.locator('.sheet .btn--amber').innerText()]);
  await overflow('box de 320'); await shot('g13-box-de-320'); await page.keyboard.press('Escape');

  // 14 Return on the keyboard saves, and the + Group pill is named for screen readers
  await page.setViewportSize({ width: 390, height: 844 }); await page.locator('.strip__lang', { hasText: 'EN' }).click();
  say('14 + Group name', await page.locator('.gpill--add').count() ? await page.locator('.gpill--add').first().getAttribute('aria-label') : 'no + Group pill on screen');
  await openGroup('Alpha kit'); say('14 focus on open', await page.evaluate(() => document.activeElement.closest('.gopt')?.textContent));
  await page.locator('.gname').fill('Return group 😀'); await page.locator('.gname').press('Enter'); await page.waitForTimeout(300);
  say('14 Return saved', [await page.locator('.sheet').count(), kits.find(x => x.id === 'a').group_name]);

  // 15 card height: pill in the bottom row
  kits.find(x => x.id === 'a').group_name = null; await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  const heights = async () => page.locator('.kit').evaluateAll(els => els.map(el => el.querySelector('.kit__title').textContent + ' ' + Math.round(el.getBoundingClientRect().height) + 'px, bottom row ' + Math.round(el.querySelector('.kit__acts').getBoundingClientRect().height) + 'px'));
  for (const [w, lang] of [[430, 'DE'], [390, 'EN'], [390, 'DE'], [375, 'DE'], [360, 'DE'], [320, 'EN'], [320, 'DE']]) {
    await page.setViewportSize({ width: w, height: 844 }); await page.locator('.strip__lang', { hasText: lang }).click(); await page.waitForTimeout(150);
    say('15 ' + w + ' ' + lang + ' card heights', await heights()); await overflow('cards ' + w + ' ' + lang);
    await shot('g15-' + w + '-' + lang);
  }
  await page.setViewportSize({ width: 390, height: 844 }); await page.locator('.strip__lang', { hasText: 'EN' }).click();

  say('calls', [...new Set(calls)].join(', '));
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
