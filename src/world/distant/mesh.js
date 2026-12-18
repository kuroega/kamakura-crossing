// ─────────────────────────────────────────────────────────────────────────────
//  Geometry toolkit for the distant-geography package:
//  vertex accumulator (position/normal/rgba/sv/tx/bm), boxes, gable houses,
//  cylinders, prisms, swept ribbons, height rasters → meshes, viewer-centred
//  polar meshes with distance compression + Earth curvature ("far warp"),
//  baked terrain/building sun visibility, instanced tree crowns, sea patches.
//  Attributes: color = rgba (a = roughness), sv = sun visibility (0..1),
//              tx = extra optical depth (real − placed distance), bm = window mask.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';

export const SEA = -10;
export const EYE = { x: 0, y: 1.6, z: 10 };        // reference eye for far placement / haze
export const R_EARTH = 6371000;
export const CB = Math.cos(5 * Math.PI / 180), SB = Math.sin(5 * Math.PI / 180);

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3] ?? 0.9, b[3] ?? 0.9, t)];
export const mulc = (a, s) => [a[0] * s, a[1] * s, a[2] * s, a[3] ?? 0.9];

/** bearing (deg, clockwise from true north) → unit world direction [dx, dz] */
export function bearingDir(b) { const a = (b - 185) * Math.PI / 180; return [-Math.sin(a), Math.cos(a)]; }
/** real east/north metres → world [x, z] (world is rotated 5° against true north) */
export function enu(e, n) { return [e * CB - n * SB, -e * SB - n * CB]; }

// ── far placement: angular size preserved, distance compressed, curvature drop ──
const D0 = 16000, DSPAN = 8000, DK = 26000;
export function placeDist(d) { return d <= D0 ? d : D0 + DSPAN * (1 - Math.exp(-(d - D0) / DK)); }
/** real world (x, z) + height above sea → placed position (o.x, o.y, o.z) + bookkeeping */
export function farPlace(xr, zr, hASL, o = {}) {
  const dx = xr - EYE.x, dz = zr - EYE.z;
  const d = Math.max(1, Math.hypot(dx, dz));
  const dp = placeDist(d), s = dp / d;
  const yReal = SEA + hASL - (d > 3000 ? (d * d - 9e6) / (2 * R_EARTH) : 0);   // curvature drop (≈0 near the regions)
  o.x = EYE.x + dx * s; o.z = EYE.z + dz * s; o.y = EYE.y + (yReal - EYE.y) * s;
  o.d = d; o.dp = dp; o.s = s; o.yReal = yReal;
  return o;
}
function layerTau(camY, endY, dist, H, sigma) {
  const a = Math.exp(-(camY - SEA) / H), b = Math.exp(-(endY - SEA) / H), dy = endY - camY;
  const avg = Math.abs(dy) > 0.01 ? (a - b) * H / dy : a;
  return avg * sigma * dist;
}
/** optical depth of the lead's aerial-perspective model (core/post.js) */
export function tauPost(camY, endY, dist) { return layerTau(camY, endY, dist, 380, 0.000085) + layerTau(camY, endY, dist, 28, 0.00032); }
/** haze the real distance would add on top of what the post applies at the placed distance */
export function tauExtra(o) {
  const tr = tauPost(EYE.y, Math.max(o.yReal, SEA), o.d);
  const tp = tauPost(EYE.y, Math.max(o.y, SEA), o.dp);
  return Math.max(0, tr - tp);
}

// ── polylines / polygons (flat arrays [x0, z0, x1, z1, …]) ───────────────────
/** signed distance to an open polyline, positive on the LEFT of travel (= north when travelling west) */
export function polySigned(pts, x, z) {
  let best = Infinity, side = 1;
  const last = pts.length - 4;
  for (let i = 0; i <= last; i += 2) {
    const ax = pts[i], az = pts[i + 1], vx = pts[i + 2] - ax, vz = pts[i + 3] - az;
    const wx = x - ax, wz = z - az;
    let t = (wx * vx + wz * vz) / (vx * vx + vz * vz);
    if (i > 0 && t < 0) t = 0;
    if (i < last && t > 1) t = 1;
    const dx = wx - t * vx, dz = wz - t * vz, d2 = dx * dx + dz * dz;
    if (d2 < best) { best = d2; side = vx * wz - vz * wx; }
  }
  return side >= 0 ? Math.sqrt(best) : -Math.sqrt(best);
}
/** direction angle (atan2(dz, dx)) of the polyline segment nearest to (x, z) */
export function polyAngle(pts, x, z) {
  let best = Infinity, ang = 0;
  for (let i = 0; i <= pts.length - 4; i += 2) {
    const ax = pts[i], az = pts[i + 1], vx = pts[i + 2] - ax, vz = pts[i + 3] - az;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1);
    const dx = x - ax - t * vx, dz = z - az - t * vz, d2 = dx * dx + dz * dz;
    if (d2 < best) { best = d2; ang = Math.atan2(vz, vx); }
  }
  return ang;
}
/** closed polygon helper: sdf(x, z) positive inside, with bbox early-out */
export function makePoly(pts) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); z0 = Math.min(z0, pts[i + 1]); z1 = Math.max(z1, pts[i + 1]); }
  const n = pts.length;
  function inside(x, z) {
    let c = false;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
      const ax = pts[j], az = pts[j + 1], bx = pts[i], bz = pts[i + 1];
      if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c;
    }
    return c;
  }
  function sdf(x, z, far = 1e9) {
    const ox = Math.max(x0 - x, 0, x - x1), oz = Math.max(z0 - z, 0, z - z1);
    if (ox > far || oz > far) return -Math.hypot(ox, oz);
    let best = Infinity;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
      const ax = pts[j], az = pts[j + 1], vx = pts[i] - ax, vz = pts[i + 1] - az;
      const wx = x - ax, wz = z - az;
      const t = clamp((wx * vx + wz * vz) / (vx * vx + vz * vz), 0, 1);
      const dx = wx - t * vx, dz = wz - t * vz, d2 = dx * dx + dz * dz;
      if (d2 < best) best = d2;
    }
    const d = Math.sqrt(best);
    return inside(x, z) ? d : -d;
  }
  return { pts, bbox: [x0, z0, x1, z1], inside, sdf };
}
/** resample a polyline at roughly `ds` spacing → [{x, z, tx, tz}] with smoothed tangents */
export function resample(pts, ds) {
  const out = [];
  for (let i = 0; i <= pts.length - 4; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / ds));
    for (let k = 0; k < n; k++) out.push({ x: lerp(ax, bx, k / n), z: lerp(az, bz, k / n) });
  }
  out.push({ x: pts[pts.length - 2], z: pts[pts.length - 1] });
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    out[i].tx = (b.x - a.x) / l; out[i].tz = (b.z - a.z) / l;
  }
  return out;
}

// ── vertex accumulator ───────────────────────────────────────────────────────
export class Geo {
  constructor() { this.P = []; this.N = []; this.C = []; this.S = []; this.T = []; this.B = []; this.I = []; this.n = 0; }
  v(x, y, z, nx, ny, nz, c, bm = 0, tx = 0) {
    this.P.push(x, y, z); this.N.push(nx, ny, nz); this.C.push(c[0], c[1], c[2], c[3] ?? 0.9);
    this.S.push(1); this.T.push(tx); this.B.push(bm);
    return this.n++;
  }
  tri(a, b, c) { this.I.push(a, b, c); }
  /** planar polygon (convex, ordered); `out` = desired normal direction (flips winding if needed) */
  face(pts, c, bm = 0, out = null) {
    const p0 = pts[0], p1 = pts[1], p2 = pts[2];
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (out && nx * out[0] + ny * out[1] + nz * out[2] < 0) { pts = pts.slice().reverse(); nx = -nx; ny = -ny; nz = -nz; }
    const base = this.n;
    for (const p of pts) this.v(p[0], p[1], p[2], nx, ny, nz, c, bm);
    for (let k = 1; k < pts.length - 1; k++) this.tri(base, base + k, base + k + 1);
  }
  get tris() { return this.I.length / 3; }
  toMesh(material, name, receiveShadow = true) {
    if (!this.I.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.P), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.N), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.C), 4));
    g.setAttribute('sv', new THREE.BufferAttribute(new Float32Array(this.S), 1));
    g.setAttribute('tx', new THREE.BufferAttribute(new Float32Array(this.T), 1));
    g.setAttribute('bm', new THREE.BufferAttribute(new Float32Array(this.B), 1));
    g.setIndex(new THREE.BufferAttribute(this.n > 65535 ? new Uint32Array(this.I) : new Uint16Array(this.I), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new THREE.Mesh(g, material);
    m.name = name; m.castShadow = false; m.receiveShadow = receiveShadow;
    return m;
  }
}

// ── primitives ───────────────────────────────────────────────────────────────
function rotP(cx, cz, c, s) { return (lx, lz) => [cx + lx * c + lz * s, cz - lx * s + lz * c]; }

/** box: footprint w × d centred (cx, cz), rotated `rot` about Y, from y0 to y1 (no bottom) */
export function addBox(g, cx, cz, y0, y1, w, d, rot, wall, roof, bm = 1, sides = 4) {
  const P = rotP(cx, cz, Math.cos(rot), Math.sin(rot));
  const hw = w / 2, hd = d / 2;
  const q = [P(-hw, -hd), P(hw, -hd), P(hw, hd), P(-hw, hd)];
  for (let k = 0; k < sides; k++) {
    const a = q[k], b = q[(k + 1) % 4];
    g.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], wall, bm,
      [(a[0] + b[0]) / 2 - cx, 0, (a[1] + b[1]) / 2 - cz]);
  }
  if (roof) g.face(q.map((p) => [p[0], y1, p[1]]), roof, 0, [0, 1, 0]);
}
/** house with a gable roof; ridge along the local x axis (w) */
export function addGable(g, cx, cz, y0, ye, yr, w, d, rot, wall, roof, bm = 1) {
  const c = Math.cos(rot), s = Math.sin(rot), P = rotP(cx, cz, c, s);
  const hw = w / 2, hd = d / 2, o = 0.45;
  const q = [P(-hw, -hd), P(hw, -hd), P(hw, hd), P(-hw, hd)];
  for (let k = 0; k < 4; k++) {
    const a = q[k], b = q[(k + 1) % 4];
    g.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], ye, b[1]], [a[0], ye, a[1]]], wall, bm,
      [(a[0] + b[0]) / 2 - cx, 0, (a[1] + b[1]) / 2 - cz]);
  }
  const r0 = P(-hw - o, 0), r1 = P(hw + o, 0);
  for (const sz of [-1, 1]) {
    const e0 = P(-hw - o, sz * (hd + o)), e1 = P(hw + o, sz * (hd + o));
    const mid = P(0, sz * hd * 0.5);
    g.face([[e0[0], ye - 0.2, e0[1]], [e1[0], ye - 0.2, e1[1]], [r1[0], yr, r1[1]], [r0[0], yr, r0[1]]], roof, 0,
      [mid[0] - cx, 1.2, mid[1] - cz]);
  }
  for (const sx of [-1, 1]) {
    const a = P(sx * hw, -hd), b = P(sx * hw, hd), t = P(sx * hw, 0);
    g.face([[a[0], ye, a[1]], [b[0], ye, b[1]], [t[0], yr, t[1]]], wall, 0, [t[0] - cx, 0, t[1] - cz]);
  }
}
/** (truncated) cone / cylinder with smooth sides and optional cap */
export function addCyl(g, x, z, y0, y1, r0, r1, seg, col, cap = true, bm = 0) {
  const base = g.n, slope = (r0 - r1) / Math.max(1e-3, y1 - y0);
  for (let k = 0; k <= seg; k++) {
    const a = (k / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const l = Math.hypot(1, slope);
    g.v(x + ca * r0, y0, z + sa * r0, ca / l, slope / l, sa / l, col, bm);
    g.v(x + ca * r1, y1, z + sa * r1, ca / l, slope / l, sa / l, col, bm);
  }
  for (let k = 0; k < seg; k++) { const a = base + k * 2; g.tri(a, a + 1, a + 3); g.tri(a, a + 3, a + 2); }
  fixWinding(g, g.I.length - seg * 6, g.I.length);     // ensure outward winding
  if (cap && r1 > 0.01) {
    const pts = [];
    for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; pts.push([x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1]); }
    g.face(pts, col, 0, [0, 1, 0]);
  }
}
/** flip triangles in [i0, i1) if the first one faces against its vertex normal */
function fixWinding(g, i0, i1) {
  const I = g.I, P = g.P, N = g.N;
  const a = I[i0], b = I[i0 + 1], c = I[i0 + 2];
  const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2];
  const vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * N[3 * a] + ny * N[3 * a + 1] + nz * N[3 * a + 2] < 0) for (let i = i0; i < i1; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
}
/** vertical prism over a polygon ([[x, z], …]), sides from y0 to y1, flat top */
export function addPrism(g, poly, y0, y1, top, side) {
  const contour = poly.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const base = g.n;
  for (const [x, z] of poly) g.v(x, y1, z, 0, 1, 0, top);
  for (const [a, b, c] of tris) {
    const ux = poly[b][0] - poly[a][0], uz = poly[b][1] - poly[a][1], vx = poly[c][0] - poly[a][0], vz = poly[c][1] - poly[a][1];
    if (uz * vx - ux * vz > 0) g.tri(base + a, base + b, base + c); else g.tri(base + a, base + c, base + b);
  }
  const flat = poly.flat(), pg = makePoly(flat);
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k], b = poly[(k + 1) % poly.length];
    let nx = b[1] - a[1], nz = -(b[0] - a[0]);
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    if (pg.inside((a[0] + b[0]) / 2 + nx * 0.05, (a[1] + b[1]) / 2 + nz * 0.05)) { nx = -nx; nz = -nz; }
    g.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], side, 0, [nx, 0, nz]);
  }
}
/** sweep a cross-section [[r, y], …] (r = offset to the LEFT of travel) along a resampled path */
export function addRibbon(g, path, section, col, yAt = null) {
  const K = section.length;
  for (let s = 0; s < K - 1; s++) {
    const [ra, ya] = section[s], [rb, yb] = section[s + 1];
    let cr = -(yb - ya), cy = rb - ra; const l = Math.hypot(cr, cy) || 1; cr /= l; cy /= l;
    const base = g.n;
    for (const p of path) {
      const lx = -p.tz, lz = p.tx, dy = yAt ? yAt(p) : 0;
      const nx = lx * cr, nz = lz * cr;
      g.v(p.x + lx * ra, ya + dy, p.z + lz * ra, nx, cy, nz, col);
      g.v(p.x + lx * rb, yb + dy, p.z + lz * rb, nx, cy, nz, col);
    }
    const i0 = g.I.length;
    for (let i = 0; i < path.length - 1; i++) { const a = base + i * 2; g.tri(a, a + 1, a + 3); g.tri(a, a + 3, a + 2); }
    fixWinding(g, i0, g.I.length);
  }
}

// ── height rasters ───────────────────────────────────────────────────────────
export class Raster {
  constructor(x0, z0, x1, z1, cell) {
    this.x0 = x0; this.z0 = z0; this.cell = cell;
    this.nx = Math.round((x1 - x0) / cell) + 1; this.nz = Math.round((z1 - z0) / cell) + 1;
    this.h = new Float32Array(this.nx * this.nz);
  }
  fill(fn) {
    let k = 0;
    for (let j = 0; j < this.nz; j++) { const z = this.z0 + j * this.cell; for (let i = 0; i < this.nx; i++) this.h[k++] = fn(this.x0 + i * this.cell, z, i, j); }
    return this;
  }
  copy() { const r = Object.create(Raster.prototype); Object.assign(r, this); r.h = this.h.slice(); return r; }
  idx(x, z) { return clamp(Math.round((z - this.z0) / this.cell), 0, this.nz - 1) * this.nx + clamp(Math.round((x - this.x0) / this.cell), 0, this.nx - 1); }
  get(i, j) { i = i < 0 ? 0 : i >= this.nx ? this.nx - 1 : i; j = j < 0 ? 0 : j >= this.nz ? this.nz - 1 : j; return this.h[j * this.nx + i]; }
  sample(x, z) {
    const fx = (x - this.x0) / this.cell, fz = (z - this.z0) / this.cell;
    if (fx < 0 || fz < 0 || fx > this.nx - 1 || fz > this.nz - 1) return -1e4;
    const i = Math.min(this.nx - 2, fx | 0), j = Math.min(this.nz - 2, fz | 0), u = fx - i, v = fz - j;
    const k = j * this.nx + i, h = this.h;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + this.nx] * (1 - u) + h[k + this.nx + 1] * u) * v;
  }
  /** raise cells inside a test function within a bbox to `top` */
  stamp(x0, z0, x1, z1, test, top) {
    const i0 = Math.max(0, Math.floor((x0 - this.x0) / this.cell)), i1 = Math.min(this.nx - 1, Math.ceil((x1 - this.x0) / this.cell));
    const j0 = Math.max(0, Math.floor((z0 - this.z0) / this.cell)), j1 = Math.min(this.nz - 1, Math.ceil((z1 - this.z0) / this.cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = this.x0 + i * this.cell, z = this.z0 + j * this.cell, k = j * this.nx + i;
      if (this.h[k] < top && test(x, z)) this.h[k] = top;
    }
  }
  stampRect(cx, cz, w, d, rot, top) {
    const c = Math.cos(rot), s = Math.sin(rot), r = Math.hypot(w, d) / 2 + this.cell * 0.5;
    const hw = w / 2 + this.cell * 0.35, hd = d / 2 + this.cell * 0.35;
    this.stamp(cx - r, cz - r, cx + r, cz + r, (x, z) => {
      const dx = x - cx, dz = z - cz, lx = dx * c - dz * s, lz = dx * s + dz * c;
      return Math.abs(lx) <= hw && Math.abs(lz) <= hd;
    }, top);
  }
  stampPoly(poly, top) {
    const pg = makePoly(poly.flat()); const [x0, z0, x1, z1] = pg.bbox;
    this.stamp(x0, z0, x1, z1, pg.inside, top);
  }
}

/** heightfield mesh from raster nodes every `step` cells */
export function rasterMesh(g, R, { step = 2, skipBelow = SEA - 2.5, color, keep = null }) {
  const nx = Math.floor((R.nx - 1) / step), nz = Math.floor((R.nz - 1) / step);
  const W = nx + 1, map = new Int32Array(W * (nz + 1)).fill(-1), cells = [];
  const H = (ci, cj) => R.h[(cj * step) * R.nx + ci * step];
  for (let cj = 0; cj < nz; cj++) for (let ci = 0; ci < nx; ci++) {
    const ha = H(ci, cj), hb = H(ci + 1, cj), hc = H(ci + 1, cj + 1), hd = H(ci, cj + 1);
    if (Math.max(ha, hb, hc, hd) < skipBelow) continue;
    if (keep && !keep(R.x0 + (ci + 0.5) * step * R.cell, R.z0 + (cj + 0.5) * step * R.cell)) continue;
    cells.push(ci, cj);
    map[cj * W + ci] = map[cj * W + ci + 1] = map[(cj + 1) * W + ci + 1] = map[(cj + 1) * W + ci] = 0;
  }
  const d2 = 2 * step * R.cell;
  for (let cj = 0; cj <= nz; cj++) for (let ci = 0; ci <= nx; ci++) {
    const k = cj * W + ci; if (map[k] < 0) continue;
    const i = ci * step, j = cj * step;
    const y = R.h[j * R.nx + i], x = R.x0 + i * R.cell, z = R.z0 + j * R.cell;
    const gx = (R.get(i + step, j) - R.get(i - step, j)) / d2, gz = (R.get(i, j + step) - R.get(i, j - step)) / d2;
    const l = Math.hypot(gx, 1, gz), nX = -gx / l, nY = 1 / l, nZ = -gz / l;
    map[k] = g.v(x, y, z, nX, nY, nZ, color(x, z, y, nY, nX, nZ));
  }
  for (let q = 0; q < cells.length; q += 2) {
    const ci = cells[q], cj = cells[q + 1];
    const a = map[cj * W + ci], b = map[cj * W + ci + 1], c = map[(cj + 1) * W + ci + 1], d = map[(cj + 1) * W + ci];
    if (Math.abs(H(ci, cj) - H(ci + 1, cj + 1)) <= Math.abs(H(ci + 1, cj) - H(ci, cj + 1))) { g.tri(a, d, c); g.tri(a, c, b); }
    else { g.tri(a, d, b); g.tri(b, d, c); }
  }
}

/**
 * Viewer-centred polar terrain: columns = bearings, rows = real distances.
 * h(xr, zr, b, d) → height above sea (m); vertices are far-placed; normals from real geometry.
 */
export function polarMesh(g, { b0, b1, nb, K, rows, h, color, skipBelow = -25 }) {
  const C = nb + 1, Rw = K + 1, n = C * Rw;
  const X = new Float64Array(n), Z = new Float64Array(n), Hh = new Float64Array(n);
  for (let i = 0; i < C; i++) {
    const b = b0 + (b1 - b0) * i / nb, [dx, dz] = bearingDir(b), ds = rows(b);
    for (let k = 0; k < Rw; k++) {
      const d = ds[k], xr = EYE.x + dx * d, zr = EYE.z + dz * d, q = i * Rw + k;
      X[q] = xr; Z[q] = zr; Hh[q] = h(xr, zr, b, d);
    }
  }
  const map = new Int32Array(n).fill(-1), cells = [];
  for (let i = 0; i < C - 1; i++) for (let k = 0; k < Rw - 1; k++) {
    const q = i * Rw + k;
    if (Math.max(Hh[q], Hh[q + 1], Hh[q + Rw], Hh[q + Rw + 1]) < skipBelow) continue;
    cells.push(q); map[q] = map[q + 1] = map[q + Rw] = map[q + Rw + 1] = 0;
  }
  const o = {};
  for (let i = 0; i < C; i++) for (let k = 0; k < Rw; k++) {
    const q = i * Rw + k; if (map[q] < 0) continue;
    const qa = Math.max(0, i - 1) * Rw + k, qb = Math.min(C - 1, i + 1) * Rw + k;
    const qc = i * Rw + Math.max(0, k - 1), qd = i * Rw + Math.min(Rw - 1, k + 1);
    const ax = X[qb] - X[qa], ay = Hh[qb] - Hh[qa], az = Z[qb] - Z[qa];
    const bx = X[qd] - X[qc], by = Hh[qd] - Hh[qc], bz = Z[qd] - Z[qc];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    farPlace(X[q], Z[q], Hh[q], o);
    map[q] = g.v(o.x, o.y, o.z, nx, ny, nz, color(Hh[q], ny, X[q], Z[q], o.d, nx, nz), 0, tauExtra(o));
  }
  const i0 = g.I.length;
  for (const q of cells) { const a = map[q], b = map[q + Rw], c = map[q + Rw + 1], d = map[q + 1]; g.tri(a, d, c); g.tri(a, c, b); }
  // orient upward (check a triangle whose vertices are not degenerate)
  if (g.I.length > i0) {
    const I = g.I, P = g.P;
    let ny = 0;
    for (let t = i0; t < Math.min(g.I.length, i0 + 600) && Math.abs(ny) < 1e-6; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const ux = P[3 * b] - P[3 * a], uz = P[3 * b + 2] - P[3 * a + 2], vx = P[3 * c] - P[3 * a], vz = P[3 * c + 2] - P[3 * a + 2];
      ny = uz * vx - ux * vz;
    }
    if (ny < 0) for (let t = i0; t < g.I.length; t += 3) { const s = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = s; }
  }
}

// ── baked sun visibility (terrain + buildings shadowing, soft) ───────────────
export function sunVis(B, x, y, z, ux, uz, tanE, maxDist) {
  let m = 1e9, t = B.cell * 0.7;
  while (t < maxDist) {
    const hb = B.sample(x + ux * t, z + uz * t);
    const mm = (y + t * tanE - hb) / t;
    if (mm < m) { m = mm; if (m < -0.025) break; }
    t += Math.max(B.cell * 0.7, t * 0.035);
  }
  return smooth(-0.012, 0.012, m);
}
/** fill g.S for vertices [from, g.n) by marching toward the sun through blocker raster B (same frame as g) */
export function bakeSun(g, B, sun, from = 0, maxDist = 750) {
  const hl = Math.hypot(sun.x, sun.z), ux = sun.x / hl, uz = sun.z / hl, tanE = sun.y / hl;
  for (let i = from; i < g.n; i++) {
    const nx = g.N[3 * i], ny = g.N[3 * i + 1], nz = g.N[3 * i + 2];
    if (nx * sun.x + ny * sun.y + nz * sun.z < -0.03) continue;
    g.S[i] = sunVis(B, g.P[3 * i] + nx * 0.6, g.P[3 * i + 1] + ny * 0.6 + 0.25, g.P[3 * i + 2] + nz * 0.6, ux, uz, tanE, maxDist);
  }
}

// ── instanced tree crowns ────────────────────────────────────────────────────
let _crownGeo = null;
/** 6-sided dome crown (12 tris) with rounded (spherical) shading normals */
function crownGeometry() {
  if (_crownGeo) return _crownGeo;
  const pos = [0, 1, 0], nor = [0, 1, 0];
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2, r = 0.92 + 0.16 * ((k * 5) % 3) / 2, y = 0.36 + 0.08 * (k % 2);
    pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
    const l = Math.hypot(Math.cos(a), 0.55, Math.sin(a)); nor.push(Math.cos(a) / l, 0.55 / l, Math.sin(a) / l);
  }
  pos.push(0, 0.02, 0); nor.push(0, -1, 0);
  const idx = [];
  for (let k = 0; k < 6; k++) { const a = 1 + k, b = 1 + (k + 1) % 6; idx.push(0, b, a, 7, a, b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  _crownGeo = g;
  return g;
}
/** list: [{x, y, z, r, h, rot, c:[r,g,b], sv}] (in the parent group's frame) */
export function crownMesh(material, list, name) {
  if (!list.length) return null;
  const geo = crownGeometry().clone();
  const im = new THREE.InstancedMesh(geo, material, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler(), col = new THREE.Color();
  const sv = new Float32Array(list.length);
  list.forEach((t, i) => {
    p.set(t.x, t.y, t.z); q.setFromEuler(e.set(0, t.rot || 0, 0)); s.set(t.r, t.h, t.r * (t.sz || 1));
    m.compose(p, q, s); im.setMatrixAt(i, m);
    col.setRGB(t.c[0], t.c[1], t.c[2]); im.setColorAt(i, col);
    sv[i] = t.sv ?? 1;
  });
  geo.setAttribute('isv', new THREE.InstancedBufferAttribute(sv, 1));
  im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
  im.computeBoundingSphere();
  im.name = name; im.castShadow = false; im.receiveShadow = true;
  return im;
}

/** flat water surface patches (polygons [[x, z], …]) slightly below sea level */
export function seaPatch(material, polys, name) {
  const g = new Geo();
  for (const poly of polys) addPrism(g, poly, SEA - 0.06, SEA - 0.05, [0, 0, 0, 0.1], [0, 0, 0, 0.1]);
  // keep only the top faces (sides are 1 cm tall and harmless)
  return g.toMesh(material, name, false);
}
