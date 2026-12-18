// ─────────────────────────────────────────────────────────────────────────────
//  world/distant — everything beyond the playable strip:
//   • Enoshima (island terrain, Sea Candle, shrines, yacht harbour, two bridges)
//   • coast W to Koshigoe/Katase and E to Inamuragasaki (+ wooded hill backdrop)
//   • far geography: Shonan coast, Izu spine, Hakone, Ashigara–Tanzawa, Mt. Fuji,
//     Izu-Ōshima, Kamakura hills and the Miura ridge (compressed to ≤ 24 km)
//  URL params: dhaze=1 preview the post's aerial perspective in the dev harness,
//  dhazex=<k> scale the extra far haze, dhill=0 drop the hill backdrop (|x|<1100).
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { makeNoise } from './distant/noise.js';
import { createMats } from './distant/mats.js';
import { buildEnoshima } from './distant/enoshima.js';
import { buildCoast } from './distant/coast.js';
import { makeLand, buildRanges } from './distant/ranges.js';

const SKY_KEYS = ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG', 'cloudCoverage', 'cloudDensity', 'cloudElevation'];

/** private sky-only PMREM (the scene env gets replaced/disposed by the app's scene capture) */
function makeSkyEnv(ctx) {
  let src = null;
  ctx.scene.traverse((o) => { if (!src && o.isMesh && o.sunPosition && o.turbidity) src = o; });
  if (!src || !ctx.renderer) return null;
  const envScene = new THREE.Scene(), sky = new SkyMesh();
  sky.scale.setScalar(1000);
  envScene.add(sky);
  const pm = new THREE.PMREMGenerator(ctx.renderer);
  let rt = null, last = new THREE.Vector3(1e9, 0, 0), wait = 0;
  const regen = () => {
    for (const k of SKY_KEYS) if (src[k] && sky[k]) sky[k].value = src[k].value;
    sky.sunPosition.value.copy(src.sunPosition.value);
    if (sky.showSunDisc) sky.showSunDisc.value = 0;
    const old = rt;
    rt = pm.fromScene(envScene, 0.02);
    last.copy(src.sunPosition.value);
    if (old) setTimeout(() => old.dispose(), 500);
    return rt.texture;
  };
  const texture = regen();
  return {
    texture,
    update(dt, onTex) {            // follow runtime sun changes ([ / ] keys), throttled
      wait -= dt || 0;
      if (wait > 0 || last.distanceToSquared(src.sunPosition.value) < 1e-6) return;
      wait = 0.5; onTex(regen());
    }
  };
}

export async function build(ctx) {
  const t0 = performance.now();
  const root = new THREE.Group();
  root.name = 'distant';
  let env = null;
  try { env = makeSkyEnv(ctx); } catch (e) { console.warn('[distant] sky env failed, haze uses fallback colour', e?.message); }
  const mats = createMats(ctx, env?.texture ?? null);
  const M = {
    terrain: mats.terrain('distant-terrain'), far: mats.terrain('distant-far', { far: true }), building: mats.building('distant-built'),
    crowns: mats.crowns('distant-trees'), glass: mats.glass('distant-glass'), sea: mats.sea('distant-sea')
  };
  const N = makeNoise(20261216);
  const land = makeLand(N);
  const stats = {};
  const part = (name, fn) => {
    const t = performance.now();
    try { const r = fn(); stats[name] = { ms: Math.round(performance.now() - t), tris: r?.tris ?? 0 }; return r; }
    catch (e) { console.error(`[distant] ${name} failed:`, e?.message, e?.stack); return null; }
  };
  const eno = part('enoshima', () => buildEnoshima(ctx, M, N));
  if (eno) root.add(eno.group);
  const coast = part('coast', () => buildCoast(ctx, M, N, land));
  if (coast) for (const g of coast.groups) root.add(g);
  const far = part('ranges', () => buildRanges(ctx, M, N, land));
  if (far) root.add(far.group);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.matrixAutoUpdate = false; o.updateMatrix(); } });
  root.updateMatrixWorld(true);
  stats.totalMs = Math.round(performance.now() - t0);
  stats.tris = Object.values(stats).reduce((a, s) => a + (s?.tris || 0), 0);
  if (coast) Object.assign(stats, { buildings: coast.buildings, crowns: coast.crowns });
  if (typeof window !== 'undefined') window.__distant = stats;
  if (ctx.params?.get?.('dstats') === '1') console.warn('[distant] stats', JSON.stringify(stats));
  return {
    root,
    hillside: root.getObjectByName('distant:hill') || null,
    update(dt) { mats.update(); env?.update(dt, mats.setEnv); }
  };
}
