// Walks permanent kits (Step 12): Keep, Start over, cover picture, copy on dark boxes.
// Usage: node check_app25.js BASE_URL OUTPUT_DIR STORAGE_REF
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
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><rect width='40' height='40' fill='#163973'/><text x='20' y='26' font-size='14' text-anchor='middle' fill='#F09A1F'>T</text></svg>";
  const kit = { format: 'tally-kit', format_version: 1, id: 'tablet-start', title: 'Tablet start and stop', version: '1.0', language: 'en', source: 'Claude Chat', group: 'TALLY 1090',
    keep: true, cover: 'logo', pictures: { logo: { alt: 'TALLY logo', svg } },
    phases: [ { key: '1', title: 'Start', steps: [ { key: '1a', text: 'Open Termux and paste the start code.', boxes: [{ label: 'Start code', text: 'bash ~/tally/start.sh && echo ok' }] }, { key: '1b', text: 'Open the map.' } ] } ] };
  await page.locator('.bar').getByRole('button', { name: /New kit/ }).click(); await page.waitForSelector('.way--import');
  await clip(JSON.stringify(kit)); await page.locator('.way--import').getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.locator('.found').getByRole('button', { name: /Import/ }).first().click(); await page.waitForTimeout(800);
  say('1 stored', [kits.length, kits[0] && kits[0].content.kept, kits[0] && kits[0].content.cover]);
  const card = page.locator('.kit', { hasText: 'Tablet start and stop' });
  say('1 card', [await card.locator('.kit__cover').count(), await card.locator('.kit__kept').count(), await card.locator('.act--red').count(), await card.locator('.act--kept').innerText()]);
  await shot('25-card', true); await overflow('card');
  await card.locator('.kit__open').click(); await page.waitForSelector('.keep');
  say('2 keep bar', await page.locator('.keep__head').innerText());
  await page.locator('.cmd__copy').first().click(); await page.waitForTimeout(200);
  say('3 copy', [await readClip(), await page.locator('.cmd__copy').first().innerText()]);
  await page.locator('.step__row', { hasText: '1a' }).locator('input').check(); await page.waitForTimeout(600);
  say('4 ticked', ticks.filter(x => x.kit_id === kits[0].id).length);
  await page.getByRole('button', { name: 'Start over' }).click();
  say('4 asks', await page.locator('.keep__ask p').innerText()); // one tick: singular wording
  await page.locator('.keep__ask').getByRole('button', { name: 'Start over' }).click(); await page.waitForTimeout(800);
  say('4 cleared', [ticks.filter(x => x.kit_id === kits[0].id).length, typeof kits[0].content.last_run, await page.locator('.keep__head').innerText(), await page.locator('.step__row input:checked').count()]);
  await shot('25-kit', true); await overflow('kit');
  // a newer version stays kept
  const v2 = JSON.parse(JSON.stringify(kit)); v2.version = '1.1'; delete v2.keep; v2.phases[0].steps.push({ key: '1c', text: 'Stop when done.' });
  await page.locator('.bar__icon--lead').click(); await page.waitForSelector('.tabs');
  await page.locator('.bar').getByRole('button', { name: /New kit/ }).click(); await page.waitForSelector('.way--import');
  await clip(JSON.stringify(v2)); await page.locator('.way--import').getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.locator('.found').getByRole('button', { name: /Update/ }).first().click(); await page.waitForTimeout(1000);
  say('5 v1.1 still kept', [kits[0].kit_version, kits[0].content.kept, typeof kits[0].content.last_run]);
  // stop keeping: Delete comes back
  await page.goto(page.url()); await page.waitForSelector('.tabs');
  await page.getByRole('button', { name: /^Pinned|^Active/ }).first().click().catch(() => {});
  const card2 = page.locator('.kit', { hasText: 'Tablet start and stop' });
  await card2.locator('.kit__open').click(); await page.waitForSelector('.keep');
  await page.getByRole('button', { name: 'Stop keeping' }).click();
  say('6 asks', await page.locator('.keep__ask p').innerText());
  await page.locator('.keep__ask').getByRole('button', { name: 'Stop keeping' }).click(); await page.waitForTimeout(800);
  say('6 not kept', [kits[0].content.kept, await page.locator('.keep--off').count()]);
  await page.getByRole('button', { name: 'Keep this kit' }).click(); await page.waitForTimeout(800);
  say('7 kept again', kits[0].content.kept);
  await page.evaluate(() => localStorage.setItem('workbook-lang', 'de')); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await page.locator('.kit', { hasText: 'Tablet start and stop' }).locator('.kit__open').click(); await page.waitForSelector('.keep');
  say('8 de', [await page.locator('.keep__head').innerText(), await page.locator('.cmd__copy').first().innerText()]);
  await overflow('de kit');
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
