
import puppeteer from 'puppeteer-core';
const base = process.argv[2] || 'http://127.0.0.1:4793';
const res = await fetch('https://zerosum-mp.rudytrud-hive.workers.dev/private?map=winter', { headers: { Origin: 'http://localhost:4793' } });
const { room } = await res.json();
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const pages = [];
for (const name of ['Alpha', 'Bravo']) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 960, height: 540 });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await page.goto(base + '/play.html?room=' + room + '&q=low', { waitUntil: 'load', timeout: 120000 });
  pages.push({ name, page, errs });
}
const state = (p) => p.page.evaluate(() => { const l = window.__game?.link; const s = l?.latest?.(); return { status: l?.status, offline: l?.offline, room: l?.roomId, local: l?.localFighterId, phase: s?.phase, humans: s?.fighters?.filter(f => f.owner === 'human').map(f => f.id + ':' + f.name), n: s?.fighters?.length, url: location.search, ui: document.body.innerText.match(/\d+ players? · \d+ AI|Online[^\n]{0,40}/g)?.slice(0,3) }; });
// wait for ready
for (let i = 0; i < 60; i++) { const s = await Promise.all(pages.map(state)); if (s.every(x => x.status === 'online')) break; await new Promise(r => setTimeout(r, 2000)); }
console.log('connected', JSON.stringify(await Promise.all(pages.map(state))));
// click Play in both
for (const p of pages) {
  await p.page.evaluate(() => { const b = document.querySelector('.mr-play'); b?.click(); });
}
let last;
for (let i = 0; i < 40; i++) {
  await new Promise(r => setTimeout(r, 3000));
  last = await Promise.all(pages.map(state));
  if (last.every(x => x.local != null) && last[0].humans?.length === 2) break;
}
console.log('match', JSON.stringify(last));
// jump + move
for (const p of pages) { await p.page.keyboard.press('Space'); await p.page.keyboard.down('KeyW'); }
await new Promise(r => setTimeout(r, 8000));
for (const p of pages) await p.page.keyboard.up('KeyW');
const drops = await Promise.all(pages.map(p => p.page.evaluate(() => { const l = window.__game.link; const s = l.latest(); return s.fighters.filter(f => f.owner === 'human').map(f => ({ id: f.id, name: f.name, drop: f.drop, x: Math.round(f.pos.x), z: Math.round(f.pos.z) })); })));
console.log('after jump', JSON.stringify(drops), 'phase', JSON.stringify((await Promise.all(pages.map(state))).map(s => s.phase)));
for (const p of pages) console.log(p.name, 'errors:', p.errs.length ? p.errs.slice(0, 6).join(' | ') : 'none');
await browser.close();
