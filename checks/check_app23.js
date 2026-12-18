// Walks roadmap sketches (Step 11): tiles, full view, the locked frame, updates and limits.
// Usage: node check_app23.js BASE_URL OUTPUT_DIR STORAGE_REF
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [base, out, ref] = process.argv.slice(2); const fs = require('fs');
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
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
  const clip = text => page.evaluate(t => navigator.clipboard.writeText(t), text);
  const readClip = () => page.evaluate(() => navigator.clipboard.readText());
  const outside = [];
  page.on('requestfailed', r => { if (/example\.com/.test(r.url())) outside.push('failed:' + (r.failure() && r.failure().errorText)); });
  page.on('requestfinished', r => { if (/example\.com/.test(r.url())) outside.push('LOADED ' + r.url()); });
  const top = '<!DOCTYPE html><html><head><title>x</title></head><body style="margin:0;font-family:sans-serif"><h1 id="h">Home</h1><img src="https://example.com/x.png"><a id="lk" href="https://example.com/">link</a><script>var r="";try{r=parent.document.title?"PARENT":"none"}catch(e){r="LOCKED"}document.getElementById("h").textContent="Home "+r;</script></body></html>';
  const feat = '<div style="padding:10px;background:#163973;color:#fff">Card v1</div>';
  const rm = { format: 'tally-roadmap', format_version: 1, id: 'sk-app', title: 'Sketch test', version: '1.0', language: 'en', source: 'Claude Chat',
    sketches: [{ title: 'Home screen', html: top }],
    features: [ { key: '1', title: 'Shell', sketches: [{ title: 'Article card', html: feat }], builds: [{ key: '1a', title: 'Repo' }] }, { key: '2', title: 'Tabs', builds: [{ key: '2a', title: 'Aviation' }] } ] };
  // import through New roadmap
  await page.getByRole('button', { name: /^Roadmap/ }).click();
  await page.locator('.bar').getByRole('button', { name: /New roadmap/ }).click(); await page.waitForSelector('.way--roadimport');
  await clip(JSON.stringify(rm)); await page.locator('.way--roadimport').getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.locator('.found').getByRole('button', { name: /Import roadmap/ }).click(); await page.waitForTimeout(800);
  say('1 stored sketches', [kits.length, kits[0] && kits[0].content.sketches.length, kits[0] && kits[0].content.features[0].sketches.length]);
  await page.locator('.road').first().click(); await page.waitForSelector('.rsk');
  say('2 tiles', [await page.locator('.rsk').count(), await page.locator('.rsk__cap span:first-child').allInnerTexts()]);
  await page.waitForTimeout(800); await shot('23-tiles', true); await overflow('tiles');
  await page.locator('.rsk__btn').first().click(); await page.waitForSelector('.rsk__full'); await page.waitForTimeout(800);
  const fr = page.frameLocator('.rsk__full');
  say('3 full view', [await fr.locator('#h').innerText(), await page.locator('.rsk__title').innerText()]);
  await fr.locator('#lk').click(); await page.waitForTimeout(500);
  say('3 link stayed', await fr.locator('#h').count());
  say('3 nothing fetched outside', outside);
  await shot('23-full'); await page.locator('.rsk__close').click(); await page.waitForTimeout(200);
  say('3 closed', await page.locator('.rsk__full').count());
  // update copy carries the sketch rule and the sketches
  await page.locator('.rupdate:not(.rupdate--end)').click(); await page.waitForSelector('.sheet');
  await page.locator('.sheet').getByRole('button', { name: 'Copy text' }).click(); await page.waitForTimeout(200);
  const sent = await readClip();
  say('4 update text', [sent.includes('SKETCHES: keep every sketch'), sent.includes('Article card'), !sent.includes('sketches_left_out')]);
  // a v1.1 with a changed feature sketch
  const v2 = JSON.parse(JSON.stringify(rm)); v2.version = '1.1'; v2.features[0].sketches[0].html = feat.replace('v1', 'v2');
  await clip(JSON.stringify(v2)); await page.getByRole('button', { name: 'Import text update' }).click(); await page.waitForSelector('.found');
  await page.locator('.found').getByRole('button', { name: 'Update roadmap' }).click(); await page.waitForTimeout(800);
  say('5 band', await page.locator('.rchange').innerText());
  say('5 new sketch', await page.frameLocator('.rsks--feat .rsk__mini').first().locator('div').innerText());
  say('5 earlier', [await page.locator('.rsks--feat .rskh summary').innerText(), kits[0].content.sketch_history.length, kits[0].content.sketch_history[0].from, await page.locator('.rskh').count()]);
  await page.locator('.rsks--feat .rskh summary').click(); await page.waitForTimeout(300);
  say('5 old one shows v1', await page.frameLocator('.rskh .rsk__mini').first().locator('div').innerText());
  await shot('23-earlier', true); await overflow('earlier');
  await page.locator('.rskh').getByRole('button', { name: /Copy to bring back/ }).click(); await page.waitForTimeout(200);
  const backText = await readClip();
  say('6 copy back', [backText.startsWith('TALLY WORKBOOK EARLIER SKETCH'), backText.includes('Card v1'), backText.includes('Feature 1')]);
  await page.locator('.rskh').getByRole('button', { name: 'Delete' }).click();
  say('6 asks first', await page.locator('.rskh__ask').innerText());
  await page.locator('.rskh .btn--red').click(); await page.waitForTimeout(800);
  say('6 deleted', [kits[0].content.sketch_history === undefined, await page.locator('.rskh').count(), kits[0].kit_version]);
  // too many sketches refused
  const many = JSON.parse(JSON.stringify(rm)); many.id = 'many'; many.sketches = Array.from({ length: 7 }, (_, i) => ({ title: 'S' + i, html: '<p>x</p>' }));
  await page.locator('.bar button').first().click(); await page.waitForSelector('.tabs');
  await page.locator('.bar').getByRole('button', { name: /New roadmap/ }).click(); await page.waitForSelector('.way--roadimport');
  await clip(JSON.stringify(many)); await page.locator('.way--roadimport').getByRole('button', { name: 'Paste' }).click(); await page.waitForTimeout(500);
  say('7 seven refused', await page.locator('.way__problem').innerText());
  // escapes the review found: guard inside a comment or a script string, and a page that tries to leave
  outside.length = 0;
  const esc = { format: 'tally-roadmap', format_version: 1, id: 'esc', title: 'Escape test', version: '1.0', language: 'en',
    sketches: [ { title: 'Comment', html: '<p>hi</p><!-- <head> --><img src="https://example.com/c.png">' },
      { title: 'String', html: '<script>var s="<head>"</script><img src="https://example.com/s.png">' },
      { title: 'Leaves', html: '<meta http-equiv="refresh" content="0;url=https://example.com/">' } ],
    features: [ { key: '1', title: 'One', builds: [{ key: '1a', title: 'A' }] } ] };
  await page.locator('.bar').getByRole('button', { name: /New roadmap/ }).click().catch(() => {});
  await page.locator('.way__problem').count();
  await clip(JSON.stringify(esc)); await page.locator('.way--roadimport').getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.locator('.found').getByRole('button', { name: /Import roadmap/ }).click(); await page.waitForTimeout(800);
  await page.locator('.road', { hasText: 'Escape test' }).click(); await page.waitForSelector('.rsk'); await page.waitForTimeout(2500);
  say('8 no picture fetched', outside.filter(x => /\.png/.test(x) && x !== 'failed:csp'));
  say('8 leaving sketch stopped', await page.locator('.rsk__left').allInnerTexts());
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
