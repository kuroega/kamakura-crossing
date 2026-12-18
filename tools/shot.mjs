// Headless screenshot tool (system Chrome + puppeteer-core).
// Usage:
//   node tools/shot.mjs --url "http://localhost:8123/dev.html?m=props/crossing&cam=10,3,10&look=0,1,0" --out /abs/path/shot.jpg [--w 1280 --h 720 --timeout 60000 --frames 30]
// The page should set window.__ready = true once it has rendered enough frames (dev.html / index.html do).
// Console errors/warnings from the page are printed to stdout so you can debug.
import puppeteer from 'puppeteer-core';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']);
  return acc;
}, []));
const url = args.url;
const out = args.out || 'shot.jpg';
const w = Number(args.w || 1280), h = Number(args.h || 720);
const timeout = Number(args.timeout || 90000);
if (!url) { console.error('missing --url'); process.exit(2); }

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: [
    '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--ignore-gpu-blocklist', '--use-angle=metal',
    '--enable-gpu', '--no-first-run', '--no-default-browser-check', '--mute-audio',
    `--window-size=${w},${h}`
  ],
  defaultViewport: { width: w, height: h, deviceScaleFactor: 1 }
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { const t = m.type(); if (t === 'error' || t === 'warn' || t === 'warning' || m.text().startsWith('[dev]')) logs.push(`[${t}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack || ''}`));
let ok = true;
try {
  await page.goto(url, { waitUntil: 'load', timeout });
  await page.waitForFunction('window.__ready === true || window.__failed === true', { timeout, polling: 250 });
  const failed = await page.evaluate('window.__failed === true');
  if (failed) ok = false;
} catch (e) {
  ok = false;
  logs.push('[shot] ' + e.message);
}
const info = await page.evaluate('JSON.stringify(window.__info || {})').catch(() => '{}');
const type = out.endsWith('.png') ? 'png' : 'jpeg';
await page.screenshot({ path: out, type, quality: type === 'jpeg' ? 88 : undefined });
await browser.close();
console.log(logs.slice(0, 80).join('\n'));
console.log('[shot] info: ' + info);
console.log(`[shot] ${ok ? 'OK' : 'FAILED/TIMEOUT'} → ${out}`);
process.exit(ok ? 0 : 1);
