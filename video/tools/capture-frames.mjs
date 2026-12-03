// Extra real frames from the isolated promo camera, plus a few /play.html shots.
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'fs';

const OUT = '/workspace/video/public/captures';
mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage'],
});

const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 180)));
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
const t0 = Date.now();
await page.goto('http://127.0.0.1:5173/promo.html?q=medium', { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => window.__ready === true, { timeout: 180000 });
console.log('promo', Math.round((Date.now() - t0) / 1000) + 's');

const times = [0.12, 0.28, 0.48, 0.7, 0.84, 0.96];
for (let i = 0; i < times.length; i++) {
  const a = Date.now();
  const url = await page.evaluate((tt) => {
    window.__promo.setT(tt);
    return document.querySelector('canvas').toDataURL('image/jpeg', 0.9);
  }, times[i]);
  const name = `fly-${String(i).padStart(2, '0')}.jpg`;
  writeFileSync(`${OUT}/${name}`, Buffer.from(url.split(',')[1], 'base64'));
  console.log(name, Math.round((Date.now() - a) / 1000) + 's');
}

// Real menu + match frames. Low quality so a software GPU can produce a picture at all.
const play = await browser.newPage();
play.on('pageerror', (e) => console.log('playerror', String(e).slice(0, 180)));
await play.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
try {
  const p0 = Date.now();
  await play.goto('http://127.0.0.1:5173/play.html?q=low', { waitUntil: 'domcontentloaded', timeout: 180000 });
  await play.waitForFunction(() => window.__ready === true, { timeout: 150000 });
  console.log('play ready', Math.round((Date.now() - p0) / 1000) + 's');
  await play.waitForSelector('.mr-play', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 800));
  await play.screenshot({ path: `${OUT}/menu.jpg`, type: 'jpeg', quality: 86 });
  await play.click('.mr-play');
  await play.waitForSelector('button', { timeout: 15000 });
  const clicked = await play.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((el) => /enter next match/i.test(el.textContent || ''));
    if (!b) return false;
    b.click();
    return true;
  });
  console.log('queued', clicked);
  // Lobby is ~15s, then the match. Grab whatever is on screen at a few points.
  for (const [name, wait] of [['lobby.jpg', 4000], ['match-a.jpg', 14000], ['match-b.jpg', 8000]]) {
    await new Promise((r) => setTimeout(r, wait));
    await play.screenshot({ path: `${OUT}/${name}`, type: 'jpeg', quality: 82 });
    const label = await play.evaluate(() => document.body.innerText.slice(0, 80).replace(/\s+/g, ' '));
    console.log(name, label);
  }
} catch (err) {
  console.log('play capture skipped', String(err).slice(0, 200));
}

await browser.close();
console.log('capture done', Math.round((Date.now() - t0) / 1000) + 's');
