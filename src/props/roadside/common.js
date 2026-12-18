// ─────────────────────────────────────────────────────────────────────────────
//  Shared helpers for props/roadside.js and props/markings.js
//  (surface heights, weathered TSL materials driven by vertex-colour masks,
//   canvas weathering, rounded shapes, atlas packing).
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import * as cfg from '../../config.js';
import {
  attribute, positionWorld, mx_fractal_noise_float, mx_noise_float, vec3, float, mix, smoothstep, clamp, color, max
} from 'three/tsl';

export const FONT_JP = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Noto Sans JP","Noto Sans CJK JP",sans-serif';
export const FONT_MIN = '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif';
export const FONT_KR = '"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif';
export const FONT_CN = '"PingFang SC","Hiragino Sans GB","Noto Sans SC",sans-serif';
export const FONT_EN = '"Helvetica Neue",Helvetica,Arial,sans-serif';
export const FONT_DIN = '"DIN Condensed","DIN Alternate","Arial Narrow","Helvetica Neue",sans-serif';

// ── surfaces: mirrors the public ground built by world/north + world/south ──
const _sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const _lerp = (a, b, t) => a + (b - a) * t;
const _R134K = (() => {                     // crowned carriageway profile (piecewise linear, as swept by world/south)
  const R = cfg.R134, yG = R.y - 0.03, yE = R.y - 0.018, yC = R.y + 0.022, zc = R.centerLineZ ?? 7.7, zN = R.carriage[0], zS = R.carriage[1];
  const crown = (z) => { let y = yC - (yC - yE) * Math.abs(z - zc) / (zc - (zN + 0.3)); for (const c of [4.95, 6.55, 8.85, 10.45]) y -= 0.005 * Math.exp(-(((z - c) / 0.3) ** 2)); return y; };
  const zs = [3.7, 4.35, 4.95, 5.6, 6.0, 6.55, 7.1, 7.7, 8.3, 8.85, 9.4, 9.9, 10.45, 11.05, 11.7];
  return [[zN, yG], ...zs.map((z) => [z, crown(z)]), [zS, yG]];
})();
const _pl = (K, z) => { for (let i = 1; i < K.length; i++) if (z <= K[i][0]) return _lerp(K[i - 1][1], K[i][1], (z - K[i - 1][0]) / (K[i][0] - K[i - 1][0])); return K[K.length - 1][1]; };
/** height of the walkable / drivable public surface at (x, z) (top of sidewalks where they exist) */
export function surfY(x, z) {
  const C = cfg.CROSSING, R = cfg.R134, YS = R.y + 0.15, ax = Math.abs(x);
  if (z < C.z0) {                                            // slope side (world/north)
    const r = cfg.slopeY(z), sw = r + 0.15;
    if (ax <= 3.0) return r;
    if (x < -4.8 && z > -6.5 && z < -2.45) {                 // lane to the station
      const base = 0.2 + 0.012 * (-z - 2.45);
      return _lerp(sw, base, _sm(-4.8, -12, x));
    }
    if (x > 4.9 && z > -3.64 && z < -2.45) return 0.17 + 0.012 * (-z - 2.45);   // NE strip
    return sw;
  }
  if (z <= C.z1) return 0;                                   // crossing deck
  if (z < R.carriage[0]) {                                   // junction ramp / north strip (world/south)
    const ramp = -0.245 * Math.min(1, Math.max(0, (z - C.z1) / (R.carriage[0] - C.z1)));
    if (ax < 5.2) return ramp;
    if (ax < 6.2 && z > 2.4 && Math.hypot(ax - 6.2, z - 2.4) > 1.0) return ramp;
    return YS + 0.07 * Math.min(1, Math.max(0, (6.5 - ax) / 1.3));
  }
  if (z <= R.carriage[1]) return _pl(_R134K, z);
  if (z <= 12.15) return YS;
  if (z <= R.parapet[0]) return z < 13.4 ? _lerp(YS, YS + 0.006, (z - 12.15) / 1.25) : _lerp(YS + 0.006, YS + 0.012, (z - 13.4) / (R.parapet[0] - 13.4));
  return cfg.groundY(x, z);
}
/** ground height for props (same surface) */
export const groundAt = (x, z) => surfY(x, z);

export function surfNormal(x, z, out = new THREE.Vector3()) {
  const e = 0.06;
  const dydz = (surfY(x, z + e) - surfY(x, z - e)) / (2 * e);
  const dydx = (surfY(x + e, z) - surfY(x - e, z)) / (2 * e);
  // ignore curb steps (they are not part of a continuous surface)
  const sx = Math.abs(dydx) > 0.5 ? 0 : dydx, sz = Math.abs(dydz) > 0.5 ? 0 : dydz;
  return out.set(-sx, 1, -sz).normalize();
}

// ── vertex-colour masks: r = rust potential, g = grime potential, b = salt/chalk potential
export function setVC(g, fn) {
  const p = g.attributes.position, n = p.count, c = new Float32Array(n * 3), o = [0, 0, 0];
  for (let i = 0; i < n; i++) { const r = fn(p.getX(i), p.getY(i), p.getZ(i), o); if (r) { o[0] = r[0]; o[1] = r[1]; o[2] = r[2]; } c[3 * i] = o[0]; c[3 * i + 1] = o[1]; c[3 * i + 2] = o[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
export const vc = (g, r = 0.25, gr = 0.25, b = 0.3) => setVC(g, (x, y, z, o) => { o[0] = r; o[1] = gr; o[2] = b; });
/** height-based mask: rust & grime at the foot (y < foot), some at the top */
/** Straight cylinder (axis +Y) from yb to h with rings concentrated at the foot and the top,
 *  so per-vertex weathering masks (vcPost) resolve properly. */
export function ringCyl(r, h, { yb = -0.12, radial = 12, open = true } = {}) {
  const cand = [yb, 0, 0.06, 0.14, 0.25, 0.4, 0.6, h * 0.5, h - 0.25, h - 0.1, h - 0.03, h].filter((y) => y >= yb && y <= h).sort((a, b) => a - b);
  const ys = [];
  for (const y of cand) if (!ys.length || y - ys[ys.length - 1] > 0.025) ys.push(y);
  if (ys[ys.length - 1] !== h) ys[ys.length - 1] = h;
  const n = ys.length - 1, g = new THREE.CylinderGeometry(r, r, 1, radial, n, open), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = Math.round((0.5 - p.getY(i)) * n); p.setY(i, ys[n - k]); }
  p.needsUpdate = true; g.computeBoundingSphere();
  return g;
}
export const vcPost = (g, h, { foot = 0.25, top = 0.15, rust = 0.85, base = 0.2, chalk = 0.35 } = {}) => setVC(g, (x, y, z, o) => {
  const f = Math.max(0, 1 - y / foot), t = Math.max(0, 1 - (h - y) / top);
  o[0] = Math.min(1, base + rust * Math.max(f, t * 0.7)); o[1] = Math.min(1, 0.15 + f * 0.9); o[2] = chalk * (0.6 + 0.4 * hash3(x, y, z));
});
export const hash3 = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };

/**
 * Weathered paint / metal material.  Reads attribute('color') as masks (see setVC).
 *   base, rough, metal: the clean finish;  rust / chalk / grime: global strength multipliers.
 */
export function weathered(name, { base = 0xe6e4de, rough = 0.45, metal = 0, rust = 1, chalk = 0.6, grime = 1,
  rustA = 0x4a2412, rustB = 0x9b5226, chalkCol = 0xd7d6d0, scale = 1 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = name;
  const v = attribute('color', 'vec3');
  const p = positionWorld.mul(scale);
  const nBig = mx_fractal_noise_float(p.mul(2.3), 3, 2.0, 0.5, 1.0);
  const nFine = mx_noise_float(p.mul(31.0));
  const nStreak = mx_noise_float(p.mul(vec3(17.0, 1.3, 17.0)));
  const rustM = smoothstep(0.62, 0.86, v.x.mul(rust).add(nBig.mul(0.3)).add(nFine.mul(0.1)).add(nStreak.mul(0.14)));
  const chalkM = smoothstep(0.45, 0.9, v.z.mul(chalk).sub(nBig.mul(0.3)).add(nFine.mul(0.12))).mul(0.75);
  const grimeM = clamp(v.y.mul(grime).mul(0.55).add(nStreak.mul(0.1)).add(nBig.mul(0.08)), 0, 0.85);
  const baseC = color(base).mul(float(1).add(nFine.mul(0.035)).add(nBig.mul(0.03)));
  const rustC = mix(color(rustA), color(rustB), smoothstep(-0.4, 0.6, nFine.add(nBig.mul(0.6))));
  let c = mix(baseC, color(chalkCol), chalkM);
  c = mix(c, rustC, rustM);
  c = c.mul(float(1).sub(grimeM.mul(0.6)));
  m.colorNode = c;
  m.roughnessNode = clamp(mix(float(rough), float(0.93), max(rustM, chalkM)).add(grimeM.mul(0.25)), 0.04, 1);
  m.metalnessNode = mix(float(metal), float(0.05), max(rustM, chalkM.mul(0.8)));
  return m;
}

/** Plain vertex-coloured material (colour attribute = albedo, linear). */
export function vertexColored(name, { rough = 0.55, metal = 0, noise = 0.05 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = name;
  const v = attribute('color', 'vec3');
  const n = mx_noise_float(positionWorld.mul(23.0));
  m.colorNode = v.mul(float(1).add(n.mul(noise)));
  m.roughnessNode = float(rough).add(n.mul(0.08));
  m.metalness = metal;
  return m;
}
/** assign a uniform linear colour from an sRGB hex */
const _c = new THREE.Color();
export const vcolor = (g, hex) => { _c.set(hex); return setVC(g, (x, y, z, o) => { o[0] = _c.r; o[1] = _c.g; o[2] = _c.b; }); };
export const vcolorFn = (g, fn) => setVC(g, (x, y, z, o) => { _c.set(fn(x, y, z)); o[0] = _c.r; o[1] = _c.g; o[2] = _c.b; });

// ── canvas helpers ─────────────────────────────────────────────────────────
export function makeCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return { c, g: c.getContext('2d') };
}
export function canvasToTexture(c, { srgb = true, anisotropy = 8, mipmaps = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy; t.generateMipmaps = mipmaps;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** Sea-air weathering over a canvas region (sign faces, boards). */
export function weatherRegion(g, x, y, w, h, rnd, { fade = 0.1, fadeCol = '255,246,232', dirt = 0.5, rust = 0.4, streaks = 0.5, grain = 0.5, bolts = null } = {}) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  // UV fade toward chalky pale
  if (fade > 0) {
    const gr = g.createLinearGradient(x, y, x + w * 0.3, y + h);
    gr.addColorStop(0, `rgba(${fadeCol},${fade * 1.3})`); gr.addColorStop(1, `rgba(${fadeCol},${fade * 0.7})`);
    g.fillStyle = gr; g.fillRect(x, y, w, h);
  }
  // grime blotches (multiply)
  g.globalCompositeOperation = 'multiply';
  const s = Math.max(w, h);
  for (let i = 0; i < 26 * dirt; i++) {
    const cx = x + rnd() * w, cy = y + rnd() * h, r = s * (0.05 + rnd() * 0.25);
    const rg = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    const a = 0.05 + rnd() * 0.1;
    rg.addColorStop(0, `rgba(150,135,110,${a})`); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  }
  // rain streaks from the top edge
  for (let i = 0; i < 40 * streaks; i++) {
    const sx = x + rnd() * w, len = h * (0.15 + rnd() * 0.7), ww = 1 + rnd() * s * 0.012;
    const lg = g.createLinearGradient(sx, y, sx, y + len);
    lg.addColorStop(0, `rgba(120,105,85,${0.12 + rnd() * 0.15})`); lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg; g.fillRect(sx, y, ww, len);
  }
  // bottom edge dirt
  const bg = g.createLinearGradient(x, y + h * 0.75, x, y + h);
  bg.addColorStop(0, 'rgba(255,255,255,0)'); bg.addColorStop(1, `rgba(120,108,90,${0.25 * dirt})`);
  g.fillStyle = bg; g.fillRect(x, y + h * 0.75, w, h * 0.25);
  // rust at bolts / edges with run-down stains
  g.globalCompositeOperation = 'source-over';
  const spots = bolts || [];
  if (!bolts) for (let i = 0; i < 6 * rust; i++) spots.push([x + rnd() * w, y + (rnd() < 0.6 ? rnd() * h * 0.12 : rnd() * h)]);
  for (const [bx, by] of spots) {
    const r = s * (0.008 + rnd() * 0.018) * (0.6 + rust);
    const rg = g.createRadialGradient(bx, by, 0, bx, by, r * 2.2);
    rg.addColorStop(0, `rgba(92,48,20,${0.55 * rust + 0.2})`); rg.addColorStop(0.45, `rgba(130,70,30,${0.3 * rust})`); rg.addColorStop(1, 'rgba(130,70,30,0)');
    g.fillStyle = rg; g.beginPath(); g.arc(bx, by, r * 2.2, 0, Math.PI * 2); g.fill();
    const lg = g.createLinearGradient(bx, by, bx, by + r * 14);
    lg.addColorStop(0, `rgba(120,62,25,${0.35 * rust})`); lg.addColorStop(1, 'rgba(120,62,25,0)');
    g.fillStyle = lg; g.fillRect(bx - r * 0.5, by, r * (0.6 + rnd()), r * 14);
  }
  // grain
  for (let i = 0; i < w * h * 0.004 * grain; i++) {
    const l = rnd() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${l},${l},${l},${0.04 + rnd() * 0.06})`;
    g.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  g.restore();
}

/** Simple shelf packer for a canvas atlas. */
export class Atlas {
  constructor(w, h, bg = '#808080') {
    const { c, g } = makeCanvas(w, h);
    this.c = c; this.g = g; this.w = w; this.h = h; this.x = 0; this.y = 0; this.rowH = 0; this.cells = {};
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
  }
  add(name, w, h, draw, pad = 4) {
    if (this.x + w + pad > this.w) { this.x = 0; this.y += this.rowH + pad; this.rowH = 0; }
    if (this.y + h > this.h) throw new Error('atlas full: ' + name);
    const x = this.x, y = this.y;
    this.g.save(); draw(this.g, x, y, w, h); this.g.restore();
    this.cells[name] = { x, y, w, h, u0: x / this.w, u1: (x + w) / this.w, v0: 1 - (y + h) / this.h, v1: 1 - y / this.h };
    this.x += w + pad; this.rowH = Math.max(this.rowH, h);
    return this.cells[name];
  }
  texture(opts) { return canvasToTexture(this.c, opts); }
}

// ── 2D shapes (normalised to a unit box, centred) ────────────────────────────
export function roundedPoly(pts, r, seg = 5) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
    const d0 = [p0[0] - p1[0], p0[1] - p1[1]], d2 = [p2[0] - p1[0], p2[1] - p1[1]];
    const l0 = Math.hypot(...d0), l2 = Math.hypot(...d2);
    const rr = Math.min(r, l0 * 0.45, l2 * 0.45);
    const a = [p1[0] + d0[0] / l0 * rr, p1[1] + d0[1] / l0 * rr], b = [p1[0] + d2[0] / l2 * rr, p1[1] + d2[1] / l2 * rr];
    for (let k = 0; k <= seg; k++) {
      const t = k / seg, u = 1 - t;          // quadratic Bézier a → p1 → b
      out.push([u * u * a[0] + 2 * u * t * p1[0] + t * t * b[0], u * u * a[1] + 2 * u * t * p1[1] + t * t * b[1]]);
    }
  }
  return out;
}
export const circlePts = (r = 0.5, n = 40) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * Math.PI * 2) * r, Math.sin(i / n * Math.PI * 2) * r]);
export const SHAPES = {
  triDown: () => roundedPoly([[-0.5, 0.433], [0, -0.433], [0.5, 0.433]], 0.04),
  triUpPent: () => roundedPoly([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.05], [0, 0.5], [-0.5, 0.05]], 0.03),
  square: () => roundedPoly([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], 0.03),
  diamond: () => roundedPoly([[0, -0.5], [0.5, 0], [0, 0.5], [-0.5, 0]], 0.035),
  circle: () => circlePts(0.5, 44),
  shield: () => roundedPoly([[-0.5, 0.5], [-0.5, -0.12], [0, -0.5], [0.5, -0.12], [0.5, 0.5]], 0.03),
  rect: (ax = 1, ay = 1, r = 0.02) => roundedPoly([[-ax / 2, -ay / 2], [ax / 2, -ay / 2], [ax / 2, ay / 2], [-ax / 2, ay / 2]], r)
};
/** canvas path for normalised points inside a cell (unit box → cell rect) */
export function pathPts(g, pts, x, y, w, h, inset = 0) {
  g.beginPath();
  pts.forEach(([u, v], i) => {
    const px = x + (0.5 + u * (1 - inset)) * w, py = y + (0.5 - v * (1 - inset)) * h;
    if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
  });
  g.closePath();
}
/** ShapeGeometry from normalised points, scaled to sx × sy metres, uv → atlas cell. Faces +Z. */
export function shapeGeo(pts, sx, sy, cell) {
  const shape = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
  const g = new THREE.ShapeGeometry(shape);
  const p = g.attributes.position, uvA = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getY(i);
    if (cell) uvA.setXY(i, cell.u0 + (u + 0.5) * (cell.u1 - cell.u0), cell.v0 + (v + 0.5) * (cell.v1 - cell.v0));
    p.setXY(i, u * sx, v * sy);
  }
  g.computeVertexNormals();
  return g;
}
/** flat quad facing +Z, w × h, uv → cell */
export function quadGeo(w, h, cell) {
  const g = new THREE.PlaneGeometry(w, h);
  if (cell) {
    const uvA = g.attributes.uv;
    for (let i = 0; i < uvA.count; i++) uvA.setXY(i, cell.u0 + uvA.getX(i) * (cell.u1 - cell.u0), cell.v0 + uvA.getY(i) * (cell.v1 - cell.v0));
  }
  return g;
}

/** periodic value-noise fbm field (tileable), returns Float32Array N*N in [0,1] (histogram-equalised) */
export function tileNoise(N, periods, weights, rnd, equalise = true) {
  const out = new Float32Array(N * N);
  for (let o = 0; o < periods.length; o++) {
    const P = periods[o], w = weights[o], lat = new Float32Array(P * P);
    for (let i = 0; i < P * P; i++) lat[i] = rnd();
    const k = P / N;
    for (let y = 0; y < N; y++) {
      const v = y * k, y0 = Math.floor(v), fy = v - y0, sy = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % P;
      for (let x = 0; x < N; x++) {
        const u = x * k, x0 = Math.floor(u), fx = u - x0, sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % P;
        const a = lat[y0 * P + x0], b = lat[y0 * P + x1], c = lat[y1 * P + x0], d = lat[y1 * P + x1];
        out[y * N + x] += w * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
  }
  if (equalise) {
    const idx = new Uint32Array(N * N); for (let i = 0; i < idx.length; i++) idx[i] = i;
    const vals = out.slice();
    idx.sort((a, b) => vals[a] - vals[b]);
    for (let r = 0; r < idx.length; r++) out[idx[r]] = r / (idx.length - 1);
  }
  return out;
}
