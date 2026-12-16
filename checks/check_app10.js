// Walks kept group names, Rename and Delete for groups (Step 4g) against a stand-in database.
// Usage: node check_app10.js BASE_URL OUTPUT_DIR STORAGE_REF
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
  let kits = [], ticks = [], notes = []; let lastIn = null; let patchDelay = 0; let mode = 'ok'; let nextId = 1; const calls = []; let noteDelay = 0; let noteFailNext = 0; let loseNext = 0; let brokenLine = false; const healthCalls = []; const callLog = []; const t00 = Date.now();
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
      if (m === 'PATCH' && url.searchParams.get('group_name')) {
        const raw = url.searchParams.get('group_name');
        const list = raw.startsWith('in.(') ? [...raw.slice(4, -1).matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)].map(x => x[1] !== undefined ? x[1].replace(/\\(.)/g, '$1') : x[2]) : [raw.replace('eq.', '')];
        lastIn = list; if (patchDelay) await new Promise(r => setTimeout(r, patchDelay));
        const b = body(); const hit = kits.filter(x => list.includes(x.group_name)); hit.forEach(x => Object.assign(x, b)); return json(200, hit.map(x => ({ id: x.id })));
      }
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


  const editBtn = () => page.locator('.gedit');
  const rows = () => page.locator('.grow__name').allInnerTexts();
  const rowOf = name => page.locator('.grow', { has: page.locator('.grow__name', { hasText: new RegExp('^' + name + '$') }) });
  kits.push(kit('a', 'Alpha kit', '2026-12-16T12:00:00Z', 'Laser'), kit('b', 'Bravo kit', '2026-12-15T12:00:00Z', 'Laser'), kit('c', 'Charlie kit', '2026-12-14T12:00:00Z', null));
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  say('1 start', await layout());

  // 2 a group made, then left empty, stays on offer
  await openGroup('Charlie kit'); await page.locator('.gname').fill('Tests'); await save(); await page.waitForTimeout(300);
  await openGroup('Charlie kit'); await pick('No group'); await save(); await page.waitForTimeout(300);
  say('2 Tests now empty: headings', await heads());
  await openGroup('Charlie kit'); say('2 options still offer Tests', await options());
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit'); await openGroup('Charlie kit');
  say('2 after closing and opening the app', await options());

  // 3 Edit groups: the list
  await editBtn().click(); say('3 edit mode: title, names', [await page.innerText('.sheet__title'), await rows()]);
  await overflow('edit 390'); await shot('n3-edit');

  // 4 rename a group that two kits carry
  const before = patches();
  await rowOf('Laser').getByRole('button', { name: 'Rename Laser' }).click(); await page.locator('.grow--open .gname').fill('  Laser   shop '); await page.locator('.grow--open .gname').press('Enter'); await page.waitForTimeout(400);
  say('4 renamed: names, kits on server, requests', [await rows(), kits.filter(k => k.group_name === 'Laser shop').length, patches() - before]);
  await rowOf('Laser shop').getByRole('button', { name: 'Rename Laser shop' }).click(); await page.locator('.grow--open .gname').fill(''); await page.locator('.grow--open').getByRole('button', { name: 'Save' }).click();
  say('4 empty name refused', await page.innerText('.gproblem'));
  await page.locator('.grow--open .gname').fill('Laser Shop'); await page.locator('.grow--open').getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(400);
  say('4 new capitals only', [await rows(), kits.filter(k => k.group_name === 'Laser Shop').length]);
  await page.locator('.sheet').getByRole('button', { name: 'Done' }).click(); await page.locator('.sheet').getByRole('button', { name: 'Cancel' }).click();
  say('4 list headings', await layout());

  // 5 delete the empty group: no request
  await openGroup('Charlie kit'); await editBtn().click(); const b5 = patches();
  await rowOf('Tests').getByRole('button', { name: 'Delete the group Tests' }).click(); say('5 question', await page.innerText('.grow__q'));
  await page.locator('.grow--open').getByRole('button', { name: 'Delete' }).click(); await page.waitForTimeout(300);
  say('5 Tests deleted: names, requests', [await rows(), patches() - b5]);

  // 6 delete a group that kits carry: they go to No group, the kits stay
  await rowOf('Laser Shop').getByRole('button', { name: 'Delete the group Laser Shop' }).click(); say('6 question', await page.innerText('.grow__q'));
  await page.locator('.grow--open').getByRole('button', { name: 'Delete' }).click(); await page.waitForTimeout(400);
  say('6 after delete: names, kits on server', [await rows(), kits.map(k => k.title + '=' + k.group_name), await page.innerText('.sheet .sheet__body')]);
  await page.locator('.sheet').getByRole('button', { name: 'Done' }).click(); say('6 back in pick mode: options', await options()); await page.keyboard.press('Escape');
  say('6 list', [await heads(), await titles()]);

  // 7 refused rename shows the notice and the truth
  await openGroup('Alpha kit'); await page.locator('.gname').fill('Keep'); await save(); await page.waitForTimeout(300);
  mode = 'savefail'; await openGroup('Alpha kit'); await editBtn().click();
  await rowOf('Keep').getByRole('button', { name: 'Rename Keep' }).click(); await page.locator('.grow--open .gname').fill('Kept'); await page.locator('.grow--open .gname').press('Enter'); await page.waitForTimeout(800);
  mode = 'ok';
  say('7 refused rename: notice in box, row still open, names', [await page.locator('.sheet .gproblem').count() ? await page.innerText('.sheet .gproblem') : 'none', await page.locator('.grow--open .gname').count(), await rows()]);
  await page.keyboard.press('Escape'); say('7 Escape closes the row only', [await page.locator('.sheet').count(), await page.locator('.grow--open').count()]);
  await page.locator('.sheet').getByRole('button', { name: 'Done' }).click(); say('7 choice still Keep', await page.locator('.gopt input:checked + span').innerText());
  await page.keyboard.press('Escape');
  say('7 refused rename: kit on server, heading', [kits.find(k => k.id === 'a').group_name, await heads()]);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');

  // 11 a group only kits carried (made before 4g, or by import) stays once empty
  await page.evaluate(() => localStorage.removeItem('workbook-group-names'));
  kits.find(k => k.id === 'b').group_name = 'Old shelf'; await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  await openGroup('Bravo kit'); await pick('No group'); await save(); await page.waitForTimeout(400);
  await openGroup('Bravo kit'); say('11 Old shelf still offered', await options()); await page.keyboard.press('Escape');

  // 12 two spellings count as one group
  kits.find(k => k.id === 'b').group_name = 'laser'; kits.find(k => k.id === 'c').group_name = 'Laser'; await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  await openGroup('Charlie kit'); await editBtn().click(); say('12 names', await rows());
  const laserRow = page.locator('.grow', { has: page.locator('.grow__name', { hasText: /^laser$/i }) });
  await laserRow.getByRole('button', { name: /^Delete the group/ }).click(); say('12 question counts both', await page.innerText('.grow__q'));
  await page.locator('.grow--open').getByRole('button', { name: 'Delete' }).click(); await page.waitForTimeout(400);
  say('12 sent spellings, kits on server, names', [lastIn && [...lastIn].sort(), kits.map(k => k.title + '=' + k.group_name), await rows()]);
  await page.locator('.sheet').getByRole('button', { name: 'Done' }).click();
  say('12 choice after deleting the kit\'s own group', await page.locator('.gopt input:checked + span').innerText()); await page.keyboard.press('Escape');

  // 13 delete of a group you ticked but did not save: the choice goes back to the kit's own group
  await openGroup('Alpha kit'); await page.locator('.gname').fill('Spare'); await save(); await page.waitForTimeout(300);
  await openGroup('Charlie kit'); await page.locator('.gname').fill('Bench'); await save(); await page.waitForTimeout(300);
  await openGroup('Charlie kit'); await pick('Spare'); await editBtn().click();
  await rowOf('Spare').getByRole('button', { name: 'Delete the group Spare' }).click(); await page.locator('.grow--open').getByRole('button', { name: 'Delete' }).click(); await page.waitForTimeout(400);
  await page.locator('.sheet').getByRole('button', { name: 'Done' }).click();
  say('13 choice back to Bench, focus on title', [await page.locator('.gopt input:checked + span').innerText(), await page.evaluate(() => document.activeElement?.className)]);
  await page.keyboard.press('Escape');

  // 14 locked while a delete is saving: nothing is left on the phone
  patchDelay = 2500;
  await openGroup('Charlie kit'); await editBtn().click();
  await rowOf('Bench').getByRole('button', { name: 'Delete the group Bench' }).click(); await page.locator('.grow--open').getByRole('button', { name: 'Delete' }).click();
  await page.waitForTimeout(200); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Lock', exact: true }).click(); await page.locator('.sheet .btn--red, .sheet .btn--amber').last().click();
  await page.waitForTimeout(3500); patchDelay = 0;
  say('14 after the late answer: kept names, kit copy', await page.evaluate(() => [localStorage.getItem('workbook-group-names'), localStorage.getItem('workbook-kits-cache')]));
  await page.evaluate((k) => {
    const far = Math.floor(Date.now() / 1000) + 3600 * 24 * 365;
    localStorage.setItem(k, JSON.stringify({ access_token: 'local-check', refresh_token: 'local-check', token_type: 'bearer', expires_in: 3600, expires_at: far,
      user: { id: '00000000-0000-0000-0000-000000000000', aud: 'authenticated', role: 'authenticated', email: 'you@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }));
  }, 'sb-' + ref + '-auth-token');
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');

  // 8 offline: edit buttons off
  mode = 'down'; await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.kit', { timeout: 15000 });
  say('8 offline: pills disabled', await page.locator('.gpill').evaluateAll(els => els.every(e => e.disabled))); mode = 'ok';
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForSelector('.note', { state: 'detached', timeout: 15000 });

  // 9 German and 320 (steps 13 and 14 left no group: make one first)
  await openGroup('Alpha kit'); await page.locator('.gname').fill('Keep'); await save(); await page.waitForTimeout(300);
  await page.locator('.strip__lang', { hasText: 'DE' }).click(); await page.setViewportSize({ width: 320, height: 640 });
  await openGroup('Alpha kit'); say('9 German link', await editBtn().innerText()); await editBtn().click();
  say('9 German edit', [await page.innerText('.sheet__title'), await page.innerText('.sheet .sheet__body'), await page.locator('.gact').allInnerTexts()]);
  await page.locator('.gact').nth(1).click(); say('9 German question', await page.innerText('.grow__q'));
  await overflow('edit de 320'); await shot('n9-de-320'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 }); await page.locator('.strip__lang', { hasText: 'EN' }).click();

  // 10 locking the app forgets the kept names on this phone
  await page.evaluate(() => console.log('kept before lock: ' + localStorage.getItem('workbook-group-names')));
  const keptBefore = await page.evaluate(() => localStorage.getItem('workbook-group-names'));
  await page.getByRole('button', { name: 'Lock', exact: true }).click(); await page.locator('.sheet .btn--red, .sheet .btn--amber').last().click(); await page.waitForTimeout(500);
  say('10 kept names before lock, after lock', [keptBefore, await page.evaluate(() => localStorage.getItem('workbook-group-names'))]);

  say('calls', [...new Set(calls)].join(', '));
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
