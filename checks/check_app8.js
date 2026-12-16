// Walks Export and Ask Claude on an open kit at phone width against a stand-in database.
// Usage: node check_app8.js BASE_URL OUTPUT_DIR STORAGE_REF KIT_FILE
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
    const cut = await page.evaluate(() => [...document.querySelectorAll('.bar *, .phase *, .note, .kit *, .way *, .khead *, .found *, .sources *, .sheet *')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5); }).map(el => String(el.className || el.tagName)).slice(0, 4));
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

  const content = JSON.parse(fs.readFileSync(kitFile, 'utf8')); content.origin = 'Claude Chat · project Cyberdeck build · TALLY Workbook build · 16 Dec 2026';
  kits.push({ id: 'k1', title: content.title, kit_version: content.version, source: content.source, language: 'en', list: 'active', updated_at: new Date().toISOString(), content });
  ticks.push({ kit_id: 'k1', step_key: '1a' }, { kit_id: 'k1', step_key: '1d' }, { kit_id: 'k1', step_key: '2a' }, { kit_id: 'k1', step_key: 'F1' });
  notes.push({ kit_id: 'k1', phase_key: '2', body: 'Measured 3.1 mm\nsecond line' });
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.kit');
  const clipText = () => page.evaluate(() => navigator.clipboard.readText());
  await page.evaluate(() => navigator.clipboard.writeText('nothing yet'));
  await page.locator('.kit__open').click(); await page.waitForSelector('.phase');

  // 1 the buttons
  say('1 ask buttons', await page.locator('.ask').allInnerTexts());
  say('1 bar: copy icon name, export button at the end', [await page.locator('.bar .bar__icon').nth(1).getAttribute('aria-label'), await page.locator('.kexport').innerText()]);
  await overflow('kit 390');

  // 2 Export from the bar icon
  await page.locator('.bar .bar__icon').nth(1).click(); await page.waitForSelector('.sheet');
  say('2 export sheet title and body', [await page.innerText('.sheet__title'), await page.innerText('.sheet__body')]);
  const exp = await page.locator('.copybox').innerText();
  console.log('2 EXPORT TEXT >>>\n' + exp + '<<<');
  await overflow('export sheet 390'); await shot('e2-export');
  await page.getByRole('button', { name: 'Copy text' }).click(); await page.waitForSelector('.copied');
  const c1 = await clipText();
  say('2 after copy: message, button, clipboard equals preview', [await page.innerText('.copied'), await page.locator('.sheet .btn--cream').innerText(), c1.trimEnd() === exp.trimEnd()]);
  await page.locator('.sheet .btn--cream').click(); say('2 closed', await page.locator('.sheet').count());

  // 3 Export from the end of the kit, closed by Escape and by a tap outside
  await page.locator('.kexport').click(); await page.waitForSelector('.sheet'); await page.keyboard.press('Escape'); say('3 Escape closes', await page.locator('.sheet').count());
  await page.locator('.kexport').click(); await page.waitForSelector('.sheet'); await page.mouse.click(5, 5); say('3 tap outside closes', await page.locator('.sheet').count());

  // 4 Ask Claude about step 2
  await page.locator('#phase-2 .ask').click(); await page.waitForSelector('.sheet');
  const block = await page.locator('.copybox').innerText();
  console.log('4 ASK BLOCK >>>\n' + block + '<<<');
  await page.locator('#ask-question').fill('2c: where do I find User Parameters?');
  say('4 preview shows the question', (await page.locator('.copybox').innerText()).trimEnd().endsWith('My question:\n2c: where do I find User Parameters?'));
  await overflow('ask sheet 390'); await shot('e4-ask');
  await page.getByRole('button', { name: 'Copy text' }).click(); await page.waitForSelector('.copied');
  const c2 = await clipText();
  say('4 clipboard: starts with block, ends with question', [c2.startsWith(block.trimEnd().split('\n')[0]), c2.trimEnd().endsWith('My question:\n2c: where do I find User Parameters?')]);
  await page.locator('#ask-question').fill('2c: where exactly?'); say('4b question changed after copying: Copied line gone, left button', [await page.locator('.copied').count(), await page.locator('.sheet .btn--cream').innerText()]);
  await page.locator('.sheet .btn--cream').click();

  // 5 Ask on the hand method, and on step 1 (only-if line ticked)
  await page.locator('#phase-opt-6 .ask').click(); await page.waitForSelector('.sheet');
  say('5 hand method block head', (await page.locator('.copybox').innerText()).split('\n').slice(0, 12));
  await page.keyboard.press('Escape');

  // 6 a note typed but not yet saved is in the export
  mode = 'savefail'; await page.locator('#phase-3 .notes__box').fill('Not saved yet'); await page.waitForSelector('#phase-3 .notes__state button', { timeout: 8000 });
  await page.locator('.kexport').click(); await page.waitForSelector('.sheet');
  say('6 unsaved note in export', (await page.locator('.copybox').innerText()).includes('My notes: Not saved yet'));
  await page.keyboard.press('Escape'); mode = 'ok';

  // 7 copying refused by the browser
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); document.execCommand = () => false; });
  await page.locator('.kexport').click(); await page.waitForSelector('.sheet'); await page.getByRole('button', { name: 'Copy text' }).click(); await page.waitForSelector('.copied');
  say('7 copy refused: message, button', [await page.innerText('.copied'), await page.locator('.sheet .btn--cream').innerText()]);
  await page.keyboard.press('Escape');

  // 8 no connection: export still works
  mode = 'down'; await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.kit', { timeout: 15000 }); await page.locator('.kit__open').click(); await page.waitForSelector('.phase');
  await page.locator('.kexport').click(); await page.waitForSelector('.sheet'); await page.getByRole('button', { name: 'Copy text' }).click(); await page.waitForSelector('.copied');
  say('8 offline export: note shown, copied', [await page.locator('.note').count(), await page.innerText('.copied')]);
  await page.keyboard.press('Escape'); mode = 'ok'; await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForSelector('.note', { state: 'detached', timeout: 15000 });

  // 9 German and the narrow phone
  await page.getByRole('button', { name: 'Info' }).count().then(() => {});
  await page.locator('.strip__lang', { hasText: 'DE' }).click();
  say('9 German buttons', [await page.locator('#phase-1 .ask').innerText(), await page.locator('#phase-opt-6 .ask').innerText(), await page.locator('.kexport').innerText()]);
  await page.setViewportSize({ width: 320, height: 640 }); await overflow('kit de 320');
  await page.locator('.kexport').click(); await page.waitForSelector('.sheet');
  say('9 German export head', (await page.locator('.copybox').innerText()).split('\n').slice(0, 8));
  await overflow('export de 320'); await shot('e9-export-de-320');
  await page.keyboard.press('Escape');
  await page.locator('#phase-2 .ask').click(); await page.waitForSelector('.sheet');
  say('9 German ask head', (await page.locator('.copybox').innerText()).split('\n').slice(0, 9));
  say('9 German sheet texts', [await page.innerText('.sheet__title'), await page.innerText('.sheet__body'), await page.locator('.sheet .notes__label').innerText(), await page.locator('.sheet .btn--amber').innerText()]);
  say('9 sheet fits the screen: sheet height, screen height', await page.evaluate(() => [Math.round(document.querySelector('.sheet').getBoundingClientRect().height), window.innerHeight]));
  await overflow('ask de 320'); await shot('e9-ask-de-320');

  say('calls', [...new Set(calls)].join(', '));
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
