// Render a local HTML file at phone width, report horizontal overflow, save screenshots.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const file = path.resolve(process.argv[2]);
  const out = path.resolve(process.argv[3]);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await page.goto('file://' + file, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const over = [];
    document.querySelectorAll('body *').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > vw + 0.5 || r.left < -0.5)) over.push(el.tagName + '.' + el.className + ' ' + Math.round(r.left) + '-' + Math.round(r.right));
    });
    // children that stick out of their screen sketch
    const clip = [];
    document.querySelectorAll('.scr').forEach((s, i) => {
      const sr = s.getBoundingClientRect();
      s.querySelectorAll('*').forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > sr.right + 0.5) clip.push('screen ' + (i + 1) + ': ' + el.tagName + '.' + el.className + ' "' + (el.textContent || '').trim().slice(0, 30) + '" ' + Math.round(r.right - sr.right));
      });
    });
    const fonts = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family);
    const shots = [...document.querySelectorAll('.ph')].map(e => { const r = e.getBoundingClientRect(); return { y: r.top + window.scrollY, h: r.height }; });
    return { vw, scrollW: document.documentElement.scrollWidth, over: over.slice(0, 20), clip: clip.slice(0, 30), fonts: [...new Set(fonts)], shots, height: document.documentElement.scrollHeight };
  });
  console.log(JSON.stringify({ vw: info.vw, scrollW: info.scrollW, over: info.over, clip: info.clip, fonts: info.fonts, height: info.height, screens: info.shots.length }, null, 1));
  const phs = await page.$$('.ph');
  for (let i = 0; i < phs.length; i++) await phs[i].screenshot({ path: path.join(out, 'screen' + (i + 1) + '.png') });
  await browser.close();
})();
