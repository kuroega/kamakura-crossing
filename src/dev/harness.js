// ─────────────────────────────────────────────────────────────────────────────
// Module preview harness.  http://localhost:8123/dev.html?m=props/crossing,world/near&cam=8,3,-10&look=0,1,0
//   m        comma list of module paths under src/ (each exports `async build(ctx)`)
//   cam      camera position x,y,z            look   target x,y,z
//   fov      vertical fov (deg, default 60)    exp    tone-mapping exposure (default 1)
//   t        simulate module updates up to t seconds, then freeze (deterministic shots)
//   frames   frames to render before window.__ready (default 12)
//   gallery  1 → material gallery instead of modules
//   sunaz / sunel  override sun azimuth / elevation (deg)
//   noground 1 → no placeholder ground even if world/near is not loaded
//   Any other param is available to modules as ctx.params.get('name').
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as cfg from '../config.js';
import * as geom from '../util/geom.js';
import { createMaterialLibrary } from '../materials.js';

const P = new URLSearchParams(location.search);
const num = (k, d) => (P.has(k) ? Number(P.get(k)) : d);
const vec = (k, d) => (P.has(k) ? P.get(k).split(',').map(Number) : d);
const hud = document.getElementById('hud');
const log = (...a) => console.log('[dev]', ...a);
window.__info = {};

async function main() {
  const renderer = new THREE.WebGPURenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = num('exp', 1.0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.appendChild(renderer.domElement);
  await renderer.init();
  const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  log('backend', backend);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(num('fov', 60), innerWidth / innerHeight, 0.2, 30000);
  camera.position.fromArray(vec('cam', [0, 7, -48]));
  const look = new THREE.Vector3().fromArray(vec('look', [0, 0, 20]));
  camera.lookAt(look);

  // ── sky + sun ────────────────────────────────────────────────────────────
  const sunDir = new THREE.Vector3();
  cfg.sunDirection(sunDir, num('sunaz', cfg.SUN.azimuthFromPlusZ), num('sunel', cfg.SUN.elevation));
  const sky = new SkyMesh();
  sky.scale.setScalar(25000);
  sky.turbidity.value = 4.5; sky.rayleigh.value = 1.6;
  sky.mieCoefficient.value = 0.006; sky.mieDirectionalG.value = 0.82;
  sky.cloudCoverage.value = 0.28; sky.cloudDensity.value = 0.35; sky.cloudElevation.value = 0.6;
  sky.sunPosition.value.copy(sunDir);
  scene.add(sky);

  // environment (sky without sun disc)
  const envScene = new THREE.Scene();
  const envSky = new SkyMesh();
  envSky.scale.setScalar(1000);
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG', 'cloudCoverage', 'cloudDensity', 'cloudElevation']) envSky[k].value = sky[k].value;
  envSky.sunPosition.value.copy(sunDir);
  envSky.showSunDisc.value = 0;
  envScene.add(envSky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene).texture;
  scene.environmentIntensity = 1.0;

  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.78, 0.55), num('sunint', 6.0));
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 600;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const placeSun = () => {
    const c = new THREE.Vector3().copy(look).lerp(camera.position, 0.5);
    sun.target.position.copy(c);
    sun.position.copy(c).addScaledVector(sunDir, 300);
  };
  placeSun();

  // ── context for modules ────────────────────────────────────────────────
  const mat = createMaterialLibrary(renderer);
  const colliders = [], walkables = [];
  const ctx = {
    THREE, TSL, renderer, scene, camera, cfg, geom, mat, sunDir, params: P,
    addCollider: (c) => colliders.push(c),
    addWalkable: (m) => walkables.push(m),
    loadTexture: (url, { srgb = true, repeat = null } = {}) => {
      const t = new THREE.TextureLoader().load(url);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      if (repeat) t.repeat.set(repeat[0], repeat[1]);
      return t;
    }
  };
  window.__ctx = ctx;

  const modules = (P.get('m') || '').split(',').map((s) => s.trim()).filter(Boolean);
  const updaters = [], results = [];
  const t0 = performance.now();
  if (P.get('gallery') === '1') {
    scene.add(buildGallery(ctx));
  } else {
    if (P.get('noground') !== '1') scene.add(placeholderGround(ctx, {
      north: !modules.includes('world/north'), track: !modules.includes('world/track'),
      south: !modules.includes('world/south'), sea: P.get('nosea') !== '1' }));
    for (const path of modules) {
      try {
        const mod = await import(`../${path}.js?v=${Date.now()}`);
        const res = await mod.build(ctx);
        if (res?.root) scene.add(res.root);
        if (res?.update) updaters.push(res.update);
        results.push(res || {});
        log('built', path);
      } catch (e) {
        console.error(`[dev] module ${path} failed:`, e?.message, e?.stack);
      }
    }
    // wire train → crossing if both are loaded
    const train = results.find((r) => typeof r.crossingDemand === 'function');
    const crossing = results.find((r) => typeof r.setWarning === 'function');
    if (train && crossing) updaters.unshift(() => { const d = train.crossingDemand(); crossing.setWarning(d.warn, d.dir); });
  }
  const buildMs = Math.round(performance.now() - t0);

  // simulate to t
  let simT = 0;
  const tTarget = num('t', 0);
  const freeze = P.has('t') || P.get('freeze') === '1';
  while (simT < tTarget) { const dt = Math.min(1 / 30, tTarget - simT); simT += dt; for (const u of updaters) u(dt, simT); }

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(look); controls.update();

  let frame = 0, last = performance.now();
  const want = num('frames', 12);
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  renderer.setAnimationLoop(() => {
    const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!freeze) { simT += dt; for (const u of updaters) u(dt, simT); }
    controls.update();
    placeSun();
    renderer.render(scene, camera);
    frame++;
    if (frame === want) {
      const i = renderer.info;
      window.__info = { backend, buildMs, modules, drawCalls: i.render.drawCalls, triangles: i.render.triangles,
        geometries: i.memory.geometries, textures: i.memory.textures, colliders: colliders.length, walkables: walkables.length };
      hud.textContent = JSON.stringify(window.__info, null, 1);
      window.__ready = true;
    }
  });
}

// Simple stand-in for the near world so props can be previewed in context.
function placeholderGround({ cfg, mat }, parts) {
  const g = new THREE.Group();
  const b = new geom.Batcher();
  if (parts.north) {
  // slope road + sidewalks as a strip following slopeY
  const seg = 120, x0 = -4.9, x1 = 4.9;
  const pos = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const z = cfg.SLOPE.zStart + (cfg.SLOPE.zEnd - cfg.SLOPE.zStart) * (i / seg);
    const y = cfg.slopeY(z);
    pos.push(x0, y + 0.15, z, -3, y + 0.15, z, -3, y, z, 3, y, z, 3, y + 0.15, z, x1, y + 0.15, z);
    if (i < seg) for (let k = 0; k < 5; k++) { const a = i * 6 + k, c = a + 6; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  }
  const road = new THREE.BufferGeometry();
  road.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); road.setIndex(idx); road.computeVertexNormals();
  b.add(road, mat('asphalt-old'));
  // flanking ground (private plots)
  for (const side of [-1, 1]) {
    const gg = new THREE.PlaneGeometry(60, 240, 1, 60); gg.rotateX(-Math.PI / 2);
    const p = gg.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i) - 120 - 2.15; p.setZ(i, z); p.setY(i, cfg.slopeY(z) + 0.6); p.setX(i, p.getX(i) + side * 34.9); }
    gg.computeVertexNormals(); b.add(gg, mat('grass'));
  }
  }
  if (parts.track) {
  // crossing deck & track
  b.add(geom.boxGeometryMeters(10.4, 0.3, 4.3), mat('asphalt'), { position: [0, -0.15, 0] });
  b.add(geom.boxGeometryMeters(cfg.TRACK.xMax - cfg.TRACK.xMin, 0.3, 2.7), mat('ballast'), { position: [0, -0.3, 0] });
  for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(cfg.TRACK.xMax - cfg.TRACK.xMin, 0.14, 0.065), mat('rail-head'), { position: [0, -0.07, s * (cfg.TRACK.gauge / 2 + 0.0325)] });
  }
  const L = 1200;
  if (parts.south) {
  // Route 134 + sidewalks + parapet
  b.add(geom.boxGeometryMeters(L, 0.4, 8.6), mat('asphalt'), { position: [0, cfg.R134.y - 0.2, 7.7] });
  b.add(geom.boxGeometryMeters(L, 0.55, 2.6), mat('sidewalk'), { position: [0, cfg.R134.y - 0.125, 13.3] });
  b.add(geom.boxGeometryMeters(L, 0.55, 1.25), mat('sidewalk'), { position: [0, cfg.R134.y - 0.125, 2.78] });
  b.add(geom.boxGeometryMeters(L, 0.8, 0.3), mat('concrete'), { position: [0, cfg.R134.y + 0.15 + 0.4, 14.75] });
  // seawall + beach
  const sw = new THREE.PlaneGeometry(L, 1, 1, 1); sw.rotateX(-Math.PI / 2);
  const sp = sw.attributes.position;
  for (let i = 0; i < sp.count; i++) { const front = sp.getZ(i) > 0; sp.setZ(i, front ? cfg.SHORE.seawallFootZ : cfg.SHORE.seawallTopZ); sp.setY(i, front ? cfg.SHORE.beachTopY : cfg.R134.y + 0.15); }
  sw.computeVertexNormals(); b.add(sw, mat('concrete-weathered'));
  const beach = new THREE.PlaneGeometry(L, 300, 1, 80); beach.rotateX(-Math.PI / 2);
  const bp = beach.attributes.position;
  for (let i = 0; i < bp.count; i++) { const z = bp.getZ(i) + 150 + cfg.SHORE.seawallFootZ; bp.setZ(i, z); bp.setY(i, cfg.beachY(z)); }
  beach.computeVertexNormals(); b.add(beach, mat('sand'));
  }
  g.add(b.build('placeholder'));
  if (!parts.sea) return g;
  // sea
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshStandardNodeMaterial({ color: 0x0b2a33, roughness: 0.08, metalness: 0 }));
  sea.rotation.x = -Math.PI / 2; sea.position.set(0, cfg.SEA_LEVEL, 20000 - 30);
  g.add(sea);
  return g;
}

function buildGallery({ mat }) {
  const g = new THREE.Group();
  const names = mat.names;
  const cols = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), mat('concrete'));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; g.add(floor);
  names.forEach((n, i) => {
    const x = (i % cols) * 3 - (cols - 1) * 1.5, z = Math.floor(i / cols) * 3.2 - 6;
    const m = mat(n);
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.55, 48, 24), m); s.position.set(x - 0.45, 0.55, z); s.castShadow = s.receiveShadow = true;
    const c = new THREE.Mesh(geom.boxGeometryMeters(0.8, 1.2, 0.8), m); c.position.set(x + 0.65, 0.6, z); c.rotation.y = 0.5; c.castShadow = c.receiveShadow = true;
    const tile = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), m); tile.rotation.x = -Math.PI / 2; tile.position.set(x, 0.005, z + 1.1); tile.receiveShadow = true;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.3), new THREE.MeshBasicNodeMaterial({ map: geom.canvasTexture(512, 64, (c2, w, h) => { c2.fillStyle = '#111'; c2.fillRect(0, 0, w, h); c2.fillStyle = '#fff'; c2.font = '36px sans-serif'; c2.fillText(n, 10, 46); }) }));
    label.rotation.x = -Math.PI / 2; label.position.set(x, 0.01, z + 1.9);
    g.add(s, c, tile, label);
  });
  return g;
}

main().catch((e) => { console.error('[dev] fatal', e?.message, e?.stack); window.__failed = true; });
