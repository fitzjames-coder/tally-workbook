// Walks one open kit at phone width against a stand-in database held in this script.
// Usage: node check_app4.js BASE_URL OUTPUT_DIR STORAGE_REF
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [base, out, ref] = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US', serviceWorkers: 'block' });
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
    const cut = await page.evaluate(() => [...document.querySelectorAll('.bar *, .phase *, .note, .kit *')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5); }).map(el => String(el.className || el.tagName)).slice(0, 4));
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
  await page.getByRole('button', { name: 'New kit' }).click(); await page.locator('.way__file').setInputFiles(require('path').join(__dirname, 'sample.kit.json')); await page.locator('.found').getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.kit');
  say('0 list card', await page.innerText('.kit')); say('0 open button name', await page.locator('.kit__open').getAttribute('aria-label'));

  await open();
  say('A bar', await page.innerText('.bar')); say('A big steps', await page.locator('.phase').count());
  say('A big step 1 head', await page.innerText('#phase-1 .phase__head')); say('A big step 2 head', await page.innerText('#phase-2 .phase__head'));
  say('A chips', await page.locator('.chip').allInnerTexts()); say('A dark box', await page.innerText('.cmd'));
  say('A bands', await page.locator('.band').allInnerTexts()); say('A notes labels', await page.locator('.notes__label').allInnerTexts());
  say('A head colours', await page.locator('.phase__head').evaluateAll(els => els.map(el => getComputedStyle(el).backgroundColor)));
  await overflow('kit 390'); await shot('k1-open', true);

  await row('Take the eggs').click();
  say('B 1a ticked', await row('Take the eggs').locator('input').isChecked()); say('B count', await count(1)); await page.waitForTimeout(200); say('B ticks on server', ticks.map(x => x.step_key));
  await back();
  say('C list card after one tick', await page.innerText('.kit')); say('C pill', await page.locator('.kit .pill').getAttribute('class'));
  await open();
  loseNext = 1; // this tick reaches the server, but its answer is lost on the way back
  await row('Fill a pot').click(); await page.waitForTimeout(1500);
  say('D tick with its answer lost: still ticked, red notices, server', [await row('Fill a pot').locator('input').isChecked(), await page.locator('.note--red').count(), sorted(ticks.map(x => x.step_key))]);
  await page.locator('#phase-1 .band--green').click(); await page.waitForTimeout(200);
  say('D count', await count(1)); say('D ticks on server', sorted(ticks.map(x => x.step_key)));
  await back(); say('D list card', (await page.innerText('.kit')).split('\n').filter(Boolean).slice(2, 4));
  await open(); await page.waitForTimeout(150);
  say('E opened at big step 2: its top edge (px from top)', await page.evaluate(() => Math.round(document.getElementById('phase-2').getBoundingClientRect().top)));
  await row('Take the eggs').click(); await page.waitForTimeout(200);
  say('F after untick 1a: count, server', [await count(1), sorted(ticks.map(x => x.step_key))]);

  // The phone's line is broken the way the real one was: every answer is lost until one read has failed.
  const tickPosts = () => calls.filter(c => c === 'POST workbook_ticks').length;
  let before = tickPosts(); brokenLine = true; callLog.push('--- Q1 starts');
  await row('Lower the eggs').click(); await page.waitForTimeout(3000);
  say('Q1 requests seen by the server', callLog.slice(-4));
  say('Q1 broken line, tick straight away: ticked, red notices, tick requests sent, rows for 2b', [await row('Lower the eggs').locator('input').isChecked(), await page.locator('.note--red').count(), tickPosts() - before, ticks.filter(x => x.step_key === '2b').length]);
  await row('Lower the eggs').click(); await page.waitForTimeout(300);
  await page.waitForTimeout(16000); // the line goes quiet, as when you read a card in another app
  before = tickPosts(); brokenLine = true; healthCalls.length = 0;
  await row('Lower the eggs').click(); await page.waitForTimeout(3000);
  say('Q2 broken line after a quiet spell: ticked, red notices, tick requests sent, checks sent first', [await row('Lower the eggs').locator('input').isChecked(), await page.locator('.note--red').count(), tickPosts() - before, healthCalls.length]);
  await row('Lower the eggs').click(); await page.waitForTimeout(300);

  loseNext = 1; // a note whose first answer is lost
  await box(1).fill('Used 4 eggs'); await page.waitForFunction(() => document.querySelector('#phase-1 .notes__state').textContent === 'Saved', null, { timeout: 5000 });
  say('G note saved although its first answer was lost: server', notes.map(n => n.phase_key + ': ' + n.body)); 
  await page.reload({ waitUntil: 'networkidle' }); await open();
  say('H after reload: note, ticks', [await box(1).inputValue(), await page.locator('.tick:checked').count()]);
  await box(2).fill('Medium heat was enough'); await back(); await page.waitForTimeout(400);
  say('I typed then straight back: server notes', notes.map(n => n.phase_key + ': ' + n.body));
  await open(); say('I shown again', await box(2).inputValue());

  mode = 'savefail';
  await row('Bring the water').click(); await page.waitForSelector('.note--red');
  say('J tick refused by a 500: notice, still ticked and waiting (Step 8a), server', [await page.innerText('.note--red'), await row('Bring the water').locator('input').isChecked(), ticks.length]);
  await box(3).fill('Peeled under running water'); await page.waitForSelector('#phase-3 .notes__state button', { timeout: 5000 });
  say('K note refused', await state(3).innerText()); say('K text still in the box', await box(3).inputValue());
  mode = 'ok';
  await page.locator('#phase-3 .notes__state button').click(); await page.waitForFunction(() => document.querySelector('#phase-3 .notes__state').textContent === 'Saved', null, { timeout: 5000 });
  say('K after tapping it: server', notes.find(n => n.phase_key === '3'));

  // Slow line: an older save landing must not put older text back in the box.
  const saved = n => page.waitForFunction(k => document.querySelector('#phase-' + k + ' .notes__state').textContent === 'Saved', n, { timeout: 12000 });
  const noteOnServer = k => (notes.find(n => n.phase_key === k) || {}).body;
  noteDelay = 1500;
  await box(1).fill('Slow one'); await page.waitForTimeout(1100); await box(1).fill('Slow one two'); await page.waitForTimeout(1600);
  say('K2 older save has landed: server, box', [noteOnServer('1'), await box(1).inputValue()]);
  await saved(1); say('K2 settled: server, box', [noteOnServer('1'), await box(1).inputValue()]);
  // The older save fails while newer text is typed: the older text must never come back.
  noteFailNext = 1;
  await box(1).fill('First try'); await page.waitForTimeout(1100); await box(1).fill('First try, then more');
  await page.waitForSelector('#phase-1 .notes__state button', { timeout: 8000 });
  say('K3 older save failed: box, server', [await box(1).inputValue(), noteOnServer('1')]);
  noteDelay = 0; await page.locator('#phase-1 .notes__state button').click(); await saved(1);
  say('K3 after retry: server, box', [noteOnServer('1'), await box(1).inputValue()]);
  // A note that fails after the kit is closed is kept and sent again when the kit is opened.
  mode = 'savefail';
  await box(2).fill('Left in a hurry'); await back(); await page.waitForSelector('.note--red', { timeout: 8000 });
  say('K4 failed after leaving: notice on the list', await page.innerText('.note--red')); say('K4 server still has', noteOnServer('2'));
  mode = 'ok'; await open(); say('K4 reopened: box', await box(2).inputValue()); await saved(2);
  say('K4 sent again by itself: server, unsent left on device', [noteOnServer('2'), await page.evaluate(() => localStorage.getItem('workbook-note-drafts'))]);
  // Typed, then the app is closed before it could be saved.
  mode = 'savefail'; await box(3).fill('Typed, then the app closed'); mode = 'ok';
  await page.reload({ waitUntil: 'networkidle' }); await open();
  say('K5 after reopening the app: box', await box(3).inputValue()); for (let i = 0; i < 50 && noteOnServer('3') !== 'Typed, then the app closed'; i++) await page.waitForTimeout(100); say('K5 server (sent by the app on opening, Step 8a)', noteOnServer('3'));

  mode = 'down';
  await row('Bring the water').click(); await page.waitForSelector('.note:not(.note--red)', { timeout: 15000 });
  say('L connection lost on tick: notes', await page.locator('.note').allInnerTexts());
  say('L tick kept and waiting (Step 8a), ticks on, notes writable', [await row('Bring the water').locator('input').isChecked(), await row('Bring the water').locator('input').isDisabled(), await box(1).getAttribute('readonly') !== null]);
  await shot('k2-offline');
  mode = 'ok'; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForSelector('.note:not(.note--red)', { state: 'detached', timeout: 15000 });
  await page.waitForTimeout(1500); say('L back online: ticks on, red notice gone, waiting tick sent', [!(await row('Bring the water').locator('input').isDisabled()), await page.locator('.note--red').count() === 0, ticks.length]);

  await page.getByRole('button', { name: 'Deutsch' }).click();
  say('M German heads', await page.locator('.phase__label').allInnerTexts()); say('M German bands', await page.locator('.band b').allInnerTexts()); say('M German notes label', await page.locator('.notes__label').first().innerText());
  await overflow('kit de 390');
  await page.setViewportSize({ width: 320, height: 700 }); await overflow('kit de 320'); await shot('k3-de-320', true); await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'English' }).click();

  await page.getByRole('button', { name: 'About', exact: true }).click(); say('N About opened from the kit', await page.innerText('.bar'));
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.phase'); say('N back lands in the kit', await page.innerText('.bar__title'));

  mode = 'down';
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.kit', { timeout: 15000 }); await open();
  say('O opened with no connection: note', await page.innerText('.note')); say('O ticks shown, still on (Step 8a)', [await page.locator('.tick:checked').count(), await page.locator('.tick').first().isDisabled()]);
  say('O notes shown', [await box(1).inputValue(), await box(2).inputValue(), await box(3).inputValue()]);
  say('O names read aloud', [await page.locator('#phase-2 .band--green').innerText(), await page.locator('#phase-2 .band--green').evaluate(el => el.textContent)]);
  mode = 'ok'; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForSelector('.note', { state: 'detached', timeout: 15000 });

  for (let left = await page.locator('.tick:not(:checked)').count(); left > 0; left--) await page.locator('.tick:not(:checked)').first().click();
  // One sender sends them in turn (Step 8a), so give it a moment.
  for (let i = 0; i < 100 && ticks.length < 10; i++) await page.waitForTimeout(100);
  say('P all ticked: counts, server rows', [await page.locator('.phase__count').allInnerTexts(), ticks.length]);
  await back(); say('P list card', (await page.innerText('.kit')).split('\n').filter(Boolean).slice(2, 4));
  await shot('k4-list-done');

  say('calls', [...new Set(calls)].join(', '));
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})().catch(e => { console.error('CHECK FAILED', String(e).slice(0, 900)); process.exit(1); });
