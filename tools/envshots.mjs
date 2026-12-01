// Usage: node tools/envshots.mjs <tag> [q=high] [w=1280] [h=720]
// Renders a FIXED camera set (identical before/after) via previews/world.html and logs draw calls/triangles.
import puppeteer from 'puppeteer-core';
import { writeFileSync, mkdirSync } from 'fs';
const [tag = 'before', q = 'high', W = '1280', H = '720'] = process.argv.slice(2);
export const CAMS = [
  ['overview', 'view=overview'],
  ['coastal-street', 'view=coastal&x=-80&z=82&h=30&pitch=50'],
  ['rivertown', 'view=rivertown&x=-14&z=-22&h=30&pitch=50'],
  ['military', 'view=military&x=92&z=-80&h=32&pitch=50'],
  ['industrial', 'view=industrial&x=-86&z=-80&h=32&pitch=50'],
  ['harbor', 'view=harbor&x=26&z=118&h=32&pitch=50'],
  ['woodlands', 'view=woodlands&x=-112&z=8&h=30&pitch=50'],
  ['farmland', 'view=farmland&x=96&z=20&h=32&pitch=50'],
  ['open-field-sw', 'view=woodlands&x=-40&z=20&h=30&pitch=50'],
  ['open-field-e', 'view=woodlands&x=60&z=-30&h=30&pitch=50'],
  ['river-bank', 'view=bridge&x=14&z=42&h=30&pitch=50'],
  ['quarry', 'view=quarry&x=98&z=92&h=34&pitch=50'],
];
mkdirSync(`shots/env/${tag}`, { recursive: true });
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const rows = [];
for (const [name, qs] of CAMS) {
  if (only && !only.includes(name)) continue;
  const p = await b.newPage(); await p.setViewport({ width: +W, height: +H });
  let info = '', errs = [];
  p.on('console', (m) => { const t = m.text(); if (t.startsWith('renderer.info')) info = t; if (m.type() === 'error') errs.push(t); });
  p.on('pageerror', (e) => errs.push(e.message));
  const t0 = Date.now();
  await p.goto(`http://127.0.0.1:5173/previews/world.html?${qs}&q=${q}`, { waitUntil: 'load', timeout: 300000 });
  await p.waitForFunction('window.__ready === true', { timeout: 600000, polling: 500 }).catch(() => errs.push('ready timeout'));
  const loadS = ((Date.now() - t0) / 1000).toFixed(1);
  await new Promise((r) => setTimeout(r, 1500));
  await p.screenshot({ path: `shots/env/${tag}/${name}.png` });
  const m = info.match(/calls=(\d+) triangles=(\d+)/);
  rows.push({ name, calls: m ? +m[1] : null, tris: m ? +m[2] : null, loadS, errs: errs.filter((e) => !/favicon/.test(e)).slice(0, 3) });
  console.log(JSON.stringify(rows[rows.length - 1]));
  await p.close();
}
writeFileSync(`shots/env/${tag}/perf-${q}.json`, JSON.stringify(rows, null, 1));
await b.close();
