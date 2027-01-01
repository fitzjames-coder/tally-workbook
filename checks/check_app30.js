// Walks the idea bank (Step 16): request, paste, file, list, drawer, states, chew, newer version, promote, delete, offline, stale, German.
// Usage: node check_app30.js BASE_URL OUTPUT_DIR STORAGE_REF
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
  const must = (label, ok) => { if (!ok) problems.push('FAIL ' + label); console.log((ok ? 'ok   ' : 'FAIL ') + label); };
  const seen = (t) => page.getByText(t).first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  const card = (o) => JSON.stringify({ format: 'tally-idea', format_version: 1, version: '1.0', language: 'en', source: 'ChatGPT', status: 'banked', what: 'What it is.', ...o });
  const B = (name, exact = true) => page.getByRole('button', { name, exact });
  const contrast = async label => {
    const bad = await page.evaluate(() => {
      const lum = c => { const m = c.match(/[\d.]+/g).map(Number); if (m.length > 3 && m[3] < .5) return null; const f = m.slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
      return [...document.querySelectorAll('.idea *, .istate, .idrawer *, .iview *, .iview__top *, .iacts *, .ireq *, .rside *, .found *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.getBoundingClientRect().width && !e.disabled).map(e => { let b = e, bg = null; while (b && (bg = lum(getComputedStyle(b).backgroundColor)) === null) b = b.parentElement; const fg = lum(getComputedStyle(e).color); return [e.textContent.slice(0, 30), +((Math.max(fg, bg ?? 1) + .05) / (Math.min(fg, bg ?? 1) + .05)).toFixed(1)]; }).filter(x => x[1] < 4.0);
    });
    if (bad.length) problems.push(label + ': hard to read ' + JSON.stringify(bad));
    const over = await page.evaluate(() => [...document.querySelectorAll('.idea, .iacts > *, .ireq *, .rside *, .iview *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + .5 || r.left < -.5 || e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline'); }).map(e => e.className || e.tagName));
    if (over.length) problems.push(label + ': does not fit ' + JSON.stringify(over));
    await overflow(label);
  };
  const toIdeas = async () => { await page.getByRole('button', { name: /^Roadmap \d/ }).click(); await page.getByRole('button', { name: /^Ideas/ }).click(); };
  // An existing kit and roadmap stay what they are.
  const kit = JSON.parse(fs.readFileSync(path.join(__dirname, 'sample.kit.json'), 'utf8'));
  kits = [{ id: 'k1', list: 'active', title: kit.title, kit_version: kit.version, source: null, language: 'en', group_name: null, content: kit, updated_at: new Date().toISOString() },
    { id: 'r1', list: 'active', title: 'Deck', kit_version: '1.0', source: null, language: 'en', group_name: null, updated_at: new Date().toISOString(), content: { format: 'tally-roadmap', format_version: 1, id: 'deck', title: 'Deck', version: '1.0', language: 'en', features: [{ key: '1', title: 'One', builds: [] }] } }];
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await toIdeas();
  must('empty ideas list', await seen('No ideas yet'));
  await shot('30-01-empty');
  await B('New idea', false).click();
  await contrast('new idea'); await shot('30-02-new');
  await B('Copy Idea Request').click(); await page.waitForTimeout(200);
  const req = await readClip();
  must('request copied', req.startsWith('TALLY WORKBOOK IDEA REQUEST') && req.trimEnd().endsWith('MY IDEA:') && req.includes('"language":"en"'));
  await B('Paste').click(); must('the request itself is turned down', await seen('That is the request itself'));
  await clip('hello there'); await B('Paste').click(); must('other text is turned down', await seen('No idea card in this text'));
  await clip(card({ id: 'x', title: 'X', what: '' })); await B('Paste').click(); must('missing what is named', await seen('no usable "what"'));
  // ChatGPT's answer: words, a code block, curly quotes.
  await clip('Here you go!\n```json\n' + card({ id: 'wall-mount', title: 'Wall mount for the tablet', why: 'I keep looking for it.', question: 'Screws or tape?' }).replace(/"/g, (m, i) => (i % 2 ? '\u201D' : '\u201C')) + '\n```\nSaved.');
  await B('Paste').click(); await page.waitForSelector('.found'); await contrast('idea read'); await shot('30-03-read');
  await B('Save idea').click(); await page.waitForSelector('.idea');
  must('saved as banked, filed away from kits', kits[0].list === 'archived' && kits[0].content.status === 'banked' && (await page.locator('.istate').innerText()) === 'Banked');
  must('lands on the Ideas side', (await page.locator('.rside__btn.is-on').innerText()) === 'Ideas 1');
  // From a file.
  await B('New idea', false).click();
  { const [fc] = await Promise.all([page.waitForEvent('filechooser'), B('Choose file').click()]); await fc.setFiles({ name: 'night.idea.json', mimeType: 'application/json', buffer: Buffer.from(card({ id: 'night', title: 'Night look for the art wall, a rather long title that has to wrap on a phone', status: 'chewing', details: ['Dims after dark', 'Uses what is there'], question: 'Clock or light sensor?' })) }); }
  await page.waitForSelector('.found'); await B('Save idea').click(); await page.waitForSelector('.idea');
  // Same id, another name: a new idea, not lost.
  await B('New idea', false).click(); await clip(card({ id: 'wall-mount', title: 'Wall mount for the bike' })); await B('Paste').click(); await B('Save idea').click(); await page.waitForSelector('.idea');
  must('a taken id under another name becomes its own idea', kits.filter(k => k.content.format === 'tally-idea').map(k => k.content.id).sort().join() === 'night,wall-mount,wall-mount-2');
  await B('New idea', false).click(); await clip(card({ id: 'wall-mount', title: 'Wall mount for the tablet' })); await B('Paste').click(); must('the same version again is turned down', await seen('You already have this version')); await B('Back').click();
  must('chewing comes first', (await page.locator('.idea__title').first().innerText()).startsWith('Night look'));
  await contrast('ideas list'); await shot('30-04-list');
  must('kits and roadmaps untouched by ideas', /Active 1/.test(await page.locator('.tabs').innerText()) && /Archived 0/.test(await page.locator('.tabs').innerText()) && /roadmap 1/i.test(await page.locator('.tabs').innerText()));
  await page.getByRole('button', { name: /^Archived/ }).click(); must('no idea among archived kits', await page.locator('.kit').count() === 0);
  await toIdeas();
  // One open idea.
  const openIdea = async (t) => { await page.locator('.idea', { hasText: t }).click(); await page.waitForSelector('.iview'); };
  await openIdea('Wall mount for the tablet'); await contrast('open idea'); await shot('30-05-open');
  must('Bank it is off while banked', await B('Bank it').isDisabled());
  await B('Copy to chew on it in a chat').click(); await page.waitForTimeout(200);
  const chew = await readClip();
  must('chew text holds the idea and asks for 1.1', chew.startsWith('TALLY WORKBOOK IDEA TO CHEW ON') && chew.includes('"wall-mount"') && chew.includes('version "1.1"') && !/"status": "/.test(chew.split('THE IDEA CARD')[0]));
  await page.waitForTimeout(100); await contrast('after copy'); await shot('30-06-chew');
  await B('Reject').click(); await page.waitForSelector('text=Bring it back'); await contrast('rejected idea'); await shot('30-07-rejected');
  must('rejected is stored', kits.find(k => k.content.id === 'wall-mount').content.status === 'rejected');
  await B('Back').click();
  const dr = page.locator('.idrawer__btn');
  must('drawer is there and closed', (await dr.innerText()) === 'Rejected ideas · 1' && await dr.getAttribute('aria-expanded') === 'false' && await page.locator('.idrawer .idea').count() === 0);
  must('count leaves rejected out', (await page.locator('.rside__btn.is-on').innerText()) === 'Ideas 2');
  await dr.click(); must('drawer opens', await page.locator('.idrawer .idea').isVisible()); await contrast('open drawer'); await shot('30-08-drawer');
  await openIdea('Wall mount for the tablet'); await B('Bring it back').click(); await page.waitForSelector('text=Bank it');
  must('brought back as banked', kits.find(k => k.content.id === 'wall-mount').content.status === 'banked');
  // A newer version from a chat, for a rejected idea: out of the drawer, chewing.
  await B('Reject').click(); await page.waitForSelector('text=Bring it back'); await B('Back').click();
  await B('New idea', false).click(); await clip(card({ id: 'wall-mount', title: 'Wall mount for the tablet', version: '1.1', details: ['Two screws hold it'], question: 'Which wall?' })); await B('Paste').click(); await page.waitForSelector('text=Newer version'); await shot('30-09-newer');
  await B('Update idea').click(); await page.waitForSelector('.iview');
  must('updated, opens, chewing again', (await page.locator('.iview__top .istate').innerText()) === 'Chewing' && (await page.locator('.bar .pill').innerText()) === 'v1.1' && await seen('Two screws hold it'));
  must('the row stayed one', kits.filter(k => k.content.id === 'wall-mount').length === 1);
  // Promote.
  await B('Promote to roadmap').click(); await page.waitForSelector('text=Copy roadmap prompt again'); const pro = await readClip();
  must('promote copies the roadmap prompt with the idea', pro.startsWith('TALLY WORKBOOK ROADMAP PROMPT') && pro.includes('Two screws hold it') && pro.trimEnd().endsWith('ask your first question.'));
  must('promoted is stored', kits.find(k => k.content.id === 'wall-mount').content.status === 'promoted'); await contrast('promoted'); await shot('30-10-promoted');
  await B('Back').click();
  // A newer version leaves it promoted.
  await B('New idea', false).click(); await clip(card({ id: 'wall-mount', title: 'Wall mount for the tablet', version: '1.2' })); await B('Paste').click(); await B('Update idea').click(); await page.waitForSelector('.iview');
  must('a promoted idea stays promoted', (await page.locator('.iview__top .istate').innerText()) === 'Promoted');
  // Delete asks first.
  await B('Reject').click(); await page.waitForSelector('text=Bring it back'); await B('Delete for good').click(); await page.waitForSelector('.sheet'); await shot('30-11-delete');
  await B('Cancel').click(); must('Cancel keeps it', kits.some(k => k.content.id === 'wall-mount'));
  await B('Delete for good').click(); await page.locator('.sheet').getByRole('button', { name: 'Delete for good' }).click(); await page.waitForSelector('.tabs');
  must('deleted for good, back on Ideas', !kits.some(k => k.content.id === 'wall-mount') && await page.locator('.rside__btn.is-on').innerText() === 'Ideas 2' && await page.locator('.idrawer').count() === 0);
  // A refused save says so and changes nothing.
  await openIdea('Wall mount for the bike'); mode = 'savefail'; await B('Chewing').click(); await page.waitForSelector('.note--red'); mode = 'ok';
  must('refused save is said, state kept', (await page.locator('.iview__top .istate').innerText()) === 'Banked');
  await B('Back').click();
  // The answer to a save is lost: one idea, not two.
  await B('New idea', false).click(); await clip(card({ id: 'lost', title: 'Lost answer' })); await B('Paste').click(); loseNext = 1; await B('Save idea').click(); await page.waitForSelector('.idea', { timeout: 30000 }).catch(() => {});
  must('a lost answer makes one idea', kits.filter(k => k.content.id.startsWith('lost')).length === 1 && await page.locator('.idea', { hasText: 'Lost answer' }).count() === 1);
  // The answer to a state tap is lost: done, and nobody is blamed.
  await openIdea('Lost answer'); loseNext = 1; await B('Chewing').click(); await page.waitForFunction(() => document.querySelector('.iview__top .istate').textContent === 'Chewing', null, { timeout: 30000 }).catch(() => {});
  must('a lost state answer ends right, without a warning', (await page.locator('.iview__top .istate').innerText()) === 'Chewing' && await page.locator('.note--red').count() === 0 && loseNext === 0);
  await page.waitForTimeout(100); must('focus sits on the state line', await page.evaluate(() => document.activeElement.className === 'iview__top'));
  // Changed elsewhere meanwhile: said, and not undone. Same for delete.
  const lost = kits.find(k => k.content.id === 'lost'); lost.content = { ...lost.content, status: 'promoted' };
  await B('Reject').click(); must('a stale tap is said', await seen('changed on another device') && lost.content.status === 'promoted');
  await B('Reject').click(); await page.waitForSelector('text=Bring it back'); { const k = kits.find(x => x.content.id === 'lost'); k.content = { ...k.content, status: 'banked' }; }
  await B('Delete for good').click(); await page.locator('.sheet').getByRole('button', { name: 'Delete for good' }).click(); must('an idea brought back elsewhere is not deleted', await seen('changed on another device') && kits.some(k => k.content.id === 'lost'));
  await B('Back').click();
  // A newer card under another name says what it replaces; too much text is turned down.
  await B('New idea', false).click(); await clip(card({ id: 'lost', title: 'Other name', version: '1.1' })); await B('Paste').click(); must('names the idea it replaces', await seen('Replaces: Lost answer')); await B('Cancel').click();
  await clip(card({ id: 'many', title: 'Many', details: Array.from({ length: 41 }, (_, i) => 'p' + i) })); await B('Paste').click(); must('too many details are turned down', await seen('too long to keep whole')); await B('Back').click();
  // Offline: readable, copyable, no changes.
  mode = 'down'; await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.tabs', { timeout: 30000 }); await page.waitForSelector('.note'); await toIdeas(); await page.waitForSelector('.idea');
  await openIdea('Night look'); must('offline: changes off, copy on', await B('Bank it').isDisabled() && await B('Promote to roadmap').isDisabled() && await B('Copy to chew on it in a chat').isEnabled()); await shot('30-12-offline');
  mode = 'ok'; await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  // An idea card on New kit is pointed the right way.
  await B('New kit', false).click(); await clip(card({ id: 'z', title: 'Z' })); await page.locator('.way--import').getByRole('button', { name: 'Paste' }).click(); must('New kit points to Ideas', await seen('This is an idea card')); await B('Back').click();
  // Roadmaps still work.
  await page.getByRole('button', { name: /^Roadmap \d/ }).click(); await B('Roadmaps').click(); must('roadmap card still there', await page.getByText('Deck').first().isVisible()); await shot('30-13-maps');
  // German.
  await page.evaluate(() => localStorage.setItem('workbook-lang', 'de')); await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.tabs');
  await page.getByRole('button', { name: /^Roadmap \d/ }).click(); await page.getByRole('button', { name: /^Ideen/ }).click(); await contrast('German list'); await shot('30-14-de-list');
  await page.locator('.idea').first().click(); await page.waitForSelector('.iview'); await contrast('German idea'); await shot('30-15-de-idea', true);
  await page.getByRole('button', { name: 'Zurück' }).click(); await page.getByRole('button', { name: /Neue Idee/ }).click(); await contrast('German new'); await shot('30-16-de-new');
  await page.setViewportSize({ width: 320, height: 640 }); await contrast('small phone new'); await page.getByRole('button', { name: 'Zurück' }).click(); await contrast('small phone list'); await page.locator('.idea').first().click(); await contrast('small phone idea'); await shot('30-17-small', true);
  console.log('PROBLEMS ' + JSON.stringify(problems));
  await browser.close();
})().catch(e => { console.log('CRASH ' + e.message.slice(0, 600)); process.exit(1); });
