// Look-dev A/B tool: loads the page once, then for each variant runs a JS snippet in the page
// (window.__app is the live app), lets TRAA / auto exposure settle, screenshots it, and finally
// lays every variant out on one labelled contact sheet.
//   node tools/lookdev.mjs --url "http://127.0.0.1:8123/index.html?shot=1&view=beach&t=20" \
//        --variants /abs/variants.json --out /abs/dir/prefix [--w 960 --h 540 --frames 45]
// variants.json: [{ "name": "base", "js": "" }, { "name": "g.97", "js": "__app.sky.sky.mieDirectionalG.value = .97" }]
import puppeteer from 'puppeteer-core';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']);
  return acc;
}, []));
const w = Number(args.w || 960), h = Number(args.h || 540), frames = Number(args.frames || 45);
const variants = JSON.parse(readFileSync(args.variants, 'utf8'));
const out = args.out;

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: ['--enable-unsafe-webgpu', '--enable-features=WebGPU', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-gpu',
    '--no-first-run', '--mute-audio', '--allow-file-access-from-files', `--window-size=${w},${h}`],
  defaultViewport: { width: w, height: h, deviceScaleFactor: 1 }
});
const page = await browser.newPage();
const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
await page.goto(args.url, { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction('window.__ready === true || window.__failed === true', { timeout: 180000, polling: 250 });

const settle = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
const shots = [];
for (const v of variants) {
  try { await page.evaluate(`(async () => { ${v.js || ''} })()`); } catch (e) { errs.push(`${v.name}: ${e.message}`); }
  await settle(frames);
  const file = `${out}_${v.name.replace(/[^\w.-]+/g, '_')}.jpg`;
  await page.screenshot({ path: file, type: 'jpeg', quality: 88 });
  const ev = await page.evaluate('window.__app?.post?.AE?.value?.toFixed(3)');
  shots.push({ label: `${v.name}  (EV×${ev})`, file });
}

const cells = shots.map((s) => `<figure><img src="file://${s.file}"><figcaption>${s.label}</figcaption></figure>`).join('');
const cols = shots.length > 4 ? 3 : 2;
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#111;color:#eee;font:600 18px sans-serif}
main{display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px;padding:8px}figure{margin:0;position:relative}img{width:100%;display:block}
figcaption{position:absolute;left:8px;bottom:6px;background:rgba(0,0,0,.65);padding:3px 8px;border-radius:5px}</style><main>${cells}</main>`;
const tmp = join(dirname(out), '_lookdev.html');
writeFileSync(tmp, html);
const sheet = await browser.newPage();
await sheet.setViewport({ width: 1600, height: 900 });
await sheet.goto('file://' + tmp, { waitUntil: 'load' });
await sheet.screenshot({ path: `${out}_sheet.jpg`, type: 'jpeg', quality: 85, fullPage: true });
await browser.close();
if (errs.length) console.log([...new Set(errs)].slice(0, 12).join('\n'));
console.log('sheet →', `${out}_sheet.jpg`);
