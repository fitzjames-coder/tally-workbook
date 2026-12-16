// Walks pictures from the kit file (Step 5) against a stand-in database.
// Usage: node check_app12.js BASE_URL OUTPUT_DIR STORAGE_REF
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
      if (m === 'POST' && !kits.some(k => k.id === body().kit_id)) return json(409, { code: '23503', message: 'foreign key' });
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
  const clip = text => page.evaluate(t => navigator.clipboard.writeText(t), text);
  const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.dismiss(); });
  const outside = []; page.on('request', r => { const h = new URL(r.url()).hostname; if (!['localhost', 'abcdefghijklmnopqrst.supabase.co'].includes(h) && !r.url().startsWith('data:')) outside.push(r.url()); });
  const raw = fs.readFileSync(path.join(__dirname, '..', 'docs', 'examples', 'picture-test.kit.json'), 'utf8');
  const corner = fs.readFileSync('/home/claude/tally-workbook/docs/examples/test-corner-fusion-xtool-m2.kit.json', 'utf8');
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');

  // 1 import the picture kit and open it
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  await clip(raw); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.kit');
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase');
  await page.waitForTimeout(800);
  const imgs = await page.locator('.kpic img').evaluateAll(els => els.map(e => [e.alt, e.naturalWidth > 0, Math.round(e.getBoundingClientRect().width)]));
  say('1 pictures: alt, loaded, width', imgs);
  say('1 captions', await page.locator('.kpic__cap').allInnerTexts());
  say('1 places: big step picture before 1a, step pictures', await page.locator('.phase__body > *').evaluateAll(els => els.map(e => e.className.split(' ')[0] + (e.querySelector('.chip') ? ':' + e.querySelector('.chip').textContent : ''))));
  say('1 dialogs, outside requests', [dialogs, outside]);
  await overflow('kit 390'); await shot('p1-kit', true);
  await page.setViewportSize({ width: 320, height: 640 }); await overflow('kit 320'); await page.setViewportSize({ width: 390, height: 844 });

  say('1 room kept before load (aspect ratio)', await page.locator('.kpic img').evaluateAll(els => els.map(e => e.style.aspectRatio)));
  // 1b a ticked line does not show through the full-size view
  await page.locator('.step', { hasText: 'Compare the photo' }).locator('input').check(); await page.waitForTimeout(300);
  await page.locator('.kpic__btn').first().click(); await page.waitForSelector('.kpic__big');
  say('1b on top at the tick', await page.locator('.step', { hasText: 'Compare the photo' }).locator('input').evaluate(e => { const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!top.closest('.kpic__back'); }));
  await page.keyboard.press('Escape');
  say('1b focus back on the picture', await page.evaluate(() => document.activeElement?.className));

  // 2 tap to see full size, close with the button and with Escape
  await page.locator('.kpic__btn').first().click(); await page.waitForSelector('.kpic__big');
  say('2 big: label, focus', [await page.locator('.kpic__big').getAttribute('aria-label'), await page.evaluate(() => document.activeElement?.className)]);
  await shot('p2-big'); await page.locator('.kpic__close').click(); say('2 closed by button', await page.locator('.kpic__big').count());
  await page.locator('.kpic__btn').nth(1).click(); await page.keyboard.press('Escape'); say('2 closed by Escape', await page.locator('.kpic__big').count());

  // 3 the real test-corner kit shows its drawing
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  await clip(corner); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.kit');
  await page.locator('.kit', { hasText: 'Test corner' }).locator('.kit__open').click(); await page.waitForSelector('.phase'); await page.waitForTimeout(600);
  say('3 below the screen, not loaded yet (lazy)', await page.locator('.kpic img').evaluateAll(els => els.map(e => e.naturalWidth > 0)));
  await page.locator('.kpic').first().scrollIntoViewIfNeeded(); await page.waitForTimeout(600);
  say('3 test corner pictures once scrolled to', await page.locator('.kpic img').evaluateAll(els => els.map(e => [e.alt, e.naturalWidth > 0])));
  await shot('p3-corner');

  // 4 a broken picture and German
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  kits.find(k => k.title === 'Picture test: shelf').content.pictures.photo.data = 'data:image/png;base64,AAAA';
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await page.locator('.strip__lang', { hasText: 'DE' }).click();
  await page.locator('.kit', { hasText: 'Picture test' }).locator('.kit__open').click(); await page.waitForSelector('.phase'); await page.waitForTimeout(800);
  say('4 broken, German', [await page.locator('.kpic--broken').allInnerTexts(), await page.locator('.kpic__btn').first().getAttribute('aria-label')]);
  await page.locator('.kpic__btn').first().click(); say('4 German close', await page.locator('.kpic__close').getAttribute('aria-label')); await page.keyboard.press('Escape');
  await page.locator('.strip__lang', { hasText: 'EN' }).click();

  // 4b a DOCTYPE drawing (Illustrator export) is kept and shown
  const withDoctype = JSON.parse(raw); withDoctype.id = 'doctype-test'; withDoctype.title = 'Doctype test';
  withDoctype.pictures.plan.svg = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<!-- made by hand -->\n' + withDoctype.pictures.plan.svg.replace(' xmlns="http://www.w3.org/2000/svg"', '');
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  await clip(JSON.stringify(withDoctype)); await page.getByRole('button', { name: 'Paste' }).click(); await page.waitForSelector('.found');
  await page.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.kit');
  await page.locator('.kit', { hasText: 'Doctype test' }).locator('.kit__open').click(); await page.waitForSelector('.phase'); await page.waitForTimeout(800);
  say('4b doctype drawing loaded', await page.locator('.kpic img').first().evaluate(e => e.naturalWidth > 0));

  // 4c large kits: the saved copy leaves the pictures out, and stays written
  const big = 'data:image/png;base64,' + 'A'.repeat(700000);
  for (let i = 0; i < 4; i++) kits.push({ id: 'big' + i, title: 'Big ' + i, kit_version: '1.0', source: 'Claude Chat', language: 'en', list: 'active', group_name: null, updated_at: '2026-12-01T00:00:00Z', content: { ...JSON.parse(raw), id: 'big-' + i, pictures: { photo: { alt: 'x', data: big } } } });
  await page.getByRole('button', { name: 'Back' }).click(); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  say('4c saved copy: written, size, has pictures', await page.evaluate(() => { const v = localStorage.getItem('workbook-kits-cache'); return [!!v, v ? v.length : 0, v ? v.includes('base64') : null]; }));
  kits = kits.filter(k => !k.id.startsWith('big')); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');

  // 5 the reader keeps only plain images
  say('5 stored picture names', Object.keys(kits.find(k => k.title === 'Picture test: shelf').content.pictures));
  say('dialogs, outside requests at the end', [dialogs, outside]);
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
