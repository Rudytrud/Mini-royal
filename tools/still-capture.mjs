// Sharp promotional stills for the scroll journey. Video scrubbing on this VM
// was a 540p upscale; these are native 1080p (landscape) and 1080x1920 (portrait)
// frames from the isolated promo route, encoded as WebP with no upscale.
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'fs';
import { spawnSync } from 'child_process';

const ASSET = '/workspace/public/site/promo';
const TMP = '/tmp/promo-stills';
mkdirSync(TMP, { recursive: true });
mkdirSync(ASSET, { recursive: true });

const QUALITY = process.env.PROMO_Q || 'medium';
const SECTIONS = [
  ['reveal', 0.06],
  ['roads', 0.34],
  ['combat', 0.62],
  ['survivor', 0.88],
];

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage'],
});

async function shoot(width, height, suffix) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 240)));
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:5173/promo.html?q=${QUALITY}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => window.__ready === true, { timeout: 180000 });
  console.log('booted', width, height, Math.round((Date.now() - t0) / 1000) + 's');
  for (const [name, t] of SECTIONS) {
    const a = Date.now();
    const url = await page.evaluate((tt) => {
      window.__promo.setT(tt);
      return document.querySelector('canvas').toDataURL('image/jpeg', 0.92);
    }, t);
    const jpg = `${TMP}/${name}${suffix}.jpg`;
    writeFileSync(jpg, Buffer.from(url.split(',')[1], 'base64'));
    const dest = `${ASSET}/${name}${suffix}.webp`;
    const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', jpg, '-c:v', 'libwebp', '-quality', '86', dest], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error('webp failed ' + dest);
    console.log('still', name + suffix, Math.round((Date.now() - a) / 1000) + 's');
  }
  await page.close();
}

const only = process.env.PROMO_ONLY;
if (!only || only === 'land') await shoot(1920, 1080, '');
if (!only || only === 'port') await shoot(1080, 1920, '-m');
await browser.close();
console.log('stills done');
