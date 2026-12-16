// Walks Import (paste and file) and the kit format at phone width against a stand-in database.
// Usage: node check_app6.js BASE_URL OUTPUT_DIR STORAGE_REF KIT_FILE
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [base, out, ref, kitFile] = process.argv.slice(2); const fs = require('fs'); const os = require('os');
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
    const cut = await page.evaluate(() => [...document.querySelectorAll('.bar *, .phase *, .note, .kit *, .way *, .khead *, .found *, .sources *')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5); }).map(el => String(el.className || el.tagName)).slice(0, 4));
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

  const raw = fs.readFileSync(kitFile, 'utf8'); const base0 = JSON.parse(raw);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-')); const file = (name, text) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
  const clip = text => page.evaluate(t => navigator.clipboard.writeText(t), text);
  const newKit = async () => { await page.getByRole('button', { name: 'New kit' }).click(); await page.waitForSelector('.way'); };
  const backBtn = () => page.getByRole('button', { name: 'Back' }).click();
  const card = title => page.locator('.kit', { hasText: title });
  const openKit = async title => { await card(title).locator('.kit__open').click(); await page.waitForSelector('.phase'); };
  const toList = async () => { await backBtn(); await page.waitForSelector('.tabs'); };
  const posts = () => calls.filter(c => c === 'POST workbook_kits').length;
  const problem = () => page.locator('.way__problem').innerText();

  // 1 the New kit screen
  await newKit();
  say('1 new kit screen', await page.innerText('.body')); say('1 bar', await page.innerText('.bar')); await overflow('new kit 390'); await shot('i1-new-kit');

  // 2 paste from the clipboard, look, cancel
  await clip(raw); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  say('2 found', await page.innerText('.found')); await overflow('found 390'); await shot('i2-found');
  await page.locator('.found').getByRole('button', { name: 'Cancel' }).click(); say('2 after Cancel: found gone, nothing sent', [await page.locator('.found').count(), posts()]);

  // 3 paste and import
  await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.kit');
  say('3 list card', await card('Test corner').innerText()); say('3 tabs', await page.innerText('.tabs'));
  const row0 = kits[0]; say('3 server row', [row0.title, row0.kit_version, row0.source, row0.language, row0.list, row0.content.id, row0.content.phases.length, Object.keys(row0.content.pictures || {}), /^[0-9a-f-]{36}$/.test(row0.id), posts()]);

  // 4 the open kit
  await openKit('Test corner');
  say('4 bar', await page.innerText('.bar')); say('4 kit head', await page.innerText('.khead'));
  say('4 big steps on screen', await page.locator('.phase').count()); say('4 big step labels', await page.locator('.phase__label').allInnerTexts()); say('4 counts', await page.locator('.phase__count').allInnerTexts());
  say('4 head colours', await page.locator('.phase__head').evaluateAll(els => els.map(el => getComputedStyle(el).backgroundColor)));
  say('4 input and output, big step 2', await page.innerText('#phase-2 .phase__io')); say('4 intro, big step 1', await page.innerText('#phase-1 .phase__intro'));
  say('4 links in intros', await page.locator('.phase__intro a').evaluateAll(els => els.map(a => a.textContent + ' -> ' + a.getAttribute('href').slice(0, 38) + ' ' + a.target + ' ' + a.rel)).then(a => a.slice(0, 3)));
  say('4 only-if tags', await page.locator('.iftag').allInnerTexts()); say('4 dashed ticks', await page.locator('.tick--opt').count());
  say('4 dark boxes', await page.locator('.cmd').allInnerTexts()); say('4 exact names (first six)', (await page.locator('.code').allInnerTexts()).slice(0, 6));
  say('4 checkpoint 3', await page.innerText('#phase-3 .band--green')); say('4 bands of big step 3', await page.locator('#phase-3 .band b').allInnerTexts());
  say('4 table rows, big step 6', await page.locator('#phase-6 .ktable__row').allInnerTexts());
  say('4 hand method', [await page.innerText('#phase-opt-6 .phase__head'), await page.locator('#phase-opt-6 .chip').allInnerTexts(), await page.locator('#phase-opt-6 .notes__label').innerText()]);
  say('4 sources', [await page.innerText('.sources .card__title'), await page.locator('.sources a').count()]);
  say('4 chips, big step 5', await page.locator('#phase-5 .chip').allInnerTexts()); say('4 notes labels', await page.locator('.notes__label').allInnerTexts());
  say('4 raw marks left on screen', await page.evaluate(() => (document.querySelector('.body').innerText.match(/`|\*\*|\]\(/g) || []).length));
  await overflow('kit 390'); await shot('i4-kit', true);

  // 5 what counts
  await page.locator('.step__row', { hasText: 'Quit Fusion.' }).click(); await page.waitForTimeout(150);
  await page.locator('.step__row', { hasText: 'UTILITIES tab' }).click(); await page.waitForTimeout(150);
  await page.locator('.step__row', { hasText: 'Delete the Box Joint feature' }).click(); await page.waitForTimeout(250);
  say('5 after 1a, 1d (only if) and F1 (hand method): count of big step 1, ticks on server', [await page.locator('#phase-1 .phase__count').innerText(), sorted(ticks.map(x => x.step_key))]);
  const cp3 = page.locator('#phase-3 .band--green');
  const [popup] = await Promise.all([ctx.waitForEvent('page'), cp3.locator('a').click()]); await popup.close();
  say('5 link inside checkpoint 3 opened a new page, checkpoint still unticked', !(await cp3.locator('input').isChecked()));
  await toList(); say('5 list card', (await card('Test corner').innerText()).split('\n').filter(Boolean).slice(2, 4));

  // 6 the same kit again
  await newKit(); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.way__problem');
  say('6 same kit again', await problem()); say('6 nothing sent', posts());
  await clip(JSON.stringify({ ...base0, id: 'TEST-CORNER-Fusion-xTool-M2' })); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForTimeout(200); say('6 same kit, its name in capitals', await problem());
  await clip(raw);

  // 7 text that is not a kit; then pasting by hand
  await clip('Remember to buy plywood'); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForTimeout(200); say('7 not kit text: problem, box opened with the text', [await problem(), await page.locator('#kit-text').inputValue()]);
  await clip('{"recipe":"eggs"}'); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForTimeout(200); say('7 other data', await problem());
  await clip(raw.slice(0, 3000)); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForTimeout(200); say('7 cut off', await problem());
  await clip('  '); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('#kit-text'); await page.locator('#kit-text').fill('');
  say('7 empty clipboard: box open, problem shown, Read kit disabled', [await page.locator('#kit-text').count(), await page.locator('.way__problem').count(), await page.getByRole('button', { name: 'Read kit' }).isDisabled()]);
  const bad = structuredClone(base0); bad.id = 'second'; bad.phases[4].steps[2].key = '2c';
  await page.locator('#kit-text').fill(JSON.stringify(bad)); await page.getByRole('button', { name: 'Read kit' }).click(); say('7 typed kit with a key used twice', await problem());
  const mini = { format: 'tally-kit', format_version: 1, id: 'mini', title: 'Mini kit', version: 2, language: 'de', phases: [{ key: 'a', title: 'Nur ein Schritt', steps: [{ key: 'a1', text: 'Mach **das** und dann `das hier`.' }] }] };
  await page.locator('#kit-text').fill('Hier ist dein Kit:\n```json\n' + JSON.stringify(mini, null, 2) + '\n```\nViel Erfolg.'); await page.getByRole('button', { name: 'Read kit' }).click(); await page.waitForSelector('.found');
  say('7 typed kit inside a code block with words round it', [await page.innerText('.found'), await page.locator('#kit-text').count()]); await overflow('found typed 390');
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.tabs'); say('7 kits now', await page.locator('.kit__title').allInnerTexts());

  // 8 files
  await newKit(); const pick = f => page.locator('.way__file').setInputFiles(f);
  const copy = structuredClone(base0); copy.id = 'test-corner-copy'; copy.title = 'Test corner, from a file';
  await pick(file('big.kit.json', raw.replace('Calipers', 'x'.repeat(1100000)))); await page.waitForSelector('.way__problem'); say('8 file too large', await problem());
  await pick(file('notes.txt', 'just some notes')); await page.waitForTimeout(200); say('8 file that is no kit', await problem());
  await pick(file('copy.kit.json', JSON.stringify(copy, null, 2))); await page.waitForSelector('.found'); say('8 kit file read', await page.innerText('.found'));
  loseNext = 1; const before = posts(); // the import reaches the server, its answer is lost
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.tabs', { timeout: 15000 });
  say('8 import with its first answer lost: kits on screen, rows on server, requests sent, red notices', [await page.locator('.kit__title').allInnerTexts(), kits.filter(k => k.content.id === 'test-corner-copy').length, posts() - before, await page.locator('.note--red').count()]);

  // 8b every answer to the import is lost: the kit is saved all the same and must not be saved twice
  await newKit(); const lost = structuredClone(base0); lost.id = 'lost-answers'; lost.title = 'Lost answers kit';
  await pick(file('lost.kit.json', JSON.stringify(lost))); await page.waitForSelector('.found');
  loseNext = 3; const before2 = posts();
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.tabs', { timeout: 25000 }); await page.waitForTimeout(300);
  say('8b all three answers lost: back on the list, kits on screen, rows on server, requests sent, red notices', [await page.locator('.tabs').count() > 0, (await page.locator('.kit__title').allInnerTexts()).filter(x => x === 'Lost answers kit').length, kits.filter(k => k.content.id === 'lost-answers').length, posts() - before2, await page.locator('.note--red').count()]);
  // 8c the same, and the re-read of the list fails as well: Import can be tapped again and still makes one row
  await newKit(); const lost2 = structuredClone(base0); lost2.id = 'lost-twice'; lost2.title = 'Lost twice kit';
  await pick(file('lost2.kit.json', JSON.stringify(lost2))); await page.waitForSelector('.found');
  loseNext = 3; const before3 = posts(); let readsFail = true;
  await page.route('**/rest/v1/workbook_kits?select=id%2Ctitle*', async route => { if (readsFail && route.request().method() === 'GET') return route.abort('connectionreset'); return route.fallback(); });
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.note--red', { timeout: 25000 });
  say('8c answers lost and list not re-read: notices, still on New kit, Import switched off while there is no connection', [await page.locator('.note').allInnerTexts(), await page.locator('.found').count(), await page.getByRole('button', { name: 'Import kit' }).isDisabled()]);
  readsFail = false; await page.waitForSelector('.tabs', { timeout: 30000 }); await page.waitForTimeout(300); // the app looks again by itself
  say('8c connection back, nothing tapped: kits on screen, rows on server, red notices', [(await page.locator('.kit__title').allInnerTexts()).filter(x => x === 'Lost twice kit').length, kits.filter(k => k.content.id === 'lost-twice').length, await page.locator('.note--red').count()]);

  // 9 refused by the server
  await newKit(); const refused = structuredClone(base0); refused.id = 'refused'; refused.title = 'Refused kit';
  await pick(file('refused.kit.json', JSON.stringify(refused))); await page.waitForSelector('.found'); mode = 'savefail';
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.note--red');
  say('9 import refused: notice, still on New kit, kit still ready', [await page.innerText('.note--red'), await page.locator('.way').count() > 0, await page.locator('.found').count()]);
  mode = 'ok'; await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.tabs'); say('9 tried again: kits', await page.locator('.kit__title').allInnerTexts());

  // 10 the sample kit, in the same format
  await newKit(); say('10 sample card shown', await page.getByRole('button', { name: 'Add sample kit' }).count());
  await page.getByRole('button', { name: 'Add sample kit' }).click(); await page.waitForSelector('.tabs'); await openKit('Sample kit');
  say('10 sample head', await page.innerText('.khead')); say('10 sample dark box', await page.innerText('.cmd')); say('10 sample labels', await page.locator('.phase__label').allInnerTexts());
  await toList(); await newKit(); say('10 sample card gone once added', await page.getByRole('button', { name: 'Add sample kit' }).count());

  // 11 About from New kit
  await pick(file('about.kit.json', JSON.stringify({ ...copy, id: 'about-test', title: 'Kept under About' }))); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'About', exact: true }).click(); say('11 About: bars seen', await page.locator('.bar:visible').allInnerTexts()); await page.locator('.bar:visible').getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.way');
  say('11 back on New kit, the kit that was read is still there', [await page.locator('.bar:visible').innerText(), await page.locator('.found .kit__title').innerText()]); await page.locator('.found').getByRole('button', { name: 'Cancel' }).click();
  const fake = structuredClone(base0); fake.id = 'fake-sample'; fake.title = 'Claims to be the sample'; fake.source = 'sample';
  await pick(file('fake.kit.json', JSON.stringify(fake))); await page.waitForSelector('.found'); say('11b kit that claims to be the sample', await page.innerText('.found .found__facts')); await page.locator('.found').getByRole('button', { name: 'Cancel' }).click();

  // 12 no connection
  mode = 'down'; await backBtn(); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.kit', { timeout: 15000 }); await newKit();
  say('12 offline: note, Paste off, Choose file off', [await page.innerText('.note'), await page.getByRole('button', { name: 'Paste' }).isDisabled(), await page.getByRole('button', { name: 'Choose file' }).isDisabled()]);
  mode = 'ok'; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForSelector('.note', { state: 'detached', timeout: 15000 });
  say('12 back online: Paste on', !(await page.getByRole('button', { name: 'Paste' }).isDisabled()));

  // 13 German and the narrow phone
  await page.getByRole('button', { name: 'Deutsch' }).click(); say('13 New kit in German', await page.innerText('.body'));
  await clip('nichts'); await page.getByRole('button', { name: 'Einfügen' }).click(); await page.waitForSelector('.way__problem'); say('13 German problem', await problem());
  await pick(file('c2.kit.json', JSON.stringify({ ...copy, id: 'c2' }))); await page.waitForSelector('.found'); say('13 German found', await page.innerText('.found'));
  await page.setViewportSize({ width: 320, height: 700 }); await overflow('new kit de 320'); await shot('i13-new-de-320', true);
  await page.getByRole('button', { name: 'Zurück' }).click(); await page.waitForSelector('.tabs'); await openKit('Test corner: Fusion');
  say('13 German kit head', (await page.innerText('.khead')).split('\n').slice(0, 1)); say('13 German labels', [...new Set(await page.locator('.khead__label, .phase__io b, .iftag, .band b, .sources .card__title').allInnerTexts())]);
  say('13 German big step labels', await page.locator('.phase__label').allInnerTexts()); say('13 German hand method', [await page.innerText('#phase-opt-6 .phase__count'), await page.innerText('#phase-opt-6 .notes__label')]);
  await overflow('kit de 320'); await shot('i13-kit-de-320', true);
  await page.setViewportSize({ width: 390, height: 844 }); await page.getByRole('button', { name: 'English' }).click();
  await toList(); await openKit('Mini kit'); say('13 mini kit: head, marks', [await page.locator('.khead').innerText(), await page.locator('.step__text strong').innerText(), await page.locator('.step__text .code').innerText(), await page.innerText('.bar')]); await toList();

  // 14 done without the optional lines
  await openKit('Test corner: Fusion');
  for (const key of ['1d', 'F1']) { await page.locator('.step__row', { has: page.locator('.chip', { hasText: new RegExp('^' + key + '$') }) }).click(); await page.waitForTimeout(120); }
  const main = page.locator('.phase:not(.phase--opt) .step__row:not(:has(.tick--opt)) .tick:not(:checked), .phase:not(.phase--opt) .band--green .tick:not(:checked)');
  for (let left = await main.count(); left > 0; left--) { await main.first().click(); await page.waitForTimeout(60); }
  await page.waitForTimeout(500);
  say('14 every counted line ticked, optional ones left open: counts, open ticks left', [await page.locator('.phase__count').allInnerTexts(), await page.locator('.tick:not(:checked)').count()]);
  await toList(); say('14 list card', (await card('Test corner: Fusion').innerText()).split('\n').filter(Boolean).slice(1, 4)); await shot('i14-list');

  say('calls', [...new Set(calls)].join(', '));
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
