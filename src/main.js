// ─────────────────────────────────────────────────────────────────────────────
//  鎌倉高校前1号踏切 — golden hour, first-person body-cam walk.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import * as cfg from './config.js';
import * as geom from './util/geom.js';
import { createMaterialLibrary } from './materials.js';
import { createSky } from './core/sky.js';
import { createWater } from './core/water.js';
import { createPost, QUALITY } from './core/post.js';
import { createPlayer } from './core/player.js';
import { placeholderGround } from './core/placeholder.js';
import { createAudio } from './core/audio.js';
import { createAutoWalk } from './core/autowalk.js';

// Static import map of world modules (dynamic paths would defeat bundling).
const MODULES = {
  'world/north':      () => import('./world/north.js'),
  'world/track':      () => import('./world/track.js'),
  'world/south':      () => import('./world/south.js'),
  'world/distant':    () => import('./world/distant.js'),
  'props/crossing':   () => import('./props/crossing.js'),
  'props/overhead':   () => import('./props/overhead.js'),
  'props/roadside':   () => import('./props/roadside.js'),
  'props/markings':   () => import('./props/markings.js'),
  'vehicles/enoden':  () => import('./vehicles/enoden.js'),
  'vehicles/traffic': () => import('./vehicles/traffic.js')
};

const P = new URLSearchParams(location.search);
const SHOT = P.get('shot') === '1';
window.__info = {};

export async function start(ui = { progress() {}, ready() {}, error() {}, setHud() {} }) {
  const savedQ = (() => { try { return localStorage.getItem('kk-quality'); } catch (e) { return null; } })();
  let qName = P.get('q') || (SHOT ? 'high' : (savedQ || 'high'));

  // ── renderer ───────────────────────────────────────────────────────────
  // ?gl=1 forces the WebGL2 backend (the automatic fallback when WebGPU is missing; also a way out of a buggy WebGPU driver)
  const renderer = new THREE.WebGPURenderer({ antialias: false, powerPreference: 'high-performance', forceWebGL: P.get('gl') === '1' });
  const basePR = Math.min(window.devicePixelRatio || 1, SHOT ? 1 : 1.25);
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.getElementById('stage').appendChild(renderer.domElement);
  await renderer.init();
  const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  // On the WebGL2 fallback start light (no SSGI / god rays, lower resolution) unless a quality was chosen.
  const glAuto = backend === 'WebGL2' && !SHOT && !P.get('q') && !savedQ;
  if (glAuto) qName = 'low';
  const Q = QUALITY[qName] || QUALITY.high;
  renderer.setPixelRatio(basePR * Q.pixelRatio);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.12, 30000);
  scene.add(camera);
  // Lens: 66° vertical on 16:9 (≈98° horizontal, a body-cam wide angle). Narrower or portrait windows
  // keep that horizontal coverage ("Hor+") up to an 84° vertical limit, so a tall pane isn't zoomed in.
  const LENS_V = 66, LENS_REF = 16 / 9;
  const lensH = Math.atan(Math.tan(THREE.MathUtils.degToRad(LENS_V / 2)) * LENS_REF);
  function fitLens() {
    const a = innerWidth / Math.max(1, innerHeight);
    camera.fov = a >= LENS_REF ? LENS_V : Math.min(84, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(lensH) / a)));
    camera.aspect = a; camera.updateProjectionMatrix();
  }
  fitLens();

  // ── sky / sun / IBL ────────────────────────────────────────────────────
  ui.progress('空と太陽', 0.04);
  const sky = createSky({ renderer, scene, camera });
  const skyEnvTex = sky.buildSkyEnvironment();
  const openSkyTex = sky.buildOpenSkyEnvironment();     // sea reflections + aerial-perspective colour

  // ── world modules ──────────────────────────────────────────────────────
  const mat = createMaterialLibrary(renderer);
  const player = createPlayer({ camera, dom: renderer.domElement, views: cfg.VIEWS });
  const ctx = {
    THREE, TSL, renderer, scene, camera, cfg, geom, mat, sunDir: sky.sunDir, params: P,
    addCollider: (c) => player.colliders.add(c),
    addWalkable: (m) => player.ground.addMesh(m),
    loadTexture: (url, { srgb = true, repeat = null } = {}) => {
      const t = new THREE.TextureLoader().load(url);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      if (repeat) t.repeat.set(repeat[0], repeat[1]);
      return t;
    }
  };
  window.__ctx = ctx;
  const skip = new Set((P.get('skip') || '').split(',').filter(Boolean));
  const loaded = {}, updaters = [];
  const names = Object.keys(MODULES).filter((n) => !skip.has(n));
  let i = 0;
  for (const name of names) {
    ui.progress(name, 0.08 + 0.72 * (i++ / names.length));
    try {
      const mod = await MODULES[name]();
      const res = await mod.build(ctx);
      if (res?.root) scene.add(res.root);
      if (res?.update) updaters.push(res.update);
      loaded[name] = res || {};
    } catch (e) {
      console.warn(`[main] module ${name} unavailable:`, e?.message);
    }
  }
  const ph = placeholderGround(ctx, { north: !loaded['world/north'], track: !loaded['world/track'], south: !loaded['world/south'], sea: false });
  scene.add(ph);
  ph.traverse((o) => { if (o.isMesh) player.ground.addMesh(o); });

  // ── sea ────────────────────────────────────────────────────────────────
  // wait for the material library's textures (bounded) so the env capture and first frames are textured
  ui.progress('テクスチャ', 0.82);
  try { await Promise.race([mat.ready?.(), new Promise((r) => setTimeout(r, 20000))]); } catch (e) { console.warn('[main] textures', e?.message); }

  ui.progress('相模湾', 0.84);
  const water = createWater({ scene, sun: sky.sun, sunDir: sky.sunDir, envTexture: openSkyTex });

  // look-dev debug switches
  const DBG = P.get('dbg') || '';
  if (DBG.includes('sea')) { water.material.emissiveNode = TSL.vec3(3, 0, 0); water.material.needsUpdate = true; }
  if (DBG.includes('noph')) ph.visible = false;

  // ── local IBL: capture the real surroundings once everything exists ─────
  ui.progress('環境光キャプチャ', 0.88);
  const trainRoot = loaded['vehicles/enoden']?.root, trafficRoot = loaded['vehicles/traffic']?.root;
  sky.updateShadowFrustum();
  try { sky.captureSceneEnvironment(new THREE.Vector3(0, 4.0, -6), [trainRoot, trafficRoot].filter(Boolean)); }
  catch (e) { console.warn('[main] env capture failed', e?.message); }

  if (!DBG.includes('nopost')) water.setGIMask(true);

  // ── post ───────────────────────────────────────────────────────────────
  ui.progress('ポストプロセス', 0.92);
  const post = createPost({ renderer, scene, camera, sky, skyEnvTexture: openSkyTex, quality: qName });

  // ── audio ──────────────────────────────────────────────────────────────
  const audio = createAudio();
  player.onStep((e) => audio.footstep(e));

  // ── orchestration ─────────────────────────────────────────────────────
  const crossing = loaded['props/crossing'];
  const train = loaded['vehicles/enoden'];
  let view = cfg.VIEWS[P.get('view')] || cfg.VIEWS.slope;
  if (P.has('pos')) {           // look-dev overrides: ?pos=x,z&yaw=deg&pitch=deg
    const [x, z] = P.get('pos').split(',').map(Number);
    view = { pos: [x, null, z], yaw: Number(P.get('yaw') ?? view.yaw), pitch: Number(P.get('pitch') ?? view.pitch) };
  } else if (P.has('yaw') || P.has('pitch')) view = { ...view, yaw: Number(P.get('yaw') ?? view.yaw), pitch: Number(P.get('pitch') ?? view.pitch) };
  player.teleport(view);
  // keep the walker's place when a new version of the published page reloads it
  const hot = window.claude?.hot, back = window.__hotData;
  if (!SHOT && !P.has('view') && !P.has('pos') && Array.isArray(back?.pos)) {
    player.pos.set(back.pos[0], back.pos[1], back.pos[2]);
    player.look.yaw = player.look.tyaw = back.yaw ?? player.look.yaw;
    player.look.pitch = player.look.tpitch = back.pitch ?? player.look.pitch;
  }
  hot?.snapshot?.(() => ({ pos: [player.pos.x, player.pos.y, player.pos.z], yaw: player.look.yaw, pitch: player.look.pitch }));
  if (P.has('sunel') || P.has('sunaz')) sky.setSun(Number(P.get('sunaz') ?? sky.state.azimuth), Number(P.get('sunel') ?? sky.state.elevation));

  let simT = Number(P.get('t') || 0);
  if (simT > 0) {               // fast-forward animations (screenshots)
    for (let tt = 0; tt < simT; tt += 1 / 30) {
      if (train && crossing?.setWarning) { const d = train.crossingDemand(); crossing.setWarning(d.warn, d.dir); }
      for (const u of updaters) u(1 / 30, tt);
    }
  }

  addEventListener('resize', () => {
    fitLens();
    renderer.setSize(innerWidth, innerHeight);
  });

  // auto-walk: slope top → crossing → Route 134 → sea-side sidewalk (P, the card button, or ?auto=1)
  const autowalk = createAutoWalk({ player, cfg, crossing, train, traffic: loaded['vehicles/traffic'], toast: (m) => ui.toast?.(m) });

  // keys: viewpoints, HUD, quality toggles
  const viewKeys = Object.keys(cfg.VIEWS);
  addEventListener('keydown', (e) => {
    const n = Number(e.key);
    if (n >= 1 && n <= viewKeys.length) player.teleport(cfg.VIEWS[viewKeys[n - 1]]);
    if (e.code === 'KeyH') ui.toggleHud?.();
    if (e.code === 'KeyM') audio.toggleMute();
    if (e.code === 'KeyP' && player.state.enabled) autowalk.toggle();
    if (e.code === 'KeyG' && post.giPass) { post.u.giIntensity.value = post.u.giIntensity.value > 0 ? 0 : 1; ui.toast?.(post.u.giIntensity.value ? 'GI on' : 'GI off'); }
    if (e.code === 'BracketLeft') { sky.setSun(sky.state.azimuth, Math.max(0.5, sky.state.elevation - 0.5)); }
    if (e.code === 'BracketRight') { sky.setSun(sky.state.azimuth, Math.min(25, sky.state.elevation + 0.5)); }
  });

  // Adaptive render scale: when frames get slow, lower the internal resolution (TRAA hides most of
  // it) instead of dropping effects; creep back up when there is headroom. Throttled/background
  // frames (> 0.25 s) are ignored, and a scale that proved too slow is not retried for a while.
  const fullPR = basePR * Q.pixelRatio;
  const ars = { scale: 1, min: 0.6, acc: 0, n: 0, cool: 0, upBlock: 0, on: !SHOT && P.get('ars') !== '0' };
  function adaptScale(raw) {
    if (!ars.on || document.hidden || !(raw > 0) || raw > 0.25) return;
    ars.acc += raw; ars.n++;
    if (ars.acc < 2) return;
    const avg = ars.acc / ars.n; ars.acc = 0; ars.n = 0;
    if (ars.cool > 0) { ars.cool--; return; }
    if (ars.upBlock > 0) ars.upBlock--;
    let s = ars.scale;
    if (avg > 1 / 36) { s = Math.max(ars.min, s * (avg > 1 / 24 ? 0.8 : 0.9)); ars.upBlock = 12; }
    else if (avg < 1 / 54 && s < 1 && ars.upBlock === 0) s = Math.min(1, s * 1.08);
    if (Math.abs(s - ars.scale) > 0.005) {
      ars.scale = s; renderer.setPixelRatio(fullPR * s); renderer.setSize(innerWidth, innerHeight); ars.cool = 1;
    }
  }

  const clock = new THREE.Timer();
  let frames = 0, fpsAcc = 0, fpsN = 0, fps = 0;
  const wantFrames = Number(P.get('frames') || 60);
  if (SHOT) { post.AE.compensation = Number(P.get('ev') || 1); }

  function frame(ts) {
    clock.update(ts);
    const rawDt = clock.getDelta();
    const dt = Math.min(0.05, Math.max(0, rawDt));
    adaptScale(rawDt);
    simT += dt;
    if (train && crossing?.setWarning) { const d = train.crossingDemand(); crossing.setWarning(d.warn, d.dir); }
    for (const u of updaters) u(dt, simT);
    autowalk.update(dt, simT);
    player.update(dt, simT);
    sky.update();
    water.update();
    audio.update(dt, { camera, crossing, train, traffic: loaded['vehicles/traffic'], simT });
    if (DBG.includes('nopost')) renderer.render(scene, camera);
    else post.render(SHOT && frames < wantFrames * 0.6 ? Math.max(dt, 0.25) : dt, sky.sun);
    frames++;
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; ui.setHud?.({ fps, backend, quality: qName, pos: player.pos, surface: player.surface, scale: ars.scale }); }
    if (frames === wantFrames) {
      const inf = renderer.info;
      window.__info = { backend, quality: qName, drawCalls: inf.render.drawCalls, triangles: inf.render.triangles, exposure: +post.AE.value.toFixed(3),
        modules: Object.keys(loaded), fps: +fps.toFixed(1) };
      window.__ready = true;
    }
  }
  // ── shader warm-up ── draw everything once through the real pipeline (scene pass with its MRT,
  // shadow map) so no material has to compile mid-walk the first time it turns into view: on Metal
  // each first draw can stall a frame for 0.1–0.3 s. Culling is switched off for this one frame and
  // the train/traffic (hidden while off-section) are shown, then everything is restored.
  ui.progress('シェーダー準備', 0.96);
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));   // let the label paint (WebGL2 compiles block)
  try {
    const culled = [], shown = [];
    scene.traverse((o) => { if ((o.isMesh || o.isLine || o.isPoints) && o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
    for (const r of [trainRoot, trafficRoot]) r?.traverse((o) => { if (!o.visible && !o.isLight) { o.visible = true; shown.push(o); } });
    const t0 = performance.now();
    player.update(0, simT);
    post.render(1 / 60, sky.sun);
    await renderer.backend.device?.queue?.onSubmittedWorkDone?.();
    for (const o of culled) o.frustumCulled = true;
    for (const o of shown) o.visible = false;
    console.log(`[main] shader warm-up ${(performance.now() - t0).toFixed(0)} ms`);
  } catch (e) { console.warn('[main] warm-up', e?.message); }

  renderer.setAnimationLoop(frame);

  ui.ready({
    quality: qName,
    begin({ lock = true, auto = false } = {}) {
      player.state.enabled = true; if (lock) player.lock(); audio.start();
      if (auto) { if (!autowalk.active) autowalk.start(); } else if (autowalk.active) autowalk.stop();
    },
    pause() { player.state.enabled = false; },
    setQuality(q) { try { localStorage.setItem('kk-quality', q); } catch (e) {} location.search = '?q=' + q; }
  });
  if (SHOT) player.state.enabled = true;
  if (glAuto) ui.toast?.('WebGPU が使えないため、WebGL2・軽量画質で表示しています');
  if (P.get('auto') === '1') autowalk.start();
  window.__app = { renderer, scene, camera, sky, post, player, water, loaded, audio, cfg, autowalk, ars };
}
