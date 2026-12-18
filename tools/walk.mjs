// Walk test: loads the page with ?auto=1, snapshots the body-cam every --every seconds for
// --secs seconds of real time, logs where the walker is, and lays the frames out on a sheet.
//   node tools/walk.mjs --url "http://127.0.0.1:8123/index.html?shot=1&auto=1&q=medium" --out /abs/dir/walk --secs 100 --every 7
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']);
  return acc;
}, []));
const w = Number(args.w || 960), h = Number(args.h || 540), secs = Number(args.secs || 90), every = Number(args.every || 6);
const dpr = Number(args.dpr || 1), noshots = args.noshots === 'true';
const out = args.out;
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--enable-unsafe-webgpu', '--enable-features=WebGPU', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-gpu',
    '--no-first-run', '--mute-audio', '--allow-file-access-from-files', `--window-size=${w},${h}`],
  defaultViewport: { width: w, height: h, deviceScaleFactor: dpr }
});
const page = await browser.newPage();
const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
// frame-time logger: every rAF interval after the scene is ready, plus the long ones with where they happened
await page.evaluateOnNewDocument(() => {
  window.__ft = { d: [], long: [], t: 0 };
  const loop = (now) => {
    if (window.__ready) {
      if (__ft.t) { const d = now - __ft.t; __ft.d.push(d); if (d > 50) { const p = window.__app?.player.pos; __ft.long.push([+(now / 1000).toFixed(1), Math.round(d), p ? +p.x.toFixed(1) : 0, p ? +p.z.toFixed(1) : 0]); } }
      __ft.t = now;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});
const tGo = Date.now();
await page.goto(args.url, { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction('window.__ready === true || window.__failed === true', { timeout: 180000, polling: 250 });
console.log('ready after', ((Date.now() - tGo) / 1000).toFixed(1), 's');
if (args.click) { await page.waitForSelector('#' + args.click + ':not([disabled])', { timeout: 30000 }); await page.click('#' + args.click); }
const shots = [];
const t0 = Date.now();
for (let k = 0; (Date.now() - t0) / 1000 < secs; k++) {
  const wantAt = t0 + k * every * 1000;
  const waitMs = wantAt - Date.now();
  if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
  const st = await page.evaluate(() => {
    const A = window.__app, p = A.player.pos, c = A.loaded['props/crossing']?.state;
    return { x: +p.x.toFixed(1), z: +p.z.toFixed(1), y: +p.y.toFixed(2), auto: A.autowalk.active, surf: A.player.surface, scale: +(A.ars?.scale ?? 1).toFixed(2), cw: A.renderer.domElement.width,
      warn: !!c?.warning, arm: +(c?.arm ?? 0).toFixed(2), fps: window.__info?.fps };
  });
  const file = `${out}_${String(k).padStart(2, '0')}.jpg`;
  if (!noshots) await page.screenshot({ path: file, type: 'jpeg', quality: 85 });
  const tt = ((Date.now() - t0) / 1000).toFixed(0);
  console.log(`t+${tt}s`, JSON.stringify(st));
  shots.push({ file, label: `t+${tt}s  (${st.x}, ${st.z}) ${st.surf}${st.warn ? ' · 警報' : ''}${st.auto ? '' : ' · auto off'}` });
}
const ft = await page.evaluate(() => {
  const d = [...__ft.d].sort((a, b) => a - b), q = (f) => +d[Math.min(d.length - 1, Math.floor(d.length * f))].toFixed(1);
  return { frames: d.length, median: q(0.5), p90: q(0.9), p99: q(0.99), max: q(1), canvas: [__app.renderer.domElement.width, __app.renderer.domElement.height], long: __ft.long.slice(0, 30) };
});
console.log('frame ms', JSON.stringify({ ...ft, long: undefined }), '\nlong frames [t, ms, x, z]:', JSON.stringify(ft.long));
if (noshots) { await browser.close(); if (errs.length) console.log([...new Set(errs)].slice(0, 10).join('\n')); process.exit(0); }
const cells = shots.map((s) => `<figure><img src="file://${s.file}"><figcaption>${s.label}</figcaption></figure>`).join('');
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#111;color:#eee;font:600 15px sans-serif}
main{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:6px}figure{margin:0;position:relative}img{width:100%;display:block}
figcaption{position:absolute;left:6px;bottom:5px;background:rgba(0,0,0,.65);padding:2px 7px;border-radius:5px}</style><main>${cells}</main>`;
const tmp = join(dirname(out), '_walk.html'); writeFileSync(tmp, html);
const sheet = await browser.newPage(); await sheet.setViewport({ width: 1800, height: 900 });
await sheet.goto('file://' + tmp, { waitUntil: 'load' });
await sheet.screenshot({ path: `${out}_sheet.jpg`, type: 'jpeg', quality: 82, fullPage: true });
await browser.close();
if (errs.length) console.log([...new Set(errs)].slice(0, 10).join('\n'));
console.log('sheet →', `${out}_sheet.jpg`);
