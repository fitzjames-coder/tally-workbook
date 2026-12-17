// Walks Share: a kit file with ticks and notes, and importing one (Step 6a) against a stand-in database.
// Usage: node check_app13.js BASE_URL OUTPUT_DIR STORAGE_REF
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
    const body = () => { const b = JSON.parse(req.postData()); return Array.isArray(b) ? b[0] : b; }; const all = () => { const b = JSON.parse(req.postData()); return Array.isArray(b) ? b : [b]; };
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
      if (m === 'POST') { for (const b of all()) { if (!kits.some(k => k.id === b.kit_id)) return json(403, { code: '42501', message: 'row-level security' }); if (!ticks.some(x => x.kit_id === b.kit_id && x.step_key === b.step_key)) ticks.push({ kit_id: b.kit_id, step_key: b.step_key }); } return empty(201); }
      if (m === 'DELETE') { const k = eq('kit_id'), sk = eq('step_key'); ticks = ticks.filter(x => !(x.kit_id === k && x.step_key === sk)); return empty(204); }
    }
    if (table === 'workbook_notes') {
      if (m === 'GET') return json(200, page_(notes));
      if (m === 'POST' && noteDelay) await new Promise(r => setTimeout(r, noteDelay));
      if (m === 'POST' && noteFailNext > 0) { noteFailNext--; return json(500, { message: 'stand-in failure' }); }
      if (m === 'POST') { for (const b of all()) { if (!kits.some(k => k.id === b.kit_id)) return json(409, { code: '23503', message: 'foreign key' }); const old = notes.find(x => x.kit_id === b.kit_id && x.phase_key === b.phase_key); if (old) old.body = b.body; else notes.push({ kit_id: b.kit_id, phase_key: b.phase_key, body: b.body }); } return empty(201); }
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
  // The phone's share sheet, stood in: it keeps the file it was handed.
  await page.addInitScript(() => {
    window.__shared = null;
    navigator.canShare = (d) => !!(d && d.files && d.files.length);
    navigator.share = async (d) => { window.__shared = { name: d.files[0].name, type: d.files[0].type, text: await d.files[0].text() }; };
  });
  const raw = fs.readFileSync(path.join(__dirname, '..', 'docs', 'examples', 'picture-test.kit.json'), 'utf8');
  const pk = JSON.parse(raw);
  kits.push({ id: 'k1', title: pk.title, kit_version: '1.0', source: 'Claude Chat', language: 'en', list: 'active', group_name: null, updated_at: '2026-12-16T10:00:00Z',
    content: { ...pk, update: { from: '0.9', to: '1.0', at: '2026-12-16T10:00:00Z', added: [], changed: [], back: [] }, removed: [{ key: '1z', kind: 'step', text: 'Old line', phase: '1', phase_title: 'Look at the plan', after: null, version: '1.0' }] } });
  ticks.push({ kit_id: 'k1', step_key: '1a' }, { kit_id: 'k1', step_key: '1z' });
  notes.push({ kit_id: 'k1', phase_key: '1', body: 'Brackets need 6 mm screws' });
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');

  // 1 the Share box and the file it makes
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase');
  await page.getByRole('button', { name: 'Share kit' }).first().click(); await page.waitForSelector('.sheet');
  say('1 box', await page.innerText('.sheet'));
  await overflow('share 390'); await shot('s1-box');
  await page.setViewportSize({ width: 320, height: 640 }); await overflow('share 320'); await shot('s1-box-320'); await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Make kit file' }).click(); await page.waitForTimeout(500);
  const shared = await page.evaluate(() => window.__shared);
  const file = JSON.parse(shared.text);
  say('1 file name, type', [shared.name, shared.type]);
  say('1 file keys', Object.keys(file));
  say('1 progress', file.progress);
  say('1 pictures kept', Object.keys(file.pictures || {}));
  say('1 status', await page.locator('.sheet .copied').innerText());
  // the file reads back as the same kit
  await page.getByRole('button', { name: 'Close' }).click();
  // a note typed but not saved yet goes into the file as typed
  noteDelay = 4000;
  await page.locator('#phase-1 .notes__box').fill('Brackets need 6 mm screws, and plugs');
  await page.getByRole('button', { name: 'Share kit' }).first().click(); await page.getByRole('button', { name: 'Make kit file' }).click(); await page.waitForTimeout(400);
  say('1b unsent note in file', JSON.parse((await page.evaluate(() => window.__shared)).text).progress.notes);
  await page.getByRole('button', { name: 'Close' }).click(); noteDelay = 0; await page.waitForTimeout(4500);

  // 2 no file sharing on this phone: it is saved as a download
  await page.evaluate(() => { navigator.canShare = () => false; });
  const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
  await page.getByRole('button', { name: 'Share kit' }).first().click(); await page.getByRole('button', { name: 'Make kit file' }).click();
  const d = await dl; say('2 download', [d ? d.suggestedFilename() : null, await page.locator('.sheet .copied').innerText()]);
  // copy as text
  await page.getByRole('button', { name: 'Copy as text instead' }).click(); await page.waitForTimeout(300);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  say('2 copied text is the file', [JSON.parse(copied).id, !!JSON.parse(copied).progress, await page.locator('.sheet .copied').innerText()]);
  await page.getByRole('button', { name: 'Close' }).click();

  // 3 import the shared file on a phone that doesn't have the kit
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  kits = []; ticks = []; notes = [];
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await newKit(); await clip(shared.text); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  say('3 found', await page.innerText('.found'));
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.kit', { timeout: 8000 }); await page.waitForTimeout(500);
  const nk = kits[0];
  say('3 server: kit, app fields, ticks, notes', [nk && nk.title, nk && Object.keys(nk.content).filter(k => ['update', 'removed', 'removed_phases', 'progress'].includes(k)), ticks.map(x => x.step_key), notes.map(x => x.body)]);
  say('3 card', await page.locator('.kit').first().innerText());
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase');
  say('3 open: ticked, note', [await page.locator('.step input:checked').count(), await page.locator('#phase-1 .notes__box').inputValue()]);

  // 4 the same kit, newer version, with someone else's ticks: theirs are left out, yours stay
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  const newer = { ...file, version: '1.1', progress: { ticks: ['1b', '1c'], notes: { '1': 'Their note' } } };
  await newKit(); await clip(JSON.stringify(newer)); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  say('4 found', await page.innerText('.found__facts >> nth=-1'));
  await page.getByRole('button', { name: 'Update kit' }).click(); await page.waitForSelector('.phase', { timeout: 8000 });
  say('4 ticks, notes after update', [ticks.map(x => x.step_key), notes.map(x => x.body)]);

  // 5 odd progress in a file: unknown keys and non-text are dropped
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  const odd = { ...file, id: 'odd-progress', title: 'Odd progress', progress: { ticks: ['1a', 'zz', 5, '__proto__'], notes: { '1': 'ok', '9': 'no phase', 'constructor': 'x', '2': 7 } } };
  await newKit(); await clip(JSON.stringify(odd)); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  say('5 found', await page.innerText('.found__facts >> nth=-1'));
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForTimeout(1500);
  const ok = kits.find(k => k.title === 'Odd progress');
  say('5 kept', [ticks.filter(x => x.kit_id === ok.id).map(x => x.step_key), notes.filter(x => x.kit_id === ok.id).map(x => x.phase_key + ':' + x.body)]);

  // 5b the notes write fails once: Import again sends just the ticks and notes
  const retry = { ...file, id: 'retry-progress', title: 'Retry progress' };
  noteFailNext = 1;
  await newKit(); await clip(JSON.stringify(retry)); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForTimeout(2500);
  const rk = () => kits.find(k => k.title === 'Retry progress');
  say('5b after the failed write: on New kit, notice, notes on server', [await page.locator('.found').count(), await page.locator('.note--red').count() ? await page.locator('.note--red').first().innerText() : 'none', notes.filter(x => x.kit_id === rk()?.id).length]);
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.tabs', { timeout: 8000 });
  say('5b after Import again: ticks, notes on server, kits with that title', [ticks.filter(x => x.kit_id === rk().id).map(x => x.step_key), notes.filter(x => x.kit_id === rk().id).map(x => x.body), kits.filter(k => k.title === 'Retry progress').length]);

  // 5c a kit whose pictures are missing on this phone (offline copy) can't be shared yet
  kits.push({ id: 'np', title: 'No pictures here', kit_version: '1.0', source: 'Claude Chat', language: 'en', list: 'active', group_name: null, updated_at: '2026-12-17T00:00:00Z', content: { ...pk, id: 'no-pics', pictures: undefined, pictures_left_out: true } });
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await page.locator('.kit', { hasText: 'No pictures here' }).locator('.kit__open').click(); await page.waitForSelector('.phase');
  await page.getByRole('button', { name: 'Share kit' }).first().click();
  say('5c missing pictures: message, button off', [await page.locator('.sheet .copied').innerText(), await page.getByRole('button', { name: 'Make kit file' }).isDisabled()]);
  await page.keyboard.press('Escape');
  // 5d too big with notes
  noteDelay = 0;
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  await page.locator('.kit', { hasText: 'Retry progress' }).locator('.kit__open').click(); await page.waitForSelector('.phase');
  await page.locator('#phase-1 .notes__box').fill('x'.repeat(1100000)); await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Share kit' }).first().click();
  say('5d too big', [await page.locator('.sheet .copied').innerText(), await page.getByRole('button', { name: 'Make kit file' }).isDisabled()]);
  await page.keyboard.press('Escape');
  await page.locator('#phase-1 .notes__box').fill(''); await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');

  // 6 German box
  await page.locator('.strip__lang', { hasText: 'DE' }).click();
  await page.locator('.kit', { hasText: 'Odd progress' }).locator('.kit__open').click(); await page.waitForSelector('.phase');
  await page.getByRole('button', { name: 'Kit teilen' }).first().click(); await page.waitForSelector('.sheet');
  say('6 German', await page.innerText('.sheet'));
  await page.setViewportSize({ width: 320, height: 640 }); await overflow('share de 320'); await shot('s6-de-320');
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
