// Sky dome, sun light (with camera-following shadow frustum) and image-based lighting.
import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { sunDirection, SUN } from '../config.js';

export const SKY_PARAMS = {
  // visible sky: compact golden aureole (tight Mie lobe g .965) instead of a wide milky halo
  turbidity: 4.4, rayleigh: 1.9, mieCoefficient: 0.0032, mieDirectionalG: 0.965,
  cloudCoverage: 0.34, cloudDensity: 0.42, cloudElevation: 0.72, cloudScale: 0.00017, cloudSpeed: 0.000012
};
// Lighting (IBL, environment capture, haze colour) uses the wider lobe: Preetham raises the Mie
// term to the power 1.5, so the tight lobe turns the aureole into a second, orange "sun" in the
// prefiltered environment and floods every surface with it.
const ENV_MIE_G = 0.9;

function applyParams(sky, p) {
  for (const k of Object.keys(p)) if (sky[k] && sky[k].value !== undefined) sky[k].value = p[k];
}

/** Approximate sun colour at low elevation (Rayleigh + Mie extinction through the air mass). Linear RGB. */
export function sunColorAt(elevationDeg, turbidity = SKY_PARAMS.turbidity) {
  const el = Math.max(0.5, elevationDeg) * Math.PI / 180;
  // Kasten–Young air mass
  const m = 1 / (Math.sin(el) + 0.50572 * Math.pow(elevationDeg + 6.07995, -1.6364));
  const tauR = [0.0090, 0.0170, 0.0420];            // Rayleigh optical depth R,G,B (≈ λ^-4)
  const tauA = 0.012 * turbidity;                    // aerosol (grey-ish, slight blue bias)
  const ta = [tauA * 0.85, tauA * 0.95, tauA * 1.08];
  return [0, 1, 2].map((i) => Math.exp(-m * (tauR[i] + ta[i])));
}

export function createSky({ renderer, scene, camera }) {
  const sunDir = new THREE.Vector3();
  sunDirection(sunDir);

  const sky = new SkyMesh();
  sky.scale.setScalar(400000);
  sky.frustumCulled = false;
  applyParams(sky, SKY_PARAMS);
  sky.sunPosition.value.copy(sunDir);
  sky.name = 'sky';
  scene.add(sky);

  // ── sun ──────────────────────────────────────────────────────────────────
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.name = 'sun';
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const half = 62;
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 900 });
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target);

  const state = { elevation: SUN.elevation, azimuth: SUN.azimuthFromPlusZ, intensity: 7.5 };

  function setSun(azDeg = state.azimuth, elDeg = state.elevation) {
    state.azimuth = azDeg; state.elevation = elDeg;
    sunDirection(sunDir, azDeg, elDeg);
    sky.sunPosition.value.copy(sunDir);
    const c = sunColorAt(elDeg);
    sun.color.setRGB(c[0], c[1], c[2]);
    // keep perceived brightness: normalise to the green channel then scale
    const g = Math.max(1e-3, c[1]);
    sun.color.multiplyScalar(1 / g);
    sun.intensity = state.intensity * Math.min(1, g * 1.6);
  }
  setSun();

  // Shadow frustum follows the camera (centred ahead of it), snapped to texels.
  const _c = new THREE.Vector3(), _f = new THREE.Vector3(), _lightSpace = new THREE.Matrix4(), _inv = new THREE.Matrix4();
  function updateShadowFrustum() {
    camera.getWorldDirection(_f);
    _f.y = 0; if (_f.lengthSq() < 1e-6) _f.set(0, 0, 1); _f.normalize();
    _c.copy(camera.position).addScaledVector(_f, half * 0.55);
    // snap centre to shadow texel grid in light space
    const texel = (2 * half) / sun.shadow.mapSize.x;
    _lightSpace.lookAt(new THREE.Vector3(0, 0, 0), sunDir.clone().negate(), new THREE.Vector3(0, 1, 0));
    _inv.copy(_lightSpace).invert();
    const p = _c.clone().applyMatrix4(_inv);
    p.x = Math.round(p.x / texel) * texel; p.y = Math.round(p.y / texel) * texel;
    p.applyMatrix4(_lightSpace);
    sun.target.position.copy(p);
    sun.position.copy(p).addScaledVector(sunDir, 450);
    sun.target.updateMatrixWorld();
  }

  // ── IBL: sky without the sun disc, optionally + a capture of the real scene ──
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null;
  function makeSkyPMREM(withGround) {
    const envScene = new THREE.Scene();
    const s2 = new SkyMesh();
    s2.scale.setScalar(1000);
    applyParams(s2, SKY_PARAMS);
    s2.mieDirectionalG.value = ENV_MIE_G;
    s2.sunPosition.value.copy(sunDir);
    s2.showSunDisc.value = 0;
    envScene.add(s2);
    if (withGround) {
      // dark ground hemisphere (asphalt / town / sea average) so undersides are not sky-lit
      const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 32), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(0.055, 0.05, 0.045) }));
      ground.rotation.x = -Math.PI / 2; ground.position.y = -3;
      envScene.add(ground);
    }
    return pmrem.fromScene(envScene, 0, 0.1, 2000);
  }
  function buildSkyEnvironment() {
    const rt = makeSkyPMREM(true);
    if (envRT) envRT.dispose();
    envRT = rt;
    scene.environment = rt.texture;
    return rt.texture;
  }
  /** Sky only, no ground: below the horizon the Preetham model holds the horizon colour — what a
   *  sea surface (and the haze in front of it) actually reflects / scatters. */
  function buildOpenSkyEnvironment() { return makeSkyPMREM(false).texture; }

  /** Capture the actual scene around `pos` into the environment (one-bounce local IBL). */
  function captureSceneEnvironment(pos, hide = []) {
    const cubeRT = new THREE.CubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true });
    const cubeCam = new THREE.CubeCamera(0.5, 25000, cubeRT);
    cubeCam.position.copy(pos);
    const vis = hide.map((o) => o.visible);
    hide.forEach((o) => { o.visible = false; });
    const prevDisc = sky.showSunDisc.value, prevG = sky.mieDirectionalG.value;
    sky.showSunDisc.value = 0; sky.mieDirectionalG.value = ENV_MIE_G;
    cubeCam.update(renderer, scene);
    sky.showSunDisc.value = prevDisc; sky.mieDirectionalG.value = prevG;
    hide.forEach((o, i) => { o.visible = vis[i]; });
    const rt = pmrem.fromCubemap(cubeRT.texture);
    if (envRT) envRT.dispose();
    envRT = rt;
    scene.environment = rt.texture;
    cubeRT.dispose();
    return rt.texture;
  }

  return { sky, sun, sunDir, state, setSun, updateShadowFrustum, buildSkyEnvironment, buildOpenSkyEnvironment, captureSceneEnvironment,
    update() { updateShadowFrustum(); } };
}
