// ─────────────────────────────────────────────────────────────────────────────
//  Materials for distant geography.
//  • vertex colour rgba (a = roughness) + world-space detail noise
//  • baked sun visibility `sv` multiplies the received sun shadow (terrain /
//    building self-shadowing that no shadow map reaches)
//  • far ranges carry `tx` = optical depth the REAL distance adds on top of what
//    the post's aerial perspective applies at the compressed placed distance;
//    blended toward the same in-scatter colour the post uses (sky env + HG sun)
//  • ?dhaze=1 previews the post's aerial perspective in the dev harness
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, float, vec3, vec4, mix, exp, max, saturate, step, fract, floor, abs, dot, normalize, length,
  positionWorld, normalWorld, cameraPosition, uniform, mx_noise_float, fwidth, hash, pmremTexture, select, pow, output
} from 'three/tsl';
import { SEA } from './mesh.js';

export function createMats(ctx, envTex = null) {
  const { scene, params } = ctx;
  const preview = params?.get?.('dhaze') === '1';
  const uHazeX = uniform(params?.has?.('dhazex') ? Number(params.get('dhazex')) : 0.25);   // post haze does most of the work
  const uSunDir = uniform(new THREE.Vector3().copy(ctx.sunDir));
  const uSunCol = uniform(new THREE.Color(1.0, 0.72, 0.48));
  const uSunInt = uniform(7.0);
  let sunLight = null;
  scene.traverse((o) => { if (!sunLight && o.isDirectionalLight) sunLight = o; });

  // in-scatter colour, same construction as core/post.js
  const dirW = normalize(positionWorld.sub(cameraPosition));
  const hzDir = normalize(vec3(dirW.x, max(dirW.y, 0.035), dirW.z));
  const envNode = envTex ? pmremTexture(envTex, hzDir, float(0.25)) : null;   // sky-only env (own copy, see distant.js)
  const skyCol = envNode ? envNode.rgb : vec3(1.1, 0.85, 0.65);
  const cosT = dot(dirW, normalize(uSunDir));
  const G = 0.78;
  const hg = float((1 - G * G) / (4 * Math.PI)).div(pow(float(1 + G * G).sub(cosT.mul(2 * G)), 1.5));
  const inscatter = skyCol.mul(0.92).add(uSunCol.mul(uSunInt).mul(hg).mul(0.11));

  const layer = (H, sigma) => {
    const camY = cameraPosition.y, endY = positionWorld.y;
    const a = exp(camY.sub(SEA).div(-H)), b = exp(endY.sub(SEA).div(-H));
    const dy = endY.sub(camY);
    const avg = select(abs(dy).greaterThan(0.01), a.sub(b).mul(H).div(dy), a);
    return avg.mul(sigma).mul(length(positionWorld.sub(cameraPosition)));
  };
  const tauPreview = preview ? layer(380, 0.000085).add(layer(28, 0.00032)) : null;

  function haze(m, tauX) {
    let tau = tauX ? tauX.mul(uHazeX) : null;
    if (tauPreview) tau = tau ? tau.add(tauPreview) : tauPreview;
    if (tau) {
      const T = exp(tau.negate());
      m.outputNode = vec4(mix(inscatter, output.rgb, T), output.a);
    }
    return m;
  }
  const svHook = (name) => Fn(([s]) => s.mul(attribute(name, 'float')));
  const col = () => attribute('color', 'vec4');

  /** terrain: rgba vertex colour, detail noise; far = compressed far ranges (extra haze) */
  function terrain(name, { far = false } = {}) {
    const m = new THREE.MeshStandardNodeMaterial();
    m.name = name;
    const c = col(), p = positionWorld;
    const n1 = mx_noise_float(p.mul(far ? 0.0021 : 0.085));
    const n2 = mx_noise_float(p.mul(far ? 0.011 : 0.33));
    m.colorNode = c.rgb.mul(float(1).add(n1.mul(0.22)).add(n2.mul(0.13)));
    m.roughnessNode = c.a;
    m.metalness = 0;
    if (!far) m.receivedShadowNode = svHook('sv');
    return haze(m, far ? attribute('tx', 'float') : null);
  }

  /** buildings: walls get a distance-faded window/floor pattern (bm), a few lit windows */
  function building(name) {
    const m = new THREE.MeshStandardNodeMaterial();
    m.name = name;
    const c = col(), bm = attribute('bm', 'float'), wp = positionWorld, nW = normalWorld;
    const useX = step(abs(nW.x), abs(nW.z));
    const u = mix(wp.z, wp.x, useX);
    const fy = wp.y.div(3.05), fu = u.div(3.3);
    const cy = fract(fy), cu = fract(fu);
    const win = step(0.36, cy).mul(step(cy, 0.83)).mul(step(0.16, cu)).mul(step(cu, 0.84));
    const fw = max(fwidth(fy), fwidth(fu));
    const fade = saturate(float(1.5).sub(fw.mul(2.0)));
    const wm = win.mul(fade).mul(bm);
    m.colorNode = c.rgb.mul(float(1).sub(wm.mul(0.62)));
    m.roughnessNode = mix(c.a, float(0.18), wm);
    m.metalness = 0;
    const id = floor(fy).mul(57.0).add(floor(fu).mul(13.0)).add(floor(mix(wp.x, wp.z, useX).mul(0.07)).mul(101.0));
    const lit = step(0.955, hash(id));
    m.emissiveNode = vec3(1.0, 0.6, 0.3).mul(lit.mul(wm).mul(saturate(float(1.2).sub(fw.mul(1.6)))).mul(2.4));
    m.receivedShadowNode = svHook('sv');
    return haze(m, null);
  }

  /** instanced tree crowns (× instanceColor) */
  function crowns(name) {
    const m = new THREE.MeshStandardNodeMaterial();
    m.name = name;
    const n = mx_noise_float(positionWorld.mul(0.42));
    m.colorNode = vec3(float(1).add(n.mul(0.28)));
    m.roughness = 0.93; m.metalness = 0;
    m.receivedShadowNode = svHook('isv');
    return haze(m, null);
  }

  function glass(name) {
    const m = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(0.025, 0.033, 0.04), roughness: 0.08, metalness: 0.1 });
    m.name = name;
    m.receivedShadowNode = svHook('sv');
    return haze(m, null);
  }

  /** calm far water where the sea surface module does not reach (z < 26 bays, river) */
  function sea(name) {
    const m = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(0.007, 0.022, 0.03), roughness: 0.12, metalness: 0 });
    m.name = name;
    return haze(m, null);
  }

  function update() {
    uSunDir.value.copy(ctx.sunDir);
    if (sunLight) { uSunCol.value.copy(sunLight.color); uSunInt.value = sunLight.intensity; }
  }
  const setEnv = (tex) => { if (envNode && tex && envNode.value !== tex) envNode.value = tex; };
  return { terrain, building, crowns, glass, sea, update, setEnv, uHazeX };
}
