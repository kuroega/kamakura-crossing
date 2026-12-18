// ─────────────────────────────────────────────────────────────────────────────
// Sagami Bay: wave-displaced sea surface with shoaling surf, foam, sub-surface
// glow on back-lit crests and a broad sun-glitter path (analytic wave normals,
// footprint-filtered so the far field does not alias; filtered slope variance is
// folded into roughness – LEAN style – so the glitter widens with distance).
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec2, vec3, vec4, uniform, time, positionGeometry, varying, sin, cos, sqrt, exp, pow, max, min, clamp,
  smoothstep, mix, dot, normalize, length, abs, fract, floor, cameraPosition, cameraViewMatrix, reflect, hash,
  mx_noise_float, mx_fractal_noise_float, dFdx, dFdy, saturate, positionWorld, mx_cell_noise_float, mrt, diffuseColor, texture } from 'three/tsl';
import { SEA_LEVEL, SHORE } from '../config.js';

const G = 9.81;

// ── wave sets ──────────────────────────────────────────────────────────────
// Swell (geometry + normals): travelling onshore (−Z) with some spread.
const SWELL = [
  { L: 52, A: 0.30, dir: [0.12, -1], Q: 0.55, ph: 0.0 },
  { L: 33, A: 0.17, dir: [-0.28, -1], Q: 0.5, ph: 1.7 },
  { L: 19, A: 0.085, dir: [0.42, -0.9], Q: 0.45, ph: 4.1 },
  { L: 11, A: 0.042, dir: [-0.55, -0.83], Q: 0.4, ph: 2.6 }
];
// Wind ripples (normals only): a tileable slope field baked into a mip-mapped normal map. ~90 wave
// trains with integer wave numbers (so it tiles), mostly running offshore with the NW wind plus some
// cross sea. Mip-averaged normals get shorter → Toksvig variance → the glitter widens with distance.
function makeRippleTexture(size = 256) {
  let s = 987654321;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const base = Math.atan2(0.64, 0.77);
  const waves = [];
  for (let i = 0; i < 90; i++) {
    const km = 2 + Math.pow(r(), 1.5) * 44;                       // cycles per tile
    const a = base + (r() - 0.5) * 2.2 + (r() < 0.2 ? Math.PI * 0.8 : 0);
    const kx = Math.round(Math.cos(a) * km), ky = Math.round(Math.sin(a) * km);
    if (kx === 0 && ky === 0) continue;
    waves.push([kx, ky, Math.pow(Math.hypot(kx, ky), -0.55) * (0.5 + r()), r() * Math.PI * 2]);
  }
  const n = size * size, gxA = new Float32Array(n), gyA = new Float32Array(n);
  let ss = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let gx = 0, gy = 0;
    for (const [kx, ky, a, ph] of waves) {
      const c = Math.cos(2 * Math.PI * (kx * x + ky * y) / size + ph) * a;
      gx += kx * c; gy += ky * c;
    }
    const i = y * size + x; gxA[i] = gx; gyA[i] = gy; ss += gx * gx + gy * gy;
  }
  const norm = 0.16 / Math.sqrt(ss / n);                           // RMS slope ≈ 0.16
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const gx = gxA[i] * norm, gy = gyA[i] * norm, l = Math.hypot(gx, gy, 1);
    data[i * 4] = Math.round((-gx / l * 0.5 + 0.5) * 255);
    data[i * 4 + 1] = Math.round((-gy / l * 0.5 + 0.5) * 255);
    data[i * 4 + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 16; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}

export function createWater({ scene, sun, sunDir, envTexture = null }) {
  const uSunDir = uniform(new THREE.Vector3().copy(sunDir));
  const uSunCol = uniform(new THREE.Color(1, 0.7, 0.45));
  const uSunInt = uniform(6.0);
  const uTime = time;

  const WL = SHORE.waterlineZ;

  // sea-bed depth below mean sea level for z (analytic copy of cfg.beachY under water)
  const depthAt = (z) => {
    const d = max(z.sub(WL), 0.0);
    return d.mul(0.08).add(float(6).mul(float(1).sub(exp(d.div(-180)))));
  };

  // Surf: shoaling breakers parallel to the shore. Returns height (m).
  const omega = 2 * Math.PI / 9.5;
  const surfPhase = (x, z) => {
    const d = max(z.sub(WL).add(2.0), 0.0);
    const kappa = sqrt(d).mul(1.32);
    const lateral = sin(x.mul(1 / 41).add(1.3)).mul(0.65).add(sin(x.mul(1 / 17.3).sub(0.7)).mul(0.35)).add(sin(x.mul(1 / 97).add(uTime.mul(0.05))).mul(0.8));
    return uTime.mul(omega).add(kappa).add(lateral);
  };
  const surfHeightAmp = (z) => {
    const d = z.sub(WL);
    return float(0.16).add(smoothstep(1.0, 9.0, d).mul(0.55)).mul(float(1).sub(smoothstep(28.0, 95.0, d)));
  };
  const surfShape = (phi) => pow(sin(phi).mul(0.5).add(0.5), 2.6);
  const surfEta = (x, z) => surfHeightAmp(z).mul(surfShape(surfPhase(x, z)).sub(0.28));

  // ── geometry: polar grid around the origin covering the southern half-plane ──
  const geo = (() => {
    const N = 250, M = 380, r0 = 12, r1 = 24000;
    const pos = new Float32Array((N + 1) * (M + 1) * 3);
    let o = 0;
    for (let i = 0; i <= N; i++) {
      const r = r0 * Math.pow(r1 / r0, i / N);
      for (let j = 0; j <= M; j++) {
        const a = (-94 + 188 * j / M) * Math.PI / 180;
        let x = -Math.sin(a) * r, z = Math.cos(a) * r + 18;
        if (z < 26) z = 26;
        pos[o++] = x; pos[o++] = SEA_LEVEL; pos[o++] = z;
      }
    }
    const idx = new Uint32Array(N * M * 6);
    o = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const a = i * (M + 1) + j, b = a + 1, c = a + (M + 1), d = c + 1;
      idx[o++] = a; idx[o++] = b; idx[o++] = c; idx[o++] = b; idx[o++] = d; idx[o++] = c;   // CCW seen from above
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    return g;
  })();

  // ── vertex displacement ───────────────────────────────────────────────────
  const base = positionGeometry;
  const bx = base.x, bz = base.z;
  const distO = length(vec2(bx, bz.sub(20)));
  const farFade = float(1).sub(smoothstep(350.0, 1100.0, distO));
  const shoal = smoothstep(0.4, 5.0, depthAt(bz));
  let dX = float(0), dY = float(0), dZ = float(0);
  for (const w of SWELL) {
    const k = 2 * Math.PI / w.L, om = Math.sqrt(G * k);
    const dl = Math.hypot(w.dir[0], w.dir[1]); const Dx = w.dir[0] / dl, Dz = w.dir[1] / dl;
    const ph = bx.mul(k * Dx).add(bz.mul(k * Dz)).sub(uTime.mul(om)).add(w.ph);
    const c = cos(ph), s = sin(ph);
    dX = dX.add(c.mul(w.Q * w.A * Dx)); dZ = dZ.add(c.mul(w.Q * w.A * Dz)); dY = dY.add(s.mul(w.A));
  }
  const amp = farFade.mul(shoal);
  const sEta = surfEta(bx, bz).mul(float(1).sub(smoothstep(300.0, 600.0, distO)));
  const displaced = vec3(bx.add(dX.mul(amp)), base.y.add(dY.mul(amp)).add(sEta), bz.add(dZ.mul(amp)));
  const vBase = varying(vec2(bx, bz), 'vSeaBase');

  // ── fragment: normals with footprint filtering ───────────────────────────
  const material = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.05, metalness: 0, ior: 1.333 });
  material.name = 'sea';
  // Reflect the open sky, not the land-side scene capture (whose lower hemisphere is road and walls).
  if (envTexture) material.envMap = envTexture;
  // diffuse alpha = 0 marks "no screen-space AO/GI here" for the post composite (specular-dominated
  // surface). Only valid while rendering through the MRT scene pass → enabled by main after env capture.
  const maskMRT = mrt({ diffuseColor: vec4(diffuseColor.rgb, 0.0) });
  material.positionNode = displaced;

  const fx = vBase.x, fz = vBase.y;
  const pw = positionWorld;
  const viewVec = cameraPosition.sub(pw);
  const dist = length(viewVec);
  const V = normalize(viewVec);
  const footprint = max(length(dFdx(pw.xz)), length(dFdy(pw.xz))).max(0.001);
  const patch = mx_noise_float(vec3(fx.mul(1 / 140), fz.mul(1 / 140), uTime.mul(0.015))).mul(0.45).add(0.95);

  let sx = float(0), sz = float(0), lostVar = float(0);
  const allWaves = SWELL.map((w) => ({ ...w, swell: true }));
  for (const w of allWaves) {
    const k = 2 * Math.PI / w.L, om = Math.sqrt(G * k);
    const dl = Math.hypot(w.dir[0], w.dir[1]); const Dx = w.dir[0] / dl, Dz = w.dir[1] / dl;
    // keep a wave while its wavelength covers > ~3 pixels footprint
    const keep = float(1).sub(smoothstep(w.L / 6, w.L / 2.5, footprint));
    const a = w.swell ? float(w.A).mul(shoal.max(0.25)) : float(w.A).mul(patch);
    const ph = fx.mul(k * Dx).add(fz.mul(k * Dz)).sub(uTime.mul(om)).add(w.ph);
    const slope = a.mul(k).mul(cos(ph));
    sx = sx.add(slope.mul(Dx).mul(keep)); sz = sz.add(slope.mul(Dz).mul(keep));
    lostVar = lostVar.add(a.mul(k).pow(2).mul(0.5).mul(float(1).sub(keep)));
  }
  // wind ripples: three scrolling layers of the tileable slope field (mip + anisotropic filtering)
  const RIP = makeRippleTexture();
  const ripLayers = [
    { tile: 7.9, rot: 0.0, v: [0.32, 0.27], amp: 0.85 },
    { tile: 2.9, rot: 1.13, v: [0.21, -0.12], amp: 0.55 },
    { tile: 19.0, rot: -0.61, v: [0.45, 0.38], amp: 0.75 }
  ];
  for (const R of ripLayers) {
    const c = Math.cos(R.rot), sn = Math.sin(R.rot);
    const uvL = vec2(fx.mul(c).sub(fz.mul(sn)), fx.mul(sn).add(fz.mul(c))).add(vec2(R.v[0], R.v[1]).mul(uTime)).div(R.tile);
    const t = texture(RIP, uvL).xyz.mul(2.0).sub(1.0);
    const len = length(t).max(1e-3);
    const tz = t.z.max(0.25);
    const kAmp = patch.mul(R.amp);
    const gu = t.x.div(tz).negate().mul(kAmp), gv = t.y.div(tz).negate().mul(kAmp);   // n.xy/n.z = −∇h
    sx = sx.add(gu.mul(c).add(gv.mul(sn)));
    sz = sz.add(gv.mul(c).sub(gu.mul(sn)));
    lostVar = lostVar.add(float(1).sub(len).div(len).mul(kAmp.mul(kAmp)));
  }
  // surf slope by finite differences
  const e = 0.35;
  const s0 = surfEta(fx, fz), sxp = surfEta(fx.add(e), fz), szp = surfEta(fx, fz.add(e));
  sx = sx.add(sxp.sub(s0).div(e)); sz = sz.add(szp.sub(s0).div(e));
  const Nw = normalize(vec3(sx.negate(), 1.0, sz.negate()));
  material.normalNode = normalize(cameraViewMatrix.mul(vec4(Nw, 0.0)).xyz);

  // ── colour: body, shallow tint, foam ─────────────────────────────────────
  const depth = depthAt(fz);
  const waterH = pw.y.sub(SEA_LEVEL);
  const phiS = surfPhase(fx, fz);
  const crest = surfShape(phiS);
  const inSurf = smoothstep(2.0, 6.0, fz.sub(WL)).mul(float(1).sub(smoothstep(30.0, 70.0, fz.sub(WL))));
  // breaking front: steep forward face just shoreward of the crest + trailing foam
  const frontFoam = smoothstep(0.62, 0.96, crest).mul(inSurf);
  const trail = exp(fract(phiS.div(6.2831853).add(0.25)).mul(-3.2)).mul(inSurf).mul(0.8);
  const foamNoise = mx_fractal_noise_float(vec3(fx.mul(0.35), fz.mul(0.55).add(uTime.mul(0.4)), uTime.mul(0.08)), 4, 2.1, 0.5, 1.0).mul(0.5).add(0.5);
  const swash = float(1).sub(smoothstep(0.0, 3.5, fz.sub(WL).add(1.0)));             // thin water/foam at the waterline
  let foam = clamp(frontFoam.add(trail.mul(foamNoise.mul(1.4).sub(0.2))).add(swash.mul(foamNoise.mul(1.2))), 0.0, 1.0);
  // sparse whitecaps offshore from the wind chop
  const caps = smoothstep(0.78, 0.92, mx_noise_float(vec3(fx.mul(0.09), fz.mul(0.09), uTime.mul(0.12)))).mul(0.35).mul(float(1).sub(inSurf));
  foam = max(foam, caps.mul(float(1).sub(smoothstep(250.0, 900.0, dist))));
  foam = foam.mul(float(1).sub(smoothstep(800.0, 2500.0, dist)));

  const deep = vec3(0.010, 0.028, 0.032);
  const turbid = vec3(0.030, 0.052, 0.044);
  const sandWet = vec3(0.075, 0.064, 0.052);
  let body = mix(turbid, deep, smoothstep(2.0, 25.0, depth));
  body = mix(body, sandWet, exp(depth.mul(-2.2)).mul(0.85));
  material.colorNode = mix(body, vec3(0.78, 0.80, 0.80), foam);

  // roughness: base + filtered slope variance (LEAN) + foam
  const baseR = float(0.045);
  material.roughnessNode = clamp(sqrt(baseR.mul(baseR).add(lostVar.mul(2.2))).add(foam.mul(0.7)), 0.03, 0.95);

  // ── emissive: sub-surface glow through back-lit crests + sparkles ─────────
  const L = normalize(uSunDir);
  const back = pow(saturate(dot(V.negate(), L)), 3.0);
  const thin = saturate(waterH.mul(1.6).add(crest.mul(inSurf).mul(0.6))).mul(saturate(Nw.y.oneMinus().mul(6.0)).add(0.25));
  const sss = vec3(0.10, 0.36, 0.30).mul(back).mul(thin).mul(float(1).sub(foam)).mul(0.05);
  // sparkles: micro-facets that flash when they mirror the sun into the eye
  const cellScale = 5.0;
  const cell = floor(vec2(fx, fz).mul(cellScale).add(vec2(uTime.mul(0.9), uTime.mul(-1.3))));
  const rnd = vec2(mx_cell_noise_float(vec3(cell, 0.0)), mx_cell_noise_float(vec3(cell, 7.0)));
  const Np = normalize(Nw.add(vec3(rnd.x.sub(0.5), 0.0, rnd.y.sub(0.5)).mul(0.16)));
  const R = reflect(V.negate(), Np);
  const spec = pow(saturate(dot(R, L)), 1800.0);
  const near = float(1).sub(smoothstep(120.0, 900.0, dist));
  const sparkle = spec.mul(near).mul(float(1).sub(foam)).mul(0.9);
  material.emissiveNode = uSunCol.mul(uSunInt).mul(sss.add(sparkle));

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'sea';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  scene.add(mesh);

  return {
    mesh, material,
    setGIMask(on) { material.mrtNode = on ? maskMRT : null; material.needsUpdate = true; },
    update() {
      uSunDir.value.copy(sunDir);
      uSunCol.value.copy(sun.color);
      uSunInt.value = sun.intensity;
    }
  };
}
