// Contact sheet: node tools/contact.mjs out.jpg "label|/abs/img.jpg" ...
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const [out, ...items] = process.argv.slice(2);
const cells = items.map((s) => { const [label, src] = s.split('|'); return `<figure><img src="file://${src}"><figcaption>${label}</figcaption></figure>`; }).join('');
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#111;color:#eee;font:600 22px "Hiragino Sans",sans-serif}
main{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:10px}figure{margin:0;position:relative}img{width:100%;display:block}
figcaption{position:absolute;left:10px;bottom:8px;background:rgba(0,0,0,.6);padding:4px 10px;border-radius:6px}</style><main>${cells}</main>`;
const tmp = join(dirname(out), '_contact.html'); writeFileSync(tmp, html);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--allow-file-access-from-files'], defaultViewport: { width: 1600, height: 900 } });
const p = await b.newPage(); await p.goto('file://' + tmp, { waitUntil: 'load' });
await p.screenshot({ path: out, type: 'jpeg', quality: 86, fullPage: true }); await b.close(); console.log('ok', out);
