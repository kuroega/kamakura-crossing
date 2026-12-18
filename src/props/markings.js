// ─────────────────────────────────────────────────────────────────────────────
//  Road paint (区画線・道路標示) as draped decals — one draw call.
//   • slope road: zebra crosswalk, stop line, elongated 「止まれ」, edge lines, straight/right arrow
//   • crossing deck: yellow panels (rails / flangeways left bare), white edge lines,
//     green pedestrian strip on the WEST side (r24/r25 — the photos show it next to the NW boards)
//   • Route 134: yellow centre line, white edge lines, crosswalk + stop lines, ◇ marks,
//     stop line for traffic coming up from 134 before the crossing, hydrant frame on the north strip
//  Wear is procedural (canvas noise atlas sampled in world space): chipped / cracked /
//  abraded paint, heavy loss + tyre grime in the wheel paths and along the rails.
//  API: build(ctx) → { root }
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import {
  texture, uv, positionWorld, attribute, vec2, vec3, float, mix, smoothstep, clamp, exp, abs, max, step
} from 'three/tsl';
import { surfY, surfNormal, makeCanvas, canvasToTexture, tileNoise, FONT_JP } from './roadside/common.js';

const LIFT = 0.007, LIFT_SLOPE = 0.015;   // slope: above world/north's patches (+8 mm) and road decals (+12 mm)
const _n = new THREE.Vector3(), _col = new THREE.Color();

class Decals {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; }
  /** draped quad: centre (cx,cz), unit heading (ax,az), length L along heading, width W across. */
  quad(cx, cz, ax, az, L, W, uvr, hex, wear, segLen = 0.5) {
    const bx = -az, bz = ax;                         // driver's right
    _col.set(hex);
    const nS = Math.max(1, Math.ceil(L / segLen)), nT = Math.max(1, Math.ceil(W / Math.max(segLen, 0.6)));
    const base = this.P.length / 3;
    for (let i = 0; i <= nS; i++) {
      const s = -L / 2 + L * i / nS;
      for (let j = 0; j <= nT; j++) {
        const t = -W / 2 + W * j / nT;
        const x = cx + s * ax + t * bx, z = cz + s * az + t * bz;
        this.P.push(x, surfY(x, z) + (z < -2.15 ? LIFT_SLOPE : LIFT), z);
        surfNormal(x, z, _n); this.N.push(_n.x, _n.y, _n.z);
        this.U.push(uvr.u0 + (uvr.u1 - uvr.u0) * (j / nT), uvr.vB + (uvr.vT - uvr.vB) * (i / nS));
        this.C.push(_col.r, _col.g, _col.b, wear);
      }
    }
    for (let i = 0; i < nS; i++) for (let j = 0; j < nT; j++) {
      const a = base + i * (nT + 1) + j, b = a + 1, c = a + nT + 1, d = c + 1;
      this.I.push(a, b, c, b, d, c);
    }
  }
  line(x0, z0, x1, z1, w, uvr, hex, wear, segLen = 0.5) {
    const L = Math.hypot(x1 - x0, z1 - z0);
    this.quad((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / L, (z1 - z0) / L, L, w, uvr, hex, wear, segLen);
  }
  rect(x0, x1, z0, z1, uvr, hex, wear, segLen = 0.5) {        // axis aligned, heading +X
    this.quad((x0 + x1) / 2, (z0 + z1) / 2, 1, 0, x1 - x0, z1 - z0, uvr, hex, wear, segLen);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 4));
    g.setIndex(this.I.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : this.I);
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ── shape atlas: white shapes on black (R = coverage) ───────────────────────
function shapeAtlas() {
  const W = 2048, H = 1024;
  const { c, g } = makeCanvas(W, H);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
  const cells = {};
  const cell = (name, x, y, w, h) => (cells[name] = { u0: x / W, u1: (x + w) / W, vB: 1 - (y + h) / H, vT: 1 - y / H });
  cell('solid', 48, 48, 32, 32);
  // 止まれ — one common frame for the three characters, pre-stretched ×2.3 like real road lettering
  const CW = 290, CH = 700, chars = ['止', 'ま', 'れ'];
  g.font = `900 200px ${FONT_JP}`;
  const mRef = g.measureText('止');
  const gw = mRef.actualBoundingBoxLeft + mRef.actualBoundingBoxRight, gh = mRef.actualBoundingBoxAscent + mRef.actualBoundingBoxDescent;
  const F = 200 * (CW * 0.9) / gw, sy = (CH * 0.9) / (gh * F / 200);
  chars.forEach((ch, i) => {
    const x0 = 140 + i * (CW + 10), y0 = 0;
    g.save();
    g.beginPath(); g.rect(x0, y0, CW, CH); g.clip();
    g.font = `900 ${F}px ${FONT_JP}`;
    const m = g.measureText(ch);
    const bx = (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, by = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    g.translate(x0 + CW / 2, y0 + CH / 2); g.scale(1, sy);
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = F * 0.035; g.lineJoin = 'round';
    g.fillText(ch, -bx, by); g.strokeText(ch, -bx, by);
    g.restore();
    cell('char' + i, x0, y0, CW, CH);
  });
  // straight + right-turn arrow (forward = canvas up), 5.0 m × 1.855 m — drawn as a left arrow, mirrored
  // (refs r03/r19: the branch of the uphill-lane arrow points east, toward the side street at z −37…−31.5)
  {
    const x0 = 1060, y0 = 0, w = 380, h = 1024, k = h / 5.0;
    const P = (mx, my) => [x0 + w / 2 - mx * k, y0 + h / 2 - my * k];
    g.fillStyle = '#fff'; g.strokeStyle = '#fff';
    g.lineWidth = 0.18 * k; g.lineCap = 'butt'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(...P(0.36, -2.48)); g.lineTo(...P(0.36, 1.35)); g.stroke();
    g.beginPath(); g.moveTo(...P(0.03, 1.32)); g.lineTo(...P(0.69, 1.32)); g.lineTo(...P(0.36, 2.48)); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(...P(0.36, -1.15));
    g.bezierCurveTo(...P(0.36, -0.25), ...P(0.1, 0.32), ...P(-0.38, 0.32)); g.stroke();
    g.beginPath(); g.moveTo(...P(-0.36, 0.02)); g.lineTo(...P(-0.36, 0.62)); g.lineTo(...P(-0.9, 0.32)); g.closePath(); g.fill();
    cell('arrowSR', x0, y0, w, h);
  }
  const t = canvasToTexture(c, { srgb: false, anisotropy: 8 });
  return { tex: t, cells };
}

// ── wear atlas (tileable): R chips, G cracks, B grain/blotches ─────────────
function wearAtlas(rnd) {
  const N = 512;
  const chips = tileNoise(N, [32, 64, 128, 256], [0.25, 0.3, 0.27, 0.18], rnd);
  const grain = tileNoise(N, [4, 8, 16, 256], [0.4, 0.3, 0.2, 0.1], rnd);
  const { c: cc, g: cg } = makeCanvas(N, N);
  cg.fillStyle = '#000'; cg.fillRect(0, 0, N, N);
  cg.strokeStyle = '#fff'; cg.lineCap = 'round'; cg.lineJoin = 'round';
  for (let i = 0; i < 34; i++) {
    let x = rnd() * N, y = rnd() * N, a = rnd() * Math.PI * 2;
    const pts = [[x, y]], steps = 6 + rnd() * 34;
    for (let s = 0; s < steps; s++) { a += (rnd() - 0.5) * 0.9; const l = 3 + rnd() * 8; x += Math.cos(a) * l; y += Math.sin(a) * l; pts.push([x, y]); }
    cg.lineWidth = 0.7 + rnd() * 1.3; cg.globalAlpha = 0.6 + rnd() * 0.4;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      cg.beginPath(); pts.forEach(([px, py], k) => (k ? cg.lineTo(px + ox, py + oy) : cg.moveTo(px + ox, py + oy))); cg.stroke();
    }
  }
  const crack = cg.getImageData(0, 0, N, N).data;
  const { c, g } = makeCanvas(N, N);
  const img = g.createImageData(N, N), d = img.data;
  for (let i = 0; i < N * N; i++) {
    d[4 * i] = Math.round(chips[i] * 255); d[4 * i + 1] = crack[4 * i]; d[4 * i + 2] = Math.round(grain[i] * 255); d[4 * i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return canvasToTexture(c, { srgb: false, repeat: true, anisotropy: 4 });
}

function paintMaterial(shapeTex, wearTex) {
  const m = new THREE.MeshStandardNodeMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4
  });
  m.name = 'road-paint';
  const vcol = attribute('color', 'vec4');
  const p = positionWorld;
  const wA = texture(wearTex, p.xz.div(2.2));
  const wB = texture(wearTex, p.xz.div(9.3).add(vec2(0.37, 0.61)));
  const shape = texture(shapeTex, uv()).r;
  const x = p.x, z = p.z;
  const g = (d, s) => { const q = d.div(s); return exp(q.mul(q).negate()); };
  // wheel paths: slope road & deck lanes run along Z, Route 134 lanes along X
  const wheelX = max(max(g(x.sub(0.75), 0.3), g(x.sub(2.15), 0.3)), max(g(x.add(0.75), 0.3), g(x.add(2.15), 0.3)));
  const wheelZ = max(max(g(z.sub(4.95), 0.33), g(z.sub(6.55), 0.33)), max(g(z.sub(8.85), 0.33), g(z.sub(10.45), 0.33)));
  const wheel = mix(wheelX, wheelZ, smoothstep(3.0, 3.5, z));
  const rail = g(abs(z).sub(0.54), 0.22).mul(step(abs(z), 2.3)).mul(step(abs(x), 5.4));
  const wear = vcol.w;
  const abr = clamp(wear.mul(0.28).add(wheel.mul(wear.add(0.2)).mul(0.75)).add(rail.mul(0.45)).add(wB.b.sub(0.5).mul(0.22)), 0.0, 0.95);
  const keep = smoothstep(abr.sub(0.05), abr.add(0.05), wA.r);
  const crack = float(1).sub(wA.g.mul(0.9));
  const thin = mix(float(1), wA.b, wear.mul(0.5).add(0.15));
  m.opacityNode = clamp(shape.mul(keep).mul(crack).mul(thin).mul(0.97), 0, 1);
  const dirt = clamp(wheel.mul(0.5).add(rail.mul(0.35)).add(wB.r.sub(0.45).mul(0.35)).add(wear.mul(0.12)), 0, 0.8);
  m.colorNode = mix(vcol.xyz, vec3(0.07, 0.066, 0.06), dirt.mul(0.6)).mul(float(0.93).add(wA.b.mul(0.07)));
  m.roughnessNode = mix(float(0.74), float(0.92), clamp(dirt.mul(1.2).add(float(1).sub(wA.b).mul(0.25)), 0, 1));   // aged paint: matte
  m.metalness = 0;
  return m;
}

export async function build(ctx) {
  const { cfg, geom } = ctx;
  const root = new THREE.Group(); root.name = 'markings';
  const rnd = geom.rng(1340);
  const { tex: shapeTex, cells } = shapeAtlas();
  const wearTex = wearAtlas(geom.rng(77));
  const S = cells.solid;
  const D = new Decals();
  const WHITE = 0xe2e0d8, YELLOW = 0xe0aa2a, ORANGE = 0xe39a26, GREEN = 0x5c9874;
  const jit = (a) => a * (0.85 + rnd() * 0.3);

  // ═══ slope road ═══════════════════════════════════════════════════════════
  const C = cfg.CROSSING;
  // zebra crosswalk: 0.45 m bars along Z, 0.45 m gaps, across the carriageway
  for (let k = -3; k <= 3; k++) D.quad(k * 0.9, (C.crosswalkZ[0] + C.crosswalkZ[1]) / 2, 0, 1, C.crosswalkZ[1] - C.crosswalkZ[0], 0.45, S, WHITE, jit(0.42));
  // stop line (southbound half)
  D.rect(0.12, 2.95, C.stopLineZ - 0.225, C.stopLineZ + 0.225, S, WHITE, 0.38);
  // 止まれ (read top-to-bottom from the far end: 止 nearest the stop line), heading +Z
  const LC = 1.5, WC = 0.66, zc = [-10.15, -11.95, -13.75];
  zc.forEach((z, i) => D.quad(1.3, z, 0, 1, LC, WC, cells['char' + i], WHITE, 0.3 + i * 0.04, 0.3));
  // edge lines (外側線), worn more toward the bottom
  for (const ex of [-2.45, 2.45]) {
    for (let z = -6.9; z > -112; z -= 6) {
      const z1 = Math.max(z - 6, -112);
      D.line(ex, z, ex, z1 + 0.02, 0.15, S, WHITE, 0.25 + 0.35 * Math.exp((z + 6.9) / 30) * rnd(), 1.0);
    }
  }
  // straight + right arrow for traffic going up (heading −Z), before the east side street — r19 / r03
  D.quad(-1.36, -31.5, 0, -1, 5.0, 1.855, cells.arrowSR, WHITE, 0.34, 0.4);

  // ═══ crossing deck ═════════════════════════════════════════════════════════
  const joints = [-2.08, -1.04, 0, 1.04, 2.08];
  const xs = [-2.95, ...joints, 2.95];
  const bands = [[-1.93, -0.628], [-0.452, 0.452], [0.628, 1.93]];
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i] + (i > 0 ? 0.013 : 0), x1 = xs[i + 1] - (i < xs.length - 2 ? 0.013 : 0);
    for (const [z0, z1] of bands) D.rect(x0, x1, z0, z1, S, YELLOW, 0.36 + rnd() * 0.12);
  }
  // green pedestrian strip + its white borders (west side)
  const segZ = [[-2.125, -0.628], [-0.452, 0.452], [0.628, 2.125]];
  for (const [z0, z1] of bands) D.rect(-4.3, -3.15, z0, z1, S, GREEN, 0.3);
  for (const [z0, z1] of segZ) { D.rect(-3.13, -2.98, z0, z1, S, WHITE, 0.4); D.rect(-4.47, -4.32, z0, z1, S, WHITE, 0.35); }
  // white edge lines of the crossing
  for (const s of [-1, 1]) D.rect(-4.47, 2.95, s > 0 ? 1.985 : -2.125, s > 0 ? 2.125 : -1.985, S, WHITE, 0.45);
  for (const s of [-1, 1]) D.rect(-4.3, -3.15, s > 0 ? 1.985 : -2.125, s > 0 ? 2.125 : -1.985, S, WHITE, 0.4);

  // ═══ junction / Route 134 ═════════════════════════════════════════════════
  const R = cfg.R134;
  // stop line for traffic coming up from 134 (before the crossing), west half
  D.rect(-2.95, -0.15, 2.875, 3.325, S, WHITE, 0.42);
  // crosswalk across 134 west of the junction (bars along X)
  const cwX0 = -11, cwX1 = -7;
  for (let k = 0; k <= 8; k++) D.quad((cwX0 + cwX1) / 2, R.centerLineZ + 0.9 * (k - 4), 1, 0, cwX1 - cwX0, 0.45, S, WHITE, jit(0.4), 1.0);
  // stop lines before the crosswalk (signalised)
  D.quad(cwX0 - 2.0, (R.carriage[0] + R.centerLineZ) / 2 + 0.05, 0, 1, R.centerLineZ - R.carriage[0] - 0.25, 0.45, S, WHITE, 0.4, 1.0);
  D.quad(cwX1 + 2.0, (R.centerLineZ + R.carriage[1]) / 2 - 0.05, 0, 1, R.carriage[1] - R.centerLineZ - 0.25, 0.45, S, WHITE, 0.4, 1.0);
  // centre line (yellow, solid) and edge lines, broken at the crosswalk / junction mouth
  const run = (z, w, hex, wear, x0, x1, gaps) => {
    let xa = x0;
    const cuts = [...gaps, [x1, x1]];
    for (const [g0, g1] of cuts) {
      for (let x = xa; x < g0 - 0.01; x += 12) { const xb = Math.min(x + 12, g0); D.line(x, z, xb, z, w, S, hex, wear * (0.8 + rnd() * 0.4), 12); }
      xa = g1;
    }
  };
  run(R.centerLineZ, 0.15, ORANGE, 0.28, -600, 600, [[cwX0 - 0.3, cwX1 + 0.3]]);
  run(R.carriage[0] + 0.2, 0.15, WHITE, 0.32, -600, 600, [[cwX0 - 2.3, cwX1 + 0.3], [-5.6, 5.6]]);
  run(R.carriage[1] - 0.2, 0.15, WHITE, 0.3, -600, 600, [[cwX0 - 0.3, cwX1 + 2.3]]);
  // ◇ (crosswalk ahead) marks: 5 m × 1.5 m outlines, 30 m and 50 m before the crosswalk
  const diamond = (x, z) => {
    const p = [[x - 2.5, z], [x, z - 0.75], [x + 2.5, z], [x, z + 0.75]];
    for (let i = 0; i < 4; i++) D.line(p[i][0], p[i][1], p[(i + 1) % 4][0], p[(i + 1) % 4][1], 0.2, S, WHITE, 0.4, 1.0);
  };
  diamond(cwX0 - 30, R.laneEastboundZ); diamond(cwX0 - 50, R.laneEastboundZ);
  diamond(cwX1 + 30, R.laneWestboundZ); diamond(cwX1 + 50, R.laneWestboundZ);
  // fire hydrant frame (yellow square) on the north strip, west of the junction
  {
    const hx = -16, hz = 2.92, a = 0.4, w = 0.08;
    D.rect(hx - a, hx + a, hz - a, hz - a + w, S, YELLOW, 0.3); D.rect(hx - a, hx + a, hz + a - w, hz + a, S, YELLOW, 0.3);
    D.rect(hx - a, hx - a + w, hz - a + w, hz + a - w, S, YELLOW, 0.3); D.rect(hx + a - w, hx + a, hz - a + w, hz + a - w, S, YELLOW, 0.3);
  }

  const mesh = new THREE.Mesh(D.geometry(), paintMaterial(shapeTex, wearTex));
  mesh.name = 'markings:paint';
  mesh.castShadow = false; mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.matrixAutoUpdate = false; mesh.updateMatrix();
  root.add(mesh);
  return { root };
}
