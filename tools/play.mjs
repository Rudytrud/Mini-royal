// Boot the real game, join a match via the arena link, wait for battle, screenshot.
import puppeteer from 'puppeteer-core';
const [url, out, w = '1280', h = '720', waitBattle = '90000'] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: +w, height: +h });
const errs = []; p.on('pageerror', (e) => errs.push('pageerror: ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(url, { waitUntil: 'load', timeout: 180000 });
await p.waitForFunction('window.__ready === true', { timeout: 300000, polling: 1000 });
// press the real PLAY button
const clicked = await p.evaluate(() => { const btn = [...document.querySelectorAll('button')].find((x) => /play/i.test(x.textContent || '')); if (btn) { btn.click(); return btn.textContent.trim(); } return null; });
console.log('clicked:', clicked);
const t0 = Date.now();
await p.waitForFunction(() => { const g = window.__game; const s = g?.link?.latest(); return s && (s.phase === 'battle' || s.phase === 'final') && g.link.localFighterId !== null && s.time > 6; }, { timeout: +waitBattle + 120000, polling: 2000 }).catch(() => console.log('battle wait timed out'));
const st = await p.evaluate(() => { const g = window.__game; const s = g.link.latest(); const me = s.fighters.find((f) => f.id === g.link.localFighterId); return { phase: s.phase, t: s.time.toFixed(1), alive: s.aliveCount, humans: s.humanCount, me: me && { name: me.name, hp: me.hp, owner: me.owner, control: me.control, pos: me.pos }, screen: g.ui.screen, calls: g.ctx.renderer.info.render.calls, tris: g.ctx.renderer.info.render.triangles }; });
console.log('state', JSON.stringify(st), 'waited', ((Date.now() - t0) / 1000).toFixed(0) + 's');
// simulate holding W+D for a moment so we see movement
await p.keyboard.down('KeyW'); await new Promise((r) => setTimeout(r, 2500)); await p.keyboard.up('KeyW');
const moved = await p.evaluate(() => { const g = window.__game; const s = g.link.latest(); return s.fighters.find((f) => f.id === g.link.localFighterId)?.pos; });
console.log('after W:', JSON.stringify(moved));
await p.screenshot({ path: out });
console.log(errs.slice(0, 10).join('\n') || 'no errors');
await b.close();
