// Walks the roadmap Update sheet and change band (Step 9b) against a stand-in database.
// Usage: node check_app16.js BASE_URL OUTPUT_DIR STORAGE_REF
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
  const clip = text => page.evaluate(t => navigator.clipboard.writeText(t), text);
  const readClip = () => page.evaluate(() => navigator.clipboard.readText());
  const rm = { format: 'tally-roadmap', format_version: 1, id: 'brief-app', title: 'TALLY BRIEF', version: '1.0', language: 'en', source: 'Claude Chat',
    features: [ { key: '1', title: 'App shell', builds: [{ key: '1a', title: 'Repo and sign-in' }, { key: '1b', title: 'Aviation tab' }] },
      { key: '2', title: 'YouTube cards', builds: [{ key: '2a', title: 'Channel list' }, { key: '2b', title: 'Latest video' }] } ] };
  kits = [{ id: 'r1', title: rm.title, kit_version: '1.0', source: 'Claude Chat', language: 'en', list: 'active', group_name: null, updated_at: new Date().toISOString(), content: rm }];
  ticks = [{ kit_id: 'r1', step_key: '1a' }, { kit_id: 'r1', step_key: 'f1' }]; notes = [{ kit_id: 'r1', phase_key: '1', body: 'Tablet works' }];
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await page.getByRole('button', { name: /^Roadmap/ }).click(); await page.waitForSelector('.road');
  say('1 card buttons', await page.locator('.road__acts button').allInnerTexts());
  await page.locator('.road').getByRole('button', { name: 'Update' }).click(); await page.waitForSelector('.sheet');
  say('2 sheet', [await page.locator('.sheet__title').innerText(), await page.locator('.rsheet__step').allInnerTexts(), await page.locator('.sheet .way__row button').allInnerTexts()]);
  await page.locator('.sheet').getByRole('button', { name: 'Copy text' }).click(); await page.waitForTimeout(200);
  const sent = await readClip();
  say('2 copied', [sent.startsWith('TALLY WORKBOOK ROADMAP UPDATE'), sent.includes('[x] Feature 1: App shell'), sent.includes('    [x] 1a Repo and sign-in'), sent.includes('    [ ] 1b Aviation tab'), sent.includes('My notes: Tablet works'), sent.includes('"No change"')]);
  await shot('20-2-sheet');
  // wrong roadmap
  const other = { ...rm, id: 'other', version: '2.0' };
  await clip(JSON.stringify(other)); await page.getByRole('button', { name: 'Import text update' }).click(); await page.waitForTimeout(300);
  say('3 other roadmap', await page.locator('.way__problem').innerText());
  // same version
  await clip(JSON.stringify(rm)); await page.getByRole('button', { name: 'Import text update' }).click(); await page.waitForTimeout(300);
  say('3 same version', await page.locator('.way__problem').innerText());
  // a newer version, wrapped in chat words and a code fence
  const v2 = JSON.parse(JSON.stringify(rm)); v2.version = '1.1'; v2.features[0].builds = [{ key: '1a', title: 'Repo, hosting and sign-in' }]; v2.features[1].builds.push({ key: '2c', title: 'Watch later' });
  await clip('Here is the update {as asked}:\n```json\n' + JSON.stringify(v2, null, 1) + '\n```\nChanged: 1b dropped, 2c added.');
  await page.getByRole('button', { name: 'Import text update' }).click(); await page.waitForSelector('.found');
  say('4 found', [await page.locator('.found__head .pill').innerText(), await page.locator('.found__facts').first().innerText()]);
  await page.locator('.found').getByRole('button', { name: 'Update roadmap' }).click(); await page.waitForTimeout(800);
  say('4 sheet closed', await page.locator('.sheet').count());
  say('4 stored', [kits[0].kit_version, kits[0].content.changes && kits[0].content.changes.added.map(x => x.key), kits[0].content.changes && kits[0].content.changes.removed.map(x => x.key), kits[0].content.changes && kits[0].content.changes.renamed.map(x => x.key)]);
  say('4 band', await page.locator('.rchange').innerText());
  say('4 ticks kept', [await page.locator('.rbuild', { hasText: 'Repo, hosting' }).locator('input').isChecked(), await page.locator('.rhead__count').innerText()]);
  await shot('20-4-band', true); await overflow('4 band');
  // a file update ending in .md, from the open roadmap
  const v3 = JSON.parse(JSON.stringify(v2)); v3.version = '1.2'; v3.features.push({ key: '3', title: 'Polish' });
  const fs2 = require('fs'); const f = path.join(out, 'brief-app.roadmap.md'); fs2.writeFileSync(f, '# Roadmap\n\n```json\n' + JSON.stringify(v3) + '\n```\n');
  await page.locator('.rupdate:not(.rupdate--end)').click(); await page.waitForSelector('.sheet');
  await page.locator('.sheet .way__file').setInputFiles(f); await page.waitForSelector('.found');
  say('5 file found', await page.locator('.found__facts').first().innerText());
  await page.locator('.found').getByRole('button', { name: 'Update roadmap' }).click(); await page.waitForTimeout(800);
  say('5 band', [kits[0].kit_version, await page.locator('.rchange__head').innerText(), await page.locator('.rfeat').count()]);
  // German words
  await page.evaluate(() => localStorage.setItem('workbook-lang', 'de')); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await page.getByRole('button', { name: /^Roadmap/ }).click(); await page.locator('.road').getByRole('button', { name: 'Aktualisieren' }).click(); await page.waitForSelector('.sheet');
  say('6 de sheet', [await page.locator('.sheet__title').innerText(), await page.locator('.sheet .way__row button').allInnerTexts()]);
  await overflow('6 de sheet');
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
