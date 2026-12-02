// Headless capture of the isolated promo route. One continuous forward flight,
// then sliced into frame-locked section clips (architecture A: each clip's last
// frame is the next clip's first frame because they are cuts of one take).
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'fs';
import { spawnSync } from 'child_process';

const FRAMES = 20;
const W = 960;
const H = 540;
const FPS = 8;
const OUT = '/tmp/promo-frames';
const ASSET = '/workspace/public/site/promo';
mkdirSync(OUT, { recursive: true });
mkdirSync(`${ASSET}/vid`, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)));
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const t0 = Date.now();
await page.goto('http://127.0.0.1:5173/promo.html', { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => window.__ready === true, { timeout: 180000 });
console.log('booted', Math.round((Date.now() - t0) / 1000) + 's');

for (let i = 0; i < FRAMES; i++) {
  const t = i / (FRAMES - 1);
  const a = Date.now();
  const url = await page.evaluate((tt) => {
    window.__promo.setT(tt);
    return document.querySelector('canvas').toDataURL('image/jpeg', 0.86);
  }, t);
  const buf = Buffer.from(url.split(',')[1], 'base64');
  writeFileSync(`${OUT}/f${String(i).padStart(3, '0')}.jpg`, buf);
  console.log('frame', i, Math.round((Date.now() - a) / 1000) + 's', buf.length);
}
await browser.close();

const sections = [
  ['reveal', 0, 5],
  ['roads', 5, 10],
  ['combat', 10, 15],
  ['survivor', 15, 19],
];

function enc(frames, dest, scale) {
  const list = `${OUT}/list-${dest.split('/').pop()}.txt`;
  writeFileSync(list, frames.map((n) => `file '${OUT}/f${String(n).padStart(3, '0')}.jpg'`).join('\n') + '\n');
  const vf = scale ? `scale=${scale}:-2,unsharp=5:5:0.6:5:5:0.0` : 'unsharp=5:5:0.8:5:5:0.0';
  const g = scale ? 4 : 8;
  const crf = scale ? 23 : 20;
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-r', String(FPS), '-i', list,
    '-an', '-vf', vf, '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p',
    '-g', String(g), '-keyint_min', String(g), '-sc_threshold', '0', '-movflags', '+faststart', dest], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg failed ' + dest);
}

for (const [name, a, b] of sections) {
  const frames = [];
  for (let i = a; i <= b; i++) frames.push(i);
  enc(frames, `${ASSET}/vid/${name}.mp4`);
  enc(frames, `${ASSET}/vid/${name}-m.mp4`, '720');
  const poster = `${OUT}/f${String(a).padStart(3, '0')}.jpg`;
  spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', poster, '-c:v', 'libwebp', '-quality', '82', `${ASSET}/${name}.webp`], { stdio: 'inherit' });
  console.log('section', name, 'frames', frames.length);
}

console.log('done', Math.round((Date.now() - t0) / 1000) + 's');
