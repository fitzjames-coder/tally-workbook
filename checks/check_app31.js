// Walks files in kits and roadmaps (Step 17): import, box, buttons, bad rows, newer version, share, offline, roadmap update text, prompts, German.
// Usage: node check_app31.js BASE_URL OUTPUT_DIR STORAGE_REF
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
      if (m === 'PATCH') { const k = kits.find(x => x.id === eq('id') && (!url.searchParams.get('kit_version') || x.kit_version === eq('kit_version')) && (!url.searchParams.get('content->>status') || x.content.status === eq('content->>status'))); if (!k) return json(406, { code: 'PGRST116', message: 'no rows' }); const b = body(); lastPatch = b; Object.assign(k, b); return json(200, k); }
      if (m === 'DELETE') { const id = eq('id'); const st = url.searchParams.get('content->>status') && eq('content->>status'); if (st && !kits.some(x => x.id === id && x.content.status === st)) return empty(204); kits = kits.filter(x => x.id !== id); ticks = ticks.filter(x => x.kit_id !== id); notes = notes.filter(x => x.kit_id !== id); return empty(204); }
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
  const openKit = async () => { await page.locator('.kit__open').click(); await page.waitForSelector('.phase'); };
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
  const B = (name, exact = true) => page.getByRole('button', { name, exact });
  const seen = (t) => page.getByText(t).first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  const fits = async label => {
    const over = await page.evaluate(() => [...document.querySelectorAll('.files, .files *, .fbtns *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + .5 || r.left < -.5); }).map(e => e.className));
    if (over.length) problems.push(label + ': does not fit ' + JSON.stringify(over));
    const low = await page.evaluate(() => [...document.querySelectorAll('.frow, .fbtn')].filter(e => e.getBoundingClientRect().height < 44).length);
    if (low) problems.push(label + ': too low to tap ' + low);
    await overflow(label);
  };
  const src = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'files.kit.json'), 'utf8'));
  const bring = async (o) => { await clip(typeof o === 'string' ? o : JSON.stringify(o)); await page.locator('.way--import, .way--roadimport').first().getByRole('button', { name: 'Paste' }).click(); };
  kits = []; await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await B('New kit', false).click();
  // Rows that can't work are named.
  const bad = (f) => ({ ...src, files: [src.files[0], f] });
  await bring(bad({ title: 'No address' })); must('a file without an address is named', await seen('File 2 in "files" needs'));
  await bring(bad({ title: 'X', url: 'javascript:alert(1)' })); must('an address that is not https is turned down', await seen('File 2 in "files" needs'));
  await bring(bad({ ...src.files[1], key: 'sleeve' })); must('a key used twice is named', await seen('used twice'));
  await bring(bad({ ...src.files[1], image: 'data:image/png;base64,' + 'A'.repeat(90000) })); must('a picture that is too large is named', await seen('picture of file 2 is too large'));
  await bring(src); await page.waitForSelector('.found'); await page.locator('.found .btn--amber').click(); await page.waitForSelector('.kit');
  const mine = () => kits.find(k => k.content.id === 'test-files-in-a-kit');
  must('stored with its files', mine().content.files.length === 3 && mine().content.phases[0].steps[0].files[0] === 'sleeve' && mine().content.phases[1].files[0] === 'sheet1');
  const showKit = async () => { await page.locator('.kit').first().locator('button').first().click(); await page.waitForSelector('.khead'); await page.evaluate(() => window.scrollTo(0, 0)); };
  await showKit(); await page.waitForTimeout(300);
  must('box with three rows', await page.locator('.frow').count() === 3 && (await page.locator('.files__head').innerText()) === 'Files for this kit · 3');
  must('pictures show', await page.locator('.frow img').evaluateAll(a => a.length === 3 && a.every(i => i.naturalWidth === 200)));
  must('badges', (await page.locator('.frow .fbadge').allInnerTexts()).join() === '3MF,SVG,3MF' && await page.locator('.frow .fbadge--laser').count() === 1);
  const a = page.locator('.frow').first();
  must('plain link to the part, in a new page', await a.getAttribute('href') === src.files[0].url && await a.getAttribute('target') === '_blank' && /noopener/.test(await a.getAttribute('rel')));
  must('a button at the line and at the big step', await page.locator('.step .fbtn').count() === 1 && await page.locator('.fbtn').count() === 2 && (await page.locator('.step .fbtn').innerText()).includes('Stand sleeve'));
  await fits('open kit'); await shot('31-01-kit', true);
  // A tap opens the page and doesn't tick the line.
  await ctx.route('https://claude.ai/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: 'files page' }));
  const [pop] = await Promise.all([ctx.waitForEvent('page'), page.locator('.step .fbtn').click()]); await pop.waitForLoadState();
  must('the tap opens the files page at the part', pop.url() === src.files[0].url); await pop.close();
  must('the tap ticks nothing', ticks.length === 0);
  // Ask names the file, Share says the files stay behind.
  await page.getByRole('button', { name: /Ask Claude about step 1/ }).click(); must('Ask carries the file and its address', (await page.locator('.copybox').innerText()).includes('File: Stand sleeve (TALLY-stand-sleeve-black.3mf) ' + src.files[0].url)); await B('Cancel').click();
  await page.locator('.bar').getByRole('button', { name: /Share/ }).click(); must('Share says what stays behind', await seen('only if you share those pages')); await shot('31-02-share'); await B('Cancel').click();
  // Newer version without pictures keeps them; a file left out is gone.
  await B('Back').click(); await B('New kit', false).click();
  await bring({ ...src, version: '1.1', files: src.files.slice(0, 2).map(({ image, ...f }) => f) }); await page.locator('.found .btn--amber').click(); await page.waitForSelector('.khead');
  must('pictures are kept over an update', mine().content.files.length === 2 && mine().content.files.every((f, i) => f.image === src.files[i].image));
  must('no crossed-out lines from it', await page.locator('.step--gone').count() === 0);
  // Another order and a new part, no keys, no pictures: nobody gets another part's picture.
  await B('Back').click(); await B('New kit', false).click();
  await bring({ ...src, version: '1.1.1', files: [{ title: 'Clip', file: 'clip.stl', url: 'https://claude.ai/x' }, ...src.files.slice(0, 2).map(({ image, key, ...f }) => f).reverse(), { key: '1', title: 'Foot', file: 'foot.svg', url: 'https://claude.ai/y' }] }); await page.locator('.found .btn--amber').click(); await page.waitForSelector('.khead');
  { const f = mine().content.files; must('no part shows another part\'s picture', !f[0].image && f[1].image === src.files[1].image && f[2].image === src.files[0].image && !f[3].image && new Set(f.map(x => x.key)).size === 4); }
  // No picture: a plain sheet, and a badge without an ending.
  await B('Back').click(); await B('New kit', false).click();
  await bring({ ...src, version: '1.2', files: [{ title: 'Manual', url: 'https://example.com/manual', note: 'In the chat, near the end' }, src.files[0]], phases: [{ ...src.phases[0], steps: [{ key: '1a', text: 'Open it.', file: src.files[0].file, files: ['1'] }] }, src.phases[1]] }); await page.locator('.found .btn--amber').click(); await page.waitForSelector('.khead'); await page.evaluate(() => window.scrollTo(0, 0));
  must('a file named by its file name, and file with files together', await page.locator('.step .fbtn').count() === 2);
  must('no picture shows a sheet', await page.locator('.frow__pic--none').count() === 1 && (await page.locator('.fbadge').first().innerText()) === 'File'); await shot('31-03-plain');
  // Offline: rows still there.
  await page.waitForTimeout(300); mode = 'down'; await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.kit', { timeout: 30000 }); await showKit(); must('offline the rows are still there', await page.locator('.frow').count() === 2); mode = 'ok';
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  // A roadmap.
  const rm = { format: 'tally-roadmap', format_version: 1, id: 'case', title: 'TALLY case', version: '1.0', language: 'en', goal: 'A case that closes.', files: src.files, features: [{ key: '1', title: 'Stand', file: 'sleeve', builds: [{ key: '1a', title: 'Print the lid', file: 'lid' }, { key: '1b', title: 'Fit it' }] }] };
  await page.getByRole('button', { name: /^Roadmap \d/ }).click(); await B('New roadmap', false).click(); await bring(rm); await page.locator('.found .btn--amber').click(); await page.waitForSelector('.road'); await page.locator('.road').first().locator('button').first().click(); await page.waitForSelector('.rhead');
  must('roadmap: box and two buttons', await page.locator('.frow').count() === 3 && await page.locator('.fbtn').count() === 2 && (await page.locator('.files__head').innerText()) === 'Files for this roadmap · 3');
  await fits('roadmap'); await shot('31-04-road', true);
  await page.locator('.rupdate').first().click(); const up = await page.locator('.copybox').innerText();
  must('update text has the files without pictures', up.includes('"case-lid') === false && up.includes(src.files[0].url) && !up.includes('/9j/') && up.includes('FILES: keep'));
  await clip(JSON.stringify({ ...rm, version: '1.1', files: rm.files.map(({ image, ...f }) => f) })); await B('Import text update').click(); await page.waitForSelector('.found'); await page.locator('.found .btn--amber').click(); await page.waitForSelector('.sheet', { state: 'detached' });
  must('roadmap update keeps the pictures', kits.find(k => k.content.id === 'case').content.files.every(f => f.image)); await B('Back').click();
  // Prompts.
  await B('New roadmap', false).click(); await page.getByRole('button', { name: /Copy/ }).first().click(); await page.waitForTimeout(200); must('roadmap prompt has the rule', (await readClip()).includes('files page before you write this')); await B('Back').click();
  await page.getByRole('button', { name: /^Active/ }).click(); await B('New kit', false).click();
  for (const [sel, want, no] of [['.way--ai', 'If you can\'t publish such a page', null], ['.way--deposit', 'Save button that uses the downloads capability', 'ChatGPT, for example']]) { const el = page.locator(sel); if (!await el.count()) { problems.push('no card ' + sel); continue; } await el.getByRole('button', { name: /Copy/ }).first().click(); await page.waitForTimeout(200); const c = await readClip(); must('prompt ' + sel, c.includes('FILES I HAVE TO DOWNLOAD') && c.includes(want) && !(no && c.includes(no))); }
  await B('Back').click();
  // German and a small phone.
  await page.evaluate(() => localStorage.setItem('workbook-lang', 'de')); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs'); await showKit(); must('German', (await page.locator('.files__head').innerText()).startsWith('Dateien zu diesem Kit'));
  await page.setViewportSize({ width: 320, height: 640 }); await fits('small phone'); await shot('31-05-small', true);
  await page.setViewportSize({ width: 820, height: 1100 }); await fits('tablet'); await shot('31-06-tablet');
  console.log('PROBLEMS ' + JSON.stringify(problems));
  await browser.close();
})().catch(e => { console.log('CRASH ' + e.message.slice(0, 600)); process.exit(1); });
