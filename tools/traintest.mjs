import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:5173/index.html?training=1&q=low', { waitUntil: 'load', timeout: 300000 });
await p.waitForFunction('window.__ready === true', { timeout: 600000, polling: 1000 });
await new Promise((r) => setTimeout(r, 4000));
const st = () => p.evaluate(() => { const g = window.__game, l = g.link; const s = l.latest(); const f = s.fighters.find((x) => x.id === l.localFighterId); return { screen: g.ui.screen, cur: l.current(), step: l.steps()[l.current()]?.id, marker: l.marker(), me: f && { x: +f.pos.x.toFixed(1), z: +f.pos.z.toFixed(1), w: f.weapons.map((w) => w && w.kind) }, card: !!document.querySelector('[class*="train"]') }; });
let s = await st(); console.log('start', JSON.stringify(s));
await p.screenshot({ path: 'shots/ui/training-real-start.png' });
// walk toward the marker using WASD (camera north-up: W=-z, S=+z, A=-x, D=+x)
for (let i = 0; i < 6 && s.step === 'move' && s.marker; i++) {
  const dx = s.marker.x - s.me.x, dz = s.marker.z - s.me.z;
  const keys = []; if (Math.abs(dx) > 1) keys.push(dx > 0 ? 'KeyD' : 'KeyA'); if (Math.abs(dz) > 1) keys.push(dz > 0 ? 'KeyS' : 'KeyW');
  for (const k of keys) await p.keyboard.down(k);
  await new Promise((r) => setTimeout(r, 2500));
  for (const k of keys) await p.keyboard.up(k);
  s = await st(); console.log('walk', JSON.stringify(s));
}
await new Promise((r) => setTimeout(r, 1500));
await p.screenshot({ path: 'shots/ui/training-real-step2.png' });
console.log(errs.slice(0, 5).join('\n') || 'no errors');
await b.close();
