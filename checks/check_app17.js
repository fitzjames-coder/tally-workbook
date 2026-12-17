// Walks the Workbook bot (Step 7): a kit from the bot, the language choice, and a question inside a kit kept as a note, against stand-ins for the database and the bot.
// Usage: node check_app17.js BASE_URL OUTPUT_DIR STORAGE_REF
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
  // The bot, stood in: it keeps what the phone asked and answers by mode.
  const botCalls = []; let botMode = 'ok'; let botDelay = 300;
  const botKit = { format: 'tally-kit', format_version: 1, id: 'eier-kochen', title: 'Eier kochen', version: '1.0', language: 'de', source: 'Something else', level: 'detailed',
    summary: 'Weiche oder harte Eier.', phases: [{ key: '1', title: 'Kochen', steps: [{ key: '1a', text: 'Eier ins Wasser legen.' }, { key: '1b', text: 'Aufkochen.' }], checkpoint: { key: 'C1', text: 'Der Wecker klingelt.' } }] };
  await page.route('**/api/bot', async r => {
    const req = r.request(); const b = JSON.parse(req.postData() || '{}'); botCalls.push({ auth: req.headers()['authorization'], ...b });
    await new Promise(res => setTimeout(res, botDelay));
    if (botMode !== 'ok') return r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: botMode }) });
    if (b.mode === 'kit') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: JSON.stringify(botKit), source: 'Workbook bot' }) });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: 'Use the **orbital** sander.\nThen wipe it.' }) });
  });
  const clip = () => page.evaluate(() => navigator.clipboard.readText());

  // 1 make a kit with the bot
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  const bot = page.locator('section[aria-labelledby="bot-title"]');
  say('1 bot card title, button disabled when empty', [await bot.locator('.card__title').innerText(), await bot.getByRole('button', { name: 'Make kit' }).isDisabled()]);
  await bot.locator('textarea').fill('How do I boil eggs');
  await bot.getByRole('radio', { name: 'Detailed' }).click(); await bot.getByRole('radio', { name: 'German' }).click();
  botDelay = 800; await bot.getByRole('button', { name: 'Make kit' }).click(); await page.waitForTimeout(200);
  say('1 while writing: note, make, paste, file disabled', [await bot.locator('.note').innerText(), await bot.getByRole('button', { name: 'Make kit' }).isDisabled(), await page.getByRole('button', { name: 'Paste' }).isDisabled(), await page.getByRole('button', { name: 'Choose file' }).isDisabled()]);
  await page.waitForSelector('section[aria-labelledby="bot-title"] .found');
  say('1 asked', botCalls.map(c => [c.auth, c.mode, c.level, c.lang, c.question]));
  say('1 found in bot card', await bot.locator('.found').innerText());
  say('1 import card shows nothing', await page.locator('section[aria-labelledby="import-title"] .found').count());
  await overflow('new kit 390'); await shot('b1-found', true);
  await bot.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.tabs');
  say('1 stored source, language, level', [kits[0].source, kits[0].language, kits[0].content.level, kits[0].title]);

  // 2 the bot fails
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  say('2 choices kept', await bot.locator('[role=radio][aria-checked=true]').allInnerTexts());
  botMode = 'botBusy'; botDelay = 50;
  await bot.locator('textarea').fill('Another'); await bot.getByRole('button', { name: 'Make kit' }).click(); await page.waitForTimeout(300);
  say('2 busy message', await bot.locator('.note--red').innerText());
  botMode = 'botNotSetUp'; await bot.getByRole('button', { name: 'Make kit' }).click(); await page.waitForTimeout(300);
  say('2 not set up', await bot.locator('.note--red').innerText());
  botMode = 'ok';
  // a second kit of the same name is added beside the first, not turned down
  await bot.getByRole('button', { name: 'Make kit' }).click(); await page.waitForSelector('section[aria-labelledby="bot-title"] .found');
  say('2 same name again: found label', await bot.locator('.found__label').innerText());
  await bot.getByRole('button', { name: 'Import kit' }).click(); await page.waitForSelector('.tabs');
  say('2 kit codes now', kits.map(k => k.content.id));
  await page.locator('.bar__new').click(); await page.waitForSelector('.way');
  // an answer that is not a kit
  await page.route('**/api/bot', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: 'Sorry, I cannot.' }) }), { times: 1 });
  await bot.locator('textarea').fill('Odd'); await bot.getByRole('button', { name: 'Make kit' }).click(); await page.waitForTimeout(300);
  say('2 not a kit', await bot.locator('.note--red').innerText());

  // 3 the format prompt in German
  const ai = page.locator('section[aria-labelledby="ai-title"]');
  await ai.getByRole('radio', { name: 'German' }).click(); await ai.getByRole('button', { name: 'Copy format prompt' }).click(); await page.waitForTimeout(200);
  const pr = await clip();
  say('3 prompt asks for German, still the ChatGPT version', [pr.includes('"language": "de". Write all the kit text in German'), pr.includes('downloadable file'), pr.includes('Workbook bot')]);
  await page.getByRole('button', { name: 'Back' }).click(); await page.waitForSelector('.tabs');

  // 4 ask the bot inside a kit and keep the answer
  await page.locator('.kit__open').first().click(); await page.waitForSelector('.phase');
  await page.getByRole('button', { name: 'Ask the bot about step 1' }).click(); await page.waitForSelector('.sheet');
  say('4 sheet', [await page.locator('.sheet__title').innerText(), await page.locator('.sheet__body').first().innerText()]);
  botDelay = 600;
  await page.locator('#bot-ask').fill('Why boil?'); await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await page.waitForTimeout(100); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  say('4 Escape while asking keeps the sheet', await page.locator('.sheet').count());
  await page.waitForSelector('.botanswer'); botDelay = 50;
  const ask = botCalls[botCalls.length - 1];
  say('4 asked: mode, lang, question, context', [ask.mode, ask.lang, ask.question, ask.context]);
  say('4 answer shown', await page.locator('.botanswer').innerText());
  await shot('b4-answer', true);
  await page.getByRole('button', { name: 'Keep as note' }).click(); await page.waitForTimeout(1500);
  say('4 kept: band, keep disabled', [await page.locator('.sheet .band--green').innerText(), await page.getByRole('button', { name: 'Keep as note' }).isDisabled()]);
  await page.getByRole('button', { name: 'Close' }).click();
  say('4 notes box', await box(1).inputValue());
  say('4 saved on server', notes.map(n => n.body));
  // 5 a second answer goes after what is there
  await page.getByRole('button', { name: 'Ask the bot about step 1' }).click(); await page.waitForSelector('.sheet');
  await page.locator('#bot-ask').fill('And then?'); await page.getByRole('button', { name: 'Ask', exact: true }).click(); await page.waitForSelector('.botanswer');
  await page.getByRole('button', { name: 'Keep as note' }).click(); await page.waitForTimeout(1500); await page.getByRole('button', { name: 'Close' }).click();
  say('5 notes now', await box(1).inputValue());
  // 6 the bot fails on a question
  botMode = 'botLost';
  await page.getByRole('button', { name: 'Ask the bot about step 1' }).click(); await page.waitForSelector('.sheet');
  await page.locator('#bot-ask').fill('Q'); await page.getByRole('button', { name: 'Ask', exact: true }).click(); await page.waitForTimeout(300);
  say('6 error, no keep button', [await page.locator('.sheet .band--red').innerText(), await page.getByRole('button', { name: 'Keep as note' }).count()]);
  botMode = 'ok';
  await page.keyboard.press('Escape');
  // 7 German and 320 wide
  await page.locator('.strip__lang', { hasText: 'DE' }).click(); await page.waitForTimeout(200);
  say('7 German buttons', await page.locator('.phase .ask').allInnerTexts());
  await page.setViewportSize({ width: 320, height: 640 }); await overflow('kit de 320');
  await page.getByRole('button', { name: /Den Bot zu Schritt 1/ }).click(); await page.waitForSelector('.sheet'); await overflow('bot sheet de 320'); await shot('b7-sheet-de-320');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Zurück|Back/ }).click(); await page.waitForSelector('.tabs');
  await page.locator('.bar__new').click(); await page.waitForSelector('.way'); await overflow('new kit de 320'); await shot('b7-new-de-320', true);
  console.log('PROBLEMS: ' + JSON.stringify(problems));
  await browser.close();
})();
