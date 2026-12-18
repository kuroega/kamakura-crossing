// Release staging → dist/
//   · index.html with the dev import map pointed at the jsDelivr copy of the installed three.js
//   · the plain, unbundled ES modules under src/ (dev harness left out)
//   · the textures some module names
// Nothing is bundled or minified, so whoever edits the published page next reads the same
// files as in this folder.            node tools/build.mjs [--list]
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, copyFileSync, statSync } from 'node:fs';
import { join, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const version = JSON.parse(readFileSync(join(root, 'node_modules/three/package.json'), 'utf8')).version;
const CDN = `https://cdn.jsdelivr.net/npm/three@${version}/`;

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const files = [];
let bytes = 0;
const copy = (rel) => {
  const to = join(dist, rel);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(join(root, rel), to);
  files.push(rel); bytes += statSync(to).size;
};
const walk = (dir, fn) => {
  for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = join(dir, e.name);
    if (e.isDirectory()) walk(rel, fn); else fn(rel);
  }
};

// page: same document, import map → CDN. Only files the npm package really ships: three.webgpu.js
// imports './three.tsl.js' and './three.core.js', so 'three/tsl' must be that very URL (jsDelivr's
// on-the-fly *.min.js copies would load a second TSL instance and break every node material).
const importMap = {
  imports: {
    three: CDN + 'build/three.webgpu.js',
    'three/webgpu': CDN + 'build/three.webgpu.js',
    'three/tsl': CDN + 'build/three.tsl.js',
    'three/addons/': CDN + 'examples/jsm/'
  }
};
let html = readFileSync(join(root, 'index.html'), 'utf8');
if (!/<script type="importmap">[\s\S]*?<\/script>/.test(html)) throw new Error('index.html has no import map');
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, `<script type="importmap">\n${JSON.stringify(importMap, null, 2)}\n</script>`);
writeFileSync(join(dist, 'index.html'), html);
files.push('index.html'); bytes += Buffer.byteLength(html);

// modules
walk('src', (rel) => {
  if (rel.startsWith(join('src', 'dev') + sep)) return;
  if (rel.endsWith('.js')) copy(rel);
});

// textures named anywhere in the modules (by file name or by stem, e.g. `${name}_albedo.jpg`)
const code = files.filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(root, f), 'utf8')).join('\n');
let texCount = 0, texBytes = 0;
for (const f of readdirSync(join(root, 'textures'))) {
  if (!/\.(jpe?g|png|webp)$/i.test(f)) continue;
  const stem = f.replace(/_(albedo|normal|orm|mask|height|rough|ao)\.[a-z]+$/i, '');
  if (!code.includes(f) && !code.includes(`'${stem}'`) && !code.includes(`"${stem}"`) && !code.includes(stem + '_')) continue;
  const before = bytes; copy(join('textures', f)); texCount++; texBytes += bytes - before;
}

const js = files.filter((f) => f.endsWith('.js')).length;
console.log(`three@${version} from jsDelivr · ${js} modules · ${texCount} textures ${(texBytes / 1048576).toFixed(1)} MB · ${files.length} files ${(bytes / 1048576).toFixed(1)} MB`);
if (process.argv.includes('--list')) console.log(JSON.stringify(files));
