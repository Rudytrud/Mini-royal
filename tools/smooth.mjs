import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const p = await b.newPage(); await p.setViewport({ width: 960, height: 540 });
await p.goto('http://127.0.0.1:5174/broadcast.html?q=low', { waitUntil: 'load', timeout: 180000 });
await p.waitForFunction('window.__ready === true', { timeout: 400000, polling: 1000 });
await p.waitForFunction(() => { const s = window.__game.link.latest(); return s.phase === 'battle' && s.time > 8; }, { timeout: 400000, polling: 2000 });
const r = await p.evaluate(() => new Promise((res) => {
  const g = window.__game; const s = g.link.latest();
  const ids = s.fighters.filter((f) => f.alive && Math.hypot(f.vel.x, f.vel.z) > 2).slice(0, 6).map((f) => f.id);
  const last = {}, steps = []; let frames = 0; const t0 = performance.now();
  const tick = () => {
    frames++;
    for (const id of ids) { const v = g.actors.fighterPos(id); if (!v) continue; const l = last[id]; if (l) steps.push(Math.hypot(v.x - l.x, v.z - l.z)); last[id] = { x: v.x, z: v.z }; }
    if (performance.now() - t0 < 5000) requestAnimationFrame(tick); else {
      const moving = steps.filter((x) => x > 1e-4); moving.sort((a, b) => a - b);
      const zero = steps.length - moving.length;
      res({ frames, fps: (frames / 5).toFixed(1), samples: steps.length, frozenFrames: zero, median: moving[Math.floor(moving.length / 2)]?.toFixed(3), p95: moving[Math.floor(moving.length * 0.95)]?.toFixed(3), max: moving[moving.length - 1]?.toFixed(3) });
    }
  };
  requestAnimationFrame(tick);
}));
console.log(JSON.stringify(r));
await b.close();
