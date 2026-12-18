// ─────────────────────────────────────────────────────────────────────────────
// HDR render pipeline:
//   scene (MRT) → SSGI (indirect bounce + AO) → aerial perspective / sea haze
//   + volumetric sun shafts (shadow-map ray-march) → TRAA → auto exposure
//   → bloom + lens ghosts + lens dirt → AgX tone map → wide-angle lens
//   (barrel distortion, chromatic aberration, vignette) → film grain.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import {
  pass, mrt, output, normalView, diffuseColor, velocity, packNormalToRGB, unpackRGBToNormal, sample, vec2, vec3, vec4,
  float, uniform, Fn, uv, texture, luminance, getViewPosition, cameraProjectionMatrixInverse, cameraWorldMatrix,
  exp, max, min, mix, clamp, smoothstep, dot, normalize, length, pow, saturate, renderOutput, convertToTexture,
  screenSize, hash, time, pmremTexture, log, abs, select, cameraPosition
} from 'three/tsl';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { lensflare } from 'three/addons/tsl/display/LensflareNode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { SEA_LEVEL } from '../config.js';

export const QUALITY = {
  low:    { gi: false, rays: false, pixelRatio: 0.75 },
  medium: { gi: true,  rays: true,  pixelRatio: 0.85, giSlices: 1, giSteps: 8 },
  high:   { gi: true,  rays: true,  pixelRatio: 1.0,  giSlices: 2, giSteps: 10 }
};

function makeLensDirtTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 576;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  let s = 7;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // salt-spray specks and smudges
  for (let i = 0; i < 420; i++) {
    const x = r() * c.width, y = r() * c.height, rad = 2 + Math.pow(r(), 3) * 26;
    const a = 0.05 + r() * 0.22;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(255,250,240,${a})`); grd.addColorStop(0.6, `rgba(255,250,240,${a * 0.5})`); grd.addColorStop(1, 'rgba(255,250,240,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 9; i++) { // greasy finger smears
    const x = r() * c.width, y = r() * c.height;
    g.save(); g.translate(x, y); g.rotate(r() * Math.PI); g.scale(1, 0.25 + r() * 0.3);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, 120 + r() * 160);
    grd.addColorStop(0, 'rgba(255,245,235,0.10)'); grd.addColorStop(1, 'rgba(255,245,235,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(0, 0, 280, 0, Math.PI * 2); g.fill(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace;
  return t;
}

export function createPost({ renderer, scene, camera, sky, skyEnvTexture, quality = 'high' }) {
  const Q = QUALITY[quality] || QUALITY.high;
  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;

  const u = {
    exposure: uniform(1.0),
    sunDir: uniform(new THREE.Vector3().copy(sky.sunDir)),
    sunCol: uniform(new THREE.Color(1, 0.7, 0.45)),
    sunInt: uniform(7.0),
    fogSea: uniform(1.0),            // sea-haze strength multiplier
    rays: uniform(1.0),
    distort: uniform(0.085),
    ca: uniform(0.0045),
    vignette: uniform(0.32),
    grain: uniform(0.045),
    giIntensity: uniform(1.0),
    bloomMix: uniform(1.0),
    // display-referred grade after AgX (AgX alone reads milky at golden hour)
    sat: uniform(1.2),
    scurve: uniform(0.3),
    shadowTint: uniform(new THREE.Vector3(0.96, 1.0, 1.05)),
    highTint: uniform(new THREE.Vector3(1.05, 1.0, 0.92)),
    flare: uniform(0.025),
    dirt: uniform(1.3)
  };

  // ── scene pass with MRT ──────────────────────────────────────────────────
  const scenePass = pass(scene, camera);
  scenePass.setMRT(mrt({ output, diffuseColor, normal: packNormalToRGB(normalView), velocity }));
  const sceneColor = scenePass.getTextureNode('output');
  const sceneDiffuse = scenePass.getTextureNode('diffuseColor');
  const sceneDepth = scenePass.getTextureNode('depth');
  const sceneNormalTex = scenePass.getTextureNode('normal');
  const sceneVelocity = scenePass.getTextureNode('velocity');
  scenePass.getTexture('diffuseColor').type = THREE.UnsignedByteType;
  scenePass.getTexture('normal').type = THREE.UnsignedByteType;
  const sceneNormal = sample((p) => unpackRGBToNormal(sceneNormalTex.sample(p)));

  // ── GI ────────────────────────────────────────────────────────────────────
  let lit = sceneColor;
  let giPass = null;
  if (Q.gi) {
    giPass = ssgi(sceneColor, sceneDepth, sceneNormal, camera);
    giPass.sliceCount.value = Q.giSlices;
    giPass.stepCount.value = Q.giSteps;
    giPass.radius.value = 6.0;
    giPass.giIntensity.value = 6.0;
    giPass.aoIntensity.value = 1.0;
    giPass.thickness.value = 0.6;
    giPass.expFactor.value = 2.0;
    const ao = giPass.getAONode();
    const gi = giPass.getGINode();
    // diffuse alpha doubles as a mask: 0 on water / glass (specular-dominated → no screen-space AO or bounce)
    const giMask = sceneDiffuse.a;
    lit = vec4(sceneColor.rgb.mul(mix(float(1), ao, giMask.mul(0.85))).add(sceneDiffuse.rgb.mul(gi.rgb).mul(u.giIntensity).mul(giMask)), sceneColor.a);
  }

  // ── volumetric sun shafts ─────────────────────────────────────────────────
  let raysTex = null, raysPass = null;
  if (Q.rays) {
    raysPass = godrays(sceneDepth, camera, sky.sun);
    raysPass.raymarchSteps.value = 48;
    raysPass.density.value = 0.55;
    raysPass.maxDensity.value = 0.9;
    raysPass.distanceAttenuation.value = 0.6;
    raysTex = raysPass.getTextureNode();
  }

  // ── aerial perspective + marine haze ─────────────────────────────────────
  const atmos = Fn(() => {
    const p = uv();
    const d = sceneDepth.sample(p).r;
    const c = lit;
    const viewPos = getViewPosition(p, d, cameraProjectionMatrixInverse);
    const dist = length(viewPos);
    const dirW = normalize(cameraWorldMatrix.mul(vec4(viewPos, 0.0)).xyz);
    const isSky = d.greaterThanEqual(0.999999);
    const camY = cameraPosition.y;
    const endY = camY.add(dirW.y.mul(dist));
    // optical depth of two exponential layers (marine boundary layer + thin sea haze)
    const layer = (H, sigma0) => {
      const a = exp(camY.sub(SEA_LEVEL).div(-H));
      const b = exp(endY.sub(SEA_LEVEL).div(-H));
      const dy = endY.sub(camY);
      const avg = select(abs(dy).greaterThan(0.01), a.sub(b).mul(H).div(dy), a);
      return avg.mul(sigma0).mul(dist);
    };
    // clear December air (Fuji is often visible at 75 km): ~25 km visibility, a thin marine layer
    const tau = layer(380.0, 0.00006).add(layer(28.0, 0.00015).mul(u.fogSea));
    const T = exp(tau.negate());
    // in-scattered light ≈ sky radiance just above the horizon in this azimuth
    // (kept above the horizon and sharp enough that the env's dark ground disc never bleeds in)
    const hzDir = normalize(vec3(dirW.x, max(dirW.y, 0.07), dirW.z));
    const skyCol = pmremTexture(skyEnvTexture, hzDir, float(0.12)).rgb;
    // forward-scattering sun glow (Henyey-Greenstein g=0.78) gated by the shafts
    const cosT = dot(dirW, normalize(u.sunDir));
    const g = 0.78;
    const hg = float(1 - g * g).div(pow(float(1 + g * g).sub(cosT.mul(2 * g)), 1.5)).mul(1 / (4 * Math.PI));
    let shaft = float(1);
    if (raysTex) shaft = mix(float(0.25), float(1.0), raysTex.sample(p).r.mul(u.rays).add(float(1).sub(u.rays)).saturate());
    const sunScatter = u.sunCol.mul(u.sunInt).mul(hg).mul(0.11).mul(shaft);
    const inscatter = skyCol.mul(0.92).add(sunScatter);
    const fogged = c.rgb.mul(T).add(inscatter.mul(float(1).sub(T)));
    // near-field shafts in clear air (visible beams between poles / train)
    let beams = vec3(0);
    if (raysTex) beams = u.sunCol.mul(u.sunInt).mul(hg).mul(raysTex.sample(p).r).mul(min(dist, 140.0).div(140.0)).mul(0.045).mul(u.rays);
    const outRGB = select(isSky, c.rgb, fogged.add(beams));
    return vec4(outRGB, 1.0);
  });
  const atmosNode = atmos();

  // ── temporal AA (also denoises SSGI + shafts) ─────────────────────────────
  const aaPass = traa(atmosNode, sceneDepth, sceneVelocity, camera);

  // ── exposure, bloom, lens ghosts ─────────────────────────────────────────
  const exposed = aaPass.mul(u.exposure);
  // clamp what feeds the glare: the sun disc is ~10^4 above the sky and would bloom the whole frame
  const bloomIn = vec4(min(exposed.rgb, vec3(48.0)), 1.0);
  const bloomPass = bloom(bloomIn, 0.07, 0.25, 1.0);
  const flare = lensflare(bloomPass, { threshold: uniform(1.6), ghostAttenuationFactor: uniform(25), ghostSpacing: uniform(0.27) });
  const flareBlur = gaussianBlur(flare, null, 4);
  const dirtTex = makeLensDirtTexture();
  const dirt = texture(dirtTex, uv()).r;
  const hdr = exposed.rgb.add(bloomPass.rgb.mul(u.bloomMix).mul(float(1).add(dirt.mul(u.dirt)))).add(flareBlur.rgb.mul(u.flare));
  const ldr = renderOutput(vec4(hdr, 1.0), THREE.AgXToneMapping, THREE.SRGBColorSpace);
  const ldrTex = convertToTexture(ldr);

  // ── wide-angle lens + sensor ─────────────────────────────────────────────
  const lens = Fn(() => {
    const p = uv();
    const aspect = screenSize.x.div(screenSize.y);
    const cc = p.sub(0.5).mul(vec2(aspect, 1.0));
    const r2 = dot(cc, cc);
    const rmax2 = aspect.mul(aspect).add(1.0).mul(0.25);
    const k = u.distort;
    const scale = float(1).div(float(1).add(k.mul(rmax2)));
    const warp = (kk) => cc.mul(float(1).add(kk.mul(r2))).mul(scale).div(vec2(aspect, 1.0)).add(0.5);
    const pr = warp(k.add(u.ca)), pg = warp(k), pb = warp(k.sub(u.ca));
    let col = vec3(ldrTex.sample(pr).r, ldrTex.sample(pg).g, ldrTex.sample(pb).b);
    // grade: saturation, gentle S-curve, warm highlights / cool shadows
    const l0 = luminance(col);
    col = mix(vec3(l0), col, u.sat).max(0.0);
    col = mix(col, col.mul(col).mul(col.mul(-2.0).add(3.0)), u.scurve);
    col = col.mul(mix(u.shadowTint, u.highTint, smoothstep(0.08, 0.85, l0)));
    // vignette (cos^4-ish)
    const vig = float(1).sub(u.vignette.mul(smoothstep(0.05, 1.0, r2.div(rmax2))));
    col = col.mul(vig);
    // film / sensor grain, stronger in the shadows, slightly chromatic
    const px = p.mul(screenSize).floor();
    const seed = time.mul(60.0).floor().mod(97.0);
    // scalar seeds (TSL hash() is 1-D); keep the sum well inside float precision
    const n1 = hash(px.x.add(px.y.mul(4099.0)).add(seed.mul(7919.0)));
    const px2 = px.mul(0.5).floor();
    const n2 = hash(px2.x.add(px2.y.mul(2053.0)).add(seed.mul(3571.0)).add(911.0));
    const n = n1.mul(0.7).add(n2.mul(0.3)).sub(0.5);
    const lum = luminance(col);
    const amt = u.grain.mul(mix(float(1.35), float(0.45), smoothstep(0.0, 0.8, lum)));
    col = col.add(vec3(n, n.mul(0.92), n.mul(1.08)).mul(amt));
    return vec4(col, 1.0);
  });
  pipeline.outputNode = lens();

  // ── auto exposure (log-average luminance, centre weighted) ───────────────
  const AE = { w: 48, h: 27, frame: 0, pending: false, target: 1, value: 1, key: 0.16, compensation: 1.0, enabled: true };
  const lumRT = new THREE.RenderTarget(AE.w, AE.h, { type: THREE.FloatType, depthBuffer: false });
  const lumMat = new THREE.NodeMaterial();
  const srcTex = texture(scenePass.getTexture('output'));
  lumMat.fragmentNode = Fn(() => {
    const p = uv();
    const o = vec2(0.25 / AE.w, 0.25 / AE.h);
    const l = luminance(srcTex.sample(p.add(o)).rgb).add(luminance(srcTex.sample(p.sub(o)).rgb))
      .add(luminance(srcTex.sample(p.add(vec2(o.x, o.y.negate()))).rgb)).add(luminance(srcTex.sample(p.add(vec2(o.x.negate(), o.y))).rgb)).mul(0.25);
    return vec4(log(clamp(l, 0.0005, 40.0)), 0, 0, 1);
  })();
  const lumQuad = new THREE.QuadMesh(lumMat);
  const weights = new Float32Array(AE.w * AE.h);
  let wsum = 0;
  for (let y = 0; y < AE.h; y++) for (let x = 0; x < AE.w; x++) {
    const dx = (x + 0.5) / AE.w - 0.5, dy = (y + 0.5) / AE.h - 0.45;
    const w = Math.exp(-(dx * dx * 2.2 + dy * dy * 3.2) * 4.0) + 0.15;
    weights[y * AE.w + x] = w; wsum += w;
  }
  function meter() {
    AE.frame++;
    if (!AE.enabled || AE.pending || AE.frame % 4) return;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(lumRT);
    lumQuad.render(renderer);
    renderer.setRenderTarget(prev);
    AE.pending = true;
    renderer.readRenderTargetPixelsAsync(lumRT, 0, 0, AE.w, AE.h).then((buf) => {
      AE.pending = false;
      let s = 0;
      for (let i = 0; i < AE.w * AE.h; i++) s += buf[i * 4] * weights[i];
      const avgLog = s / wsum;
      const avg = Math.exp(avgLog);
      AE.target = THREE.MathUtils.clamp((AE.key / Math.max(avg, 1e-4)) * AE.compensation, 0.08, 12);
    }).catch(() => { AE.pending = false; });
  }
  function adapt(dt) {
    const up = AE.target > AE.value;
    const tau = up ? 1.6 : 0.7;
    AE.value += (AE.target - AE.value) * (1 - Math.exp(-dt / tau));
    u.exposure.value = AE.value;
  }

  return {
    pipeline, u, AE, giPass, raysPass, scenePass, bloomPass, flare,
    render(dt, sun) {
      u.sunDir.value.copy(sky.sunDir);
      u.sunCol.value.copy(sun.color);
      u.sunInt.value = sun.intensity;
      adapt(dt);
      pipeline.render();
      meter();
    }
  };
}
