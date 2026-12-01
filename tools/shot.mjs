// Usage: node tools/shot.mjs <url> <out.png> [width] [height] [waitMs] [evalJs]
// Headless Chrome with SwiftShader WebGL. Prints console errors.
import puppeteer from 'puppeteer-core';
const [url, out, w = '1600', h = '900', wait = '4000', js = ''] = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage();
await page.setViewport({ width: +w, height: +h, deviceScaleFactor: 1 });
const errs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await new Promise((r) => setTimeout(r, +wait));
if (js) { const r = await page.evaluate(js); if (r !== undefined) console.log('eval:', JSON.stringify(r)); await new Promise((r) => setTimeout(r, 1500)); }
await page.screenshot({ path: out });
console.log(errs.slice(0, 20).join('\n') || 'no console errors');
await browser.close();
