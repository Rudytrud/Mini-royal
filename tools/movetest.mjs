import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto('http://127.0.0.1:5173/index.html?q=low', { waitUntil: 'load', timeout: 300000 });
await p.waitForFunction('window.__ready === true', { timeout: 600000, polling: 1000 });
await p.evaluate(() => { const g = window.__game; const orig = g.link.sendInput.bind(g.link); window.__sent = []; g.link.sendInput = (i) => { window.__sent.push({ mx: +i.moveX.toFixed(2), mz: +i.moveZ.toFixed(2), t: performance.now() | 0 }); return orig(i); }; [...document.querySelectorAll('button')].find((x) => /play/i.test(x.textContent || ''))?.click(); });
await p.waitForFunction(() => { const g = window.__game; const s = g.link.latest(); return (s.phase === 'battle') && g.link.localFighterId !== null && s.time > 4; }, { timeout: 800000, polling: 2000 });
const pos = () => p.evaluate(() => { const g = window.__game; const s = g.link.latest(); const f = s.fighters.find((x) => x.id === g.link.localFighterId); return { x: +f.pos.x.toFixed(2), z: +f.pos.z.toFixed(2), screen: g.ui.screen, focus: document.activeElement?.tagName }; });
console.log('start', JSON.stringify(await pos()));
await p.evaluate(() => { window.__sent.length = 0; });
for (const k of ['KeyW', 'KeyD', 'KeyS', 'KeyA']) {
  await p.keyboard.down(k); await new Promise((r) => setTimeout(r, 3000)); await p.keyboard.up(k);
  const s = await p.evaluate(() => { const a = window.__sent; const nz = a.filter((i) => i.mx || i.mz); const r = { sent: a.length, nonzero: nz.length, sample: nz.slice(-1)[0] }; window.__sent.length = 0; return r; });
  console.log(k, JSON.stringify(await pos()), JSON.stringify(s));
}
await b.close();
