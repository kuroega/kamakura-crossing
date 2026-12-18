// Load the page normally, press Start, walk forward a bit, check errors + audio state.
import puppeteer from 'puppeteer-core';
const url = process.argv[2], out = process.argv[3];
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--enable-unsafe-webgpu', '--enable-features=WebGPU', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { const t = m.type(); if ((t === 'error' || t === 'warn' || t === 'warning') && !/404|missing texture|unavailable/.test(m.text())) logs.push(`[${t}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction('document.getElementById("go") && !document.getElementById("go").disabled', { timeout: 120000 });
await page.click('#go');
await new Promise((r) => setTimeout(r, 800));
await page.keyboard.down('KeyW');
await new Promise((r) => setTimeout(r, 3000));
await page.keyboard.up('KeyW');
await page.keyboard.press('Digit2');
await new Promise((r) => setTimeout(r, 1500));
const st = await page.evaluate(() => ({ audio: window.__app?.audio?.started, ctx: window.__app ? 1 : 0, pos: window.__app?.player?.pos?.toArray().map((v) => +v.toFixed(2)), surf: window.__app?.player?.surface, live: document.documentElement.className, hud: document.getElementById('geo').textContent }));
await page.screenshot({ path: out, type: 'jpeg', quality: 85 });
console.log(JSON.stringify(st)); console.log(logs.slice(0, 15).join('\n'));
await browser.close();
