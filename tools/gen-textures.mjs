#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
//  Procedural, tileable PBR texture generator (pure JS, deterministic).
//
//    node tools/gen-textures.mjs                 # all sets
//    node tools/gen-textures.mjs asphalt sand    # selected sets
//    node tools/gen-textures.mjs --preview DIR   # also write lit preview sheets to DIR
//
//  Output (ROOT/textures):  <name>_albedo.jpg  sRGB base colour
//                           <name>_normal.jpg  tangent-space normal, OpenGL convention (+G = up / +v)
//                           <name>_orm.jpg     R = ambient occlusion, G = roughness, B = metalness
//  Every map is seamless (periodic noise / wrap-around ops). Physical tile sizes are listed in
//  SETS below and mirrored in src/materials.js. All colours are authored in LINEAR reflectance and
//  encoded to sRGB on output, so albedo values stay physically plausible.
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'textures');

// ═════════════════════════════ math / hashing ═══════════════════════════════
const TAU = Math.PI * 2;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrapi = (i, n) => ((i % n) + n) % n;

function h01(x, y, s) {
  let h = Math.imul(x | 0, 0x8da6b343) ^ Math.imul(y | 0, 0xd8163841) ^ Math.imul((s | 0) + 0x51ed27, 0xcb1ab31f);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function RNG(seed) {
  let a = (seed * 2654435761) >>> 0;
  const r = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.int = (lo, hi) => lo + Math.floor((hi - lo + 1) * r());
  r.gauss = () => { let s = 0; for (let i = 0; i < 4; i++) s += r(); return (s - 2) * 1.732; };
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  return r;
}

// ═════════════════════════════ periodic noise ═══════════════════════════════
// Gradient (Perlin) noise with integer periods px, py over the unit tile. at(u,v) ≈ [-1,1].
class Perlin {
  constructor(px, py, seed) {
    this.px = px; this.py = py;
    const n = px * py;
    this.gx = new Float32Array(n); this.gy = new Float32Array(n);
    for (let j = 0; j < py; j++) for (let i = 0; i < px; i++) {
      const a = h01(i, j, seed) * TAU;
      this.gx[j * px + i] = Math.cos(a); this.gy[j * px + i] = Math.sin(a);
    }
  }
  at(u, v) {
    const px = this.px, py = this.py, gx = this.gx, gy = this.gy;
    const x = u * px, y = v * py;
    let xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    xi %= px; if (xi < 0) xi += px;
    yi %= py; if (yi < 0) yi += py;
    const x1 = xi + 1 === px ? 0 : xi + 1, y1 = yi + 1 === py ? 0 : yi + 1;
    const r0 = yi * px, r1 = y1 * px;
    const n00 = gx[r0 + xi] * fx + gy[r0 + xi] * fy;
    const n10 = gx[r0 + x1] * (fx - 1) + gy[r0 + x1] * fy;
    const n01 = gx[r1 + xi] * fx + gy[r1 + xi] * (fy - 1);
    const n11 = gx[r1 + x1] * (fx - 1) + gy[r1 + x1] * (fy - 1);
    const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = n00 + (n10 - n00) * sx, b = n01 + (n11 - n01) * sx;
    return (a + (b - a) * sy) * 1.5;
  }
}
// fBm of periodic Perlin octaves. period: number | [px, py] (integers). lacunarity is 2 (keeps periodicity).
class Fbm {
  constructor({ period = 4, octaves = 5, gain = 0.5, seed = 1, lac = 2 }) {
    const [px, py] = Array.isArray(period) ? period : [period, period];
    this.oct = []; this.amp = [];
    let a = 1, sum = 0;
    for (let o = 0; o < octaves; o++) {
      const m = Math.pow(lac, o);
      this.oct.push(new Perlin(Math.max(1, Math.round(px * m)), Math.max(1, Math.round(py * m)), seed * 7919 + o * 131));
      this.amp.push(a); sum += a; a *= gain;
    }
    this.norm = 1 / Math.sqrt(this.amp.reduce((s, x) => s + x * x, 0)) * 0.55;
    this.n = octaves;
  }
  at(u, v) {
    let s = 0;
    for (let o = 0; o < this.n; o++) s += this.oct[o].at(u, v) * this.amp[o];
    return s * this.norm;          // roughly unit std ≈ 0.35, range ≈ [-1, 1]
  }
}
// ridged variant (sharp crests), 0..1
function ridged(f, u, v) { return 1 - Math.abs(f.at(u, v)); }

// ═════════════════════════════ field helpers ════════════════════════════════
const F = (N, v = 0) => new Float32Array(N * N).fill(v);
function fieldFrom(N, fn) {
  const f = F(N);
  for (let y = 0; y < N; y++) { const v = (y + 0.5) / N; for (let x = 0; x < N; x++) f[y * N + x] = fn((x + 0.5) / N, v, x, y); }
  return f;
}
function fbmField(N, opts, warp = null) {
  const fb = new Fbm(opts);
  if (!warp) return fieldFrom(N, (u, v) => fb.at(u, v));
  const { fx, fy, amt } = warp;
  return fieldFrom(N, (u, v) => fb.at(u + fx.at(u, v) * amt, v + fy.at(u, v) * amt));
}
// one pass of wrap-around box blur along x or y (radius r pixels, integer)
function boxPass(src, dst, N, r, horiz) {
  const inv = 1 / (2 * r + 1);
  for (let a = 0; a < N; a++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += horiz ? src[a * N + wrapi(k, N)] : src[wrapi(k, N) * N + a];
    for (let b = 0; b < N; b++) {
      if (horiz) { dst[a * N + b] = s * inv; s += src[a * N + wrapi(b + r + 1, N)] - src[a * N + wrapi(b - r, N)]; }
      else { dst[b * N + a] = s * inv; s += src[wrapi(b + r + 1, N) * N + a] - src[wrapi(b - r, N) * N + a]; }
    }
  }
}
// approx gaussian blur (3 box passes per axis). rx, ry radii in px (sigma ≈ r*0.9)
function blur(f, N, rx, ry = rx) {
  const a = Float32Array.from(f), b = F(N);
  const ix = Math.max(0, Math.round(rx)), iy = Math.max(0, Math.round(ry));
  for (let i = 0; i < 3; i++) {
    if (ix > 0) { boxPass(a, b, N, ix, true); a.set(b); }
    if (iy > 0) { boxPass(a, b, N, iy, false); a.set(b); }
  }
  return a;
}
function stats(f) {
  let mn = Infinity, mx = -Infinity, s = 0, s2 = 0;
  for (let i = 0; i < f.length; i++) { const v = f[i]; if (v < mn) mn = v; if (v > mx) mx = v; s += v; s2 += v * v; }
  const mean = s / f.length;
  return { min: mn, max: mx, mean, std: Math.sqrt(Math.max(0, s2 / f.length - mean * mean)) };
}
function normStd(f) { const s = stats(f); const k = 1 / (s.std || 1); for (let i = 0; i < f.length; i++) f[i] = (f[i] - s.mean) * k; return f; }
// rank-normalise to a uniform [0,1] distribution: "value > 1-a" then covers exactly a fraction a
function equalize(f) {
  const idx = new Uint32Array(f.length); for (let i = 0; i < f.length; i++) idx[i] = i;
  const v = Float32Array.from(f); idx.sort((a, b) => v[a] - v[b]);
  for (let k = 0; k < idx.length; k++) f[idx[k]] = (k + 0.5) / idx.length;
  return f;
}
function norm01(f) { const s = stats(f); const k = 1 / ((s.max - s.min) || 1); for (let i = 0; i < f.length; i++) f[i] = (f[i] - s.min) * k; return f; }
// recursive "run-down" filter: accumulates sources downward (+y rows) with decay → rain streaks
function runDown(src, N, decay, passes = 2) {
  const out = Float32Array.from(src);
  for (let x = 0; x < N; x++) {
    let acc = 0;
    for (let p = 0; p < passes; p++) for (let y = 0; y < N; y++) {
      const i = y * N + x;
      acc = acc * decay + src[i];
      if (p === passes - 1) out[i] = acc * (1 - decay);
    }
  }
  return out;
}
// directional smear along x (row) with decay (one direction), for tyre streaks etc.
function smearX(src, N, decay, passes = 2) {
  const out = Float32Array.from(src);
  for (let y = 0; y < N; y++) {
    let acc = 0;
    for (let p = 0; p < passes; p++) for (let x = 0; x < N; x++) {
      const i = y * N + x; acc = acc * decay + src[i]; if (p === passes - 1) out[i] = acc * (1 - decay);
    }
  }
  return out;
}

// ═════════════════════════════ Voronoi / cells ═══════════════════════════════
// Jittered-grid (optionally staggered) Voronoi with exact border distance (IQ two-pass)
// and optional power weights. Evaluated per pixel with optional domain warp (tile units).
class Cells {
  constructor({ nx, ny = nx, jitter = 0.8, seed = 1, stagger = 0, weights = 0, iso = false }) {
    this.nx = nx; this.ny = ny; this.n = nx * ny; this.iso = iso;
    this.px = new Float32Array(this.n); this.py = new Float32Array(this.n); this.w = new Float32Array(this.n);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      const off = (j & 1) ? stagger : 0;
      this.px[c] = (i + 0.5 + off + (h01(i, j, seed) - 0.5) * jitter) / nx;
      this.py[c] = (j + 0.5 + (h01(i, j, seed + 17) - 0.5) * jitter) / ny;
      this.w[c] = weights ? (h01(i, j, seed + 29) - 0.5) * weights : 0;  // power weight in (cell units)²
    }
    this.rand = (c, k) => h01(c, k, seed + 1000);
  }
  // returns nearest cell id, squared dist (cell-normalised units), exact distance to border (cell units),
  // second cell id across the nearest border, and offset to nearest point (tile units)
  query(u, v, R = 2) {
    const nx = this.nx, ny = this.ny;
    const cx = Math.floor(u * nx), cy = Math.floor(v * ny);
    const sx = nx, sy = this.iso ? nx : ny;           // scale to cell units (iso: horizontal cell size)
    let best = 1e9, bid = 0, bdx = 0, bdy = 0;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const gi = cx + i, gj = cy + j;
      const wi = wrapi(gi, nx), wj = wrapi(gj, ny), c = wj * nx + wi;
      const qx = this.px[c] + Math.floor(gi / nx), qy = this.py[c] + Math.floor(gj / ny);
      const dx = (qx - u) * sx, dy = (qy - v) * sy;
      const d = dx * dx + dy * dy - this.w[c];
      if (d < best) { best = d; bid = c; bdx = dx; bdy = dy; }
    }
    // second pass: border distance
    let edge = 1e9, eid = bid;
    const ax = bdx, ay = bdy, aw = this.w[bid];
    const a2 = ax * ax + ay * ay;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const gi = cx + i, gj = cy + j;
      const wi = wrapi(gi, nx), wj = wrapi(gj, ny), c = wj * nx + wi;
      const qx = this.px[c] + Math.floor(gi / nx), qy = this.py[c] + Math.floor(gj / ny);
      const bx = (qx - u) * sx, by = (qy - v) * sy;
      const ex = bx - ax, ey = by - ay;
      const el = Math.sqrt(ex * ex + ey * ey);
      if (el < 1e-6) continue;
      const cdist = (bx * bx + by * by - a2 - this.w[c] + aw) / (2 * el);
      if (cdist < edge) { edge = cdist; eid = c; }
    }
    return { id: bid, d2: best + aw, edge, eid, dx: bdx / sx, dy: bdy / sy };
  }
}

// ═════════════════════════════ stamping / drawing ═══════════════════════════
// Iterate over a wrapped pixel neighbourhood of (cx,cy) radius r; cb(index, dx, dy) with dx,dy in px.
function around(N, cx, cy, r, cb) {
  const x0 = Math.floor(cx - r), x1 = Math.ceil(cx + r), y0 = Math.floor(cy - r), y1 = Math.ceil(cy + r);
  for (let y = y0; y <= y1; y++) {
    const wy = wrapi(y, N);
    for (let x = x0; x <= x1; x++) cb(wy * N + wrapi(x, N), x + 0.5 - cx, y + 0.5 - cy);
  }
}
// distance from p to segment ab
function segDist(px_, py_, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, wx = px_ - ax, wy = py_ - ay;
  const t = clamp01((wx * vx + wy * vy) / (vx * vx + vy * vy || 1));
  const dx = wx - vx * t, dy = wy - vy * t;
  return { d: Math.sqrt(dx * dx + dy * dy), t };
}
// draw a polyline (pixel coords) with width (px) into a field, cb(i, coverage, t_along, dist)
function strokePolyline(N, pts, width, cb) {
  let acc = 0;
  for (let s = 0; s < pts.length - 1; s++) {
    const [ax, ay] = pts[s], [bx, by] = pts[s + 1];
    const len = Math.hypot(bx - ax, by - ay);
    const r = width * 0.5 + 1.5;
    const x0 = Math.floor(Math.min(ax, bx) - r), x1 = Math.ceil(Math.max(ax, bx) + r);
    const y0 = Math.floor(Math.min(ay, by) - r), y1 = Math.ceil(Math.max(ay, by) + r);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const { d, t } = segDist(x + 0.5, y + 0.5, ax, ay, bx, by);
      const cov = clamp01(width * 0.5 + 0.5 - d);
      if (cov > 0) cb(wrapi(y, N) * N + wrapi(x, N), cov, acc + t * len, d);
    }
    acc += len;
  }
}

// ═════════════════════════════ PBR derivation ═══════════════════════════════
// Height (metres) → tangent-space normal (OpenGL: +x right, +y up in the image).
function heightToNormal(H, N, pxSize, strength = 1) {
  const out = { x: F(N), y: F(N), z: F(N) };
  const k = strength / (2 * pxSize);
  for (let y = 0; y < N; y++) {
    const yu = wrapi(y - 1, N) * N, yd = wrapi(y + 1, N) * N, yc = y * N;
    for (let x = 0; x < N; x++) {
      const xl = wrapi(x - 1, N), xr = wrapi(x + 1, N);
      // Sobel-weighted central differences
      const dx = ((H[yc + xr] - H[yc + xl]) * 2 + (H[yu + xr] - H[yu + xl]) + (H[yd + xr] - H[yd + xl])) * 0.25 * k;
      const dyImg = ((H[yd + x] - H[yu + x]) * 2 + (H[yd + xr] - H[yu + xr]) + (H[yd + xl] - H[yu + xl])) * 0.25 * k;
      // up (+v) = -image y  →  dh/dv = -dyImg ; n = (-dh/du, -dh/dv, 1)
      let nx = -dx, ny = dyImg, nz = 1;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const i = yc + x;
      out.x[i] = nx * l; out.y[i] = ny * l; out.z[i] = nz * l;
    }
  }
  return out;
}
// Cavity-based ambient occlusion from height: compares with blurred neighbourhoods.
function heightAO(H, N, pxSize, scales = [[3, 0.002, 0.5], [12, 0.006, 0.35], [40, 0.02, 0.25]]) {
  const ao = F(N, 1);
  for (const [r, depth, k] of scales) {
    const b = blur(H, N, r);
    for (let i = 0; i < ao.length; i++) { const occ = clamp01((b[i] - H[i]) / depth); ao[i] *= 1 - k * occ; }
  }
  return ao;
}
// convexity/concavity (positive = concave, i.e. dirt collects)
function cavity(H, N, r, depth) {
  const b = blur(H, N, r), c = F(N);
  for (let i = 0; i < c.length; i++) c[i] = clamp((b[i] - H[i]) / depth, -1, 1);
  return c;
}

// ═════════════════════════════ output ═══════════════════════════════════════
const toSRGB = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const SRGB_LUT = (() => { const t = new Uint8Array(4097); for (let i = 0; i <= 4096; i++) t[i] = Math.round(clamp01(toSRGB(i / 4096)) * 255); return t; })();
const enc = (c) => SRGB_LUT[Math.round(clamp01(c) * 4096)];
function writeJPEG(file, N, r, g, b, { srgb = false, quality = 86 } = {}) {
  const data = Buffer.alloc(N * N * 4);
  for (let i = 0, j = 0; i < N * N; i++, j += 4) {
    if (srgb) { data[j] = enc(r[i]); data[j + 1] = enc(g[i]); data[j + 2] = enc(b[i]); }
    else { data[j] = Math.round(clamp01(r[i]) * 255); data[j + 1] = Math.round(clamp01(g[i]) * 255); data[j + 2] = Math.round(clamp01(b[i]) * 255); }
    data[j + 3] = 255;
  }
  const out = jpeg.encode({ data, width: N, height: N }, quality);
  fs.writeFileSync(file, out.data);
  return out.data.length;
}

// A texture set under construction.
class TexSet {
  constructor(name, N, metres) {
    this.name = name; this.N = N; this.M = metres; this.px = metres / N;
    this.r = F(N); this.g = F(N); this.b = F(N);         // linear albedo
    this.H = F(N);                                       // height (m)
    this.ao = null; this.rough = F(N, 0.85); this.metal = F(N, 0);
    this.normalStrength = 1;
    this.aoScales = undefined;
  }
  u(x) { return (x + 0.5) / this.N; }
  setRGB(i, r, g, b) { this.r[i] = r; this.g[i] = g; this.b[i] = b; }
  mulRGB(i, r, g, b) { this.r[i] *= r; this.g[i] *= g; this.b[i] *= b; }
  mixRGB(i, r, g, b, t) { this.r[i] += (r - this.r[i]) * t; this.g[i] += (g - this.g[i]) * t; this.b[i] += (b - this.b[i]) * t; }
  finish({ extraAO = null, normalOnly = false } = {}) {
    const N = this.N;
    const n = heightToNormal(this.H, N, this.px, this.normalStrength);
    const ao = this.ao || heightAO(this.H, N, this.px, this.aoScales);
    if (extraAO) for (let i = 0; i < ao.length; i++) ao[i] *= extraAO[i];
    this.aoF = ao; this.n = n;
    return this;
  }
  // opts: a / n / o = output size of albedo / normal / ORM (default 1024 / 512 / 512, capped at N), qa / qn / qo quality
  save(opts = {}) {
    const N = this.N, base = path.join(OUT, this.name);
    const sz = (k, d) => Math.min(N, opts[k] ?? d);
    const d = (f, M) => (M === N ? f : downsample(f, N, M));
    const nrm = (M) => {          // average the unit normals, renormalise, encode
      const x = d(this.n.x, M), y = d(this.n.y, M), z = d(this.n.z, M);
      for (let i = 0; i < M * M; i++) { const l = 1 / Math.hypot(x[i], y[i], z[i]); x[i] = x[i] * l * 0.5 + 0.5; y[i] = y[i] * l * 0.5 + 0.5; z[i] = z[i] * l * 0.5 + 0.5; }
      return [x, y, z];
    };
    const sizes = {};
    if (opts.mask) {
      const A = sz('a', 1024), Nn = sz('n', 512);
      sizes.mask = writeJPEG(base + '_mask.jpg', A, d(this.r, A), d(this.g, A), d(this.b, A), { quality: opts.qa ?? 82 });
      sizes.normal = writeJPEG(base + '_normal.jpg', Nn, ...nrm(Nn), { quality: opts.qn ?? 80 });
      return sizes;
    }
    const A = sz('a', 1024), Nn = sz('n', 512), O = sz('o', 512);
    sizes.albedo = writeJPEG(base + '_albedo.jpg', A, d(this.r, A), d(this.g, A), d(this.b, A), { srgb: true, quality: opts.qa ?? 80 });
    if (!opts.noNormal) sizes.normal = writeJPEG(base + '_normal.jpg', Nn, ...nrm(Nn), { quality: opts.qn ?? 80 });
    sizes.orm = writeJPEG(base + '_orm.jpg', O, d(this.aoF, O), d(this.rough, O), d(this.metal, O), { quality: opts.qo ?? 78 });
    return sizes;
  }
}
function downsample(f, N, M) {
  const k = N / M, o = F(M);
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    let s = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += f[(y * k + j) * N + x * k + i];
    o[y * M + x] = s / (k * k);
  }
  return o;
}

// ═════════════════════════════ preview sheets ═══════════════════════════════
// [albedo 2×2 tiled] [lit, grazing light 2×2] [1:1 crop lit] [normal | orm] — for visual review.
function preview(ts, dir) {
  const N = ts.N, P = 640;
  const W = P * 3, Hh = P;
  const img = Buffer.alloc(W * Hh * 4);
  const L = norm3([-0.75, 0.25, 0.42]);           // light from the left, low (~25°)
  const V = [0, 0, 1];
  const Hv = norm3([L[0] + V[0], L[1] + V[1], L[2] + V[2]]);
  const shade = (i) => {
    const nx = ts.n.x[i], ny = ts.n.y[i], nz = ts.n.z[i];
    const ndl = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
    const ndh = Math.max(0, nx * Hv[0] + ny * Hv[1] + nz * Hv[2]);
    const rgh = Math.max(0.05, ts.rough[i]); const a2 = rgh * rgh * rgh * rgh;
    const dd = ndh * ndh * (a2 - 1) + 1; const D = a2 / (Math.PI * dd * dd);
    const m = ts.metal[i];
    const spec = D * 0.25 * ndl * (m > 0.5 ? 1 : 0.04) * 3;
    const amb = 0.25 * ts.aoF[i];
    const tm = (c) => c / (1 + c);
    return [ts.r[i] * (amb + 2.2 * ndl) + spec * (m > 0.5 ? ts.r[i] * 4 : 1), ts.g[i] * (amb + 2.0 * ndl) + spec * (m > 0.5 ? ts.g[i] * 4 : 1), ts.b[i] * (amb + 1.7 * ndl) + spec * (m > 0.5 ? ts.b[i] * 4 : 1)].map((c) => enc(tm(c * 1.6)));
  };
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const panel = Math.floor(x / P), lx = x % P;
    let rgb;
    if (panel === 0) { // albedo 2x2 tiles
      const sx = Math.floor((lx / P) * 2 * N) % N, sy = Math.floor((y / P) * 2 * N) % N; const i = sy * N + sx;
      rgb = [enc(ts.r[i]), enc(ts.g[i]), enc(ts.b[i])];
    } else if (panel === 1) { // lit 2x2
      const sx = Math.floor((lx / P) * 2 * N) % N, sy = Math.floor((y / P) * 2 * N) % N; rgb = shade(sy * N + sx);
    } else { // 1:1 crop: top half lit, bottom-left normal, bottom-right orm
      if (y < P / 2) { const sx = (lx + Math.floor(N / 3)) % N, sy = (y + Math.floor(N / 3)) % N; rgb = shade(sy * N + sx); }
      else if (lx < P / 2) { const sx = Math.floor(lx / (P / 2) * N) % N, sy = Math.floor((y - P / 2) / (P / 2) * N) % N; const i = sy * N + sx; rgb = [ts.n.x[i], ts.n.y[i], ts.n.z[i]].map((c) => Math.round((c * 0.5 + 0.5) * 255)); }
      else { const sx = Math.floor((lx - P / 2) / (P / 2) * N) % N, sy = Math.floor((y - P / 2) / (P / 2) * N) % N; const i = sy * N + sx; rgb = [ts.aoF[i], ts.rough[i], ts.metal[i]].map((c) => Math.round(clamp01(c) * 255)); }
    }
    const j = (y * W + x) * 4; img[j] = rgb[0]; img[j + 1] = rgb[1]; img[j + 2] = rgb[2]; img[j + 3] = 255;
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, ts.name + '.jpg'), jpeg.encode({ data: img, width: W, height: Hh }, 90).data);
}
function norm3(v) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }

// small colour helpers (linear)
const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255].map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// ═════════════════════════════ RECIPES ══════════════════════════════════════
const SETS = {};
const def = (name, N, metres, fn) => { SETS[name] = { N, metres, fn }; };

// ── asphalt: dense-graded 13 mm asphalt, moderately aged (Route 134 / crossing approaches) ──
//    age: 0 = fresh black … 1 = very old grey;  dir: 'u' | 'v' traffic direction for streaks
function asphaltCore(ts, { seed, age = 0.45, dir = 'u', cracks = 0.3, sealant = 0, ravel = 0.15, stains = 1 }) {
  const N = ts.N, px = ts.px, R = RNG(seed);
  const along = dir === 'u';
  const S = (a, b) => (along ? [a, b] : [b, a]);   // anisotropic period helper (streaky along traffic)
  // macro & meso fields
  const macro = new Fbm({ period: 2, octaves: 6, gain: 0.55, seed: seed + 1 });
  const wearF = new Fbm({ period: S(2, 6), octaves: 5, gain: 0.5, seed: seed + 2 });
  const tyre = new Fbm({ period: S(1, 3), octaves: 4, gain: 0.5, seed: seed + 3 });
  const blotch = new Fbm({ period: 8, octaves: 4, gain: 0.5, seed: seed + 8 });
  const gw1 = new Fbm({ period: 96, octaves: 2, seed: seed + 9 }), gw2 = new Fbm({ period: 96, octaves: 2, seed: seed + 19 });
  const big = new Cells({ nx: Math.round(ts.M / 0.019), jitter: 0.9, seed: seed + 20, weights: 0.3 });
  const binderF = new Fbm({ period: 24, octaves: 4, gain: 0.6, seed: seed + 4 });
  const dustF = new Fbm({ period: 5, octaves: 5, gain: 0.55, seed: seed + 5 });
  const wx = new Fbm({ period: 3, octaves: 3, seed: seed + 6 }), wy = new Fbm({ period: 3, octaves: 3, seed: seed + 7 });
  // aggregate: coarse (≈11 mm cells), medium (≈5 mm), fine voids (≈3 mm)
  const coarse = new Cells({ nx: Math.round(ts.M / 0.011), jitter: 0.95, seed: seed + 10, weights: 0.35 });
  const medium = new Cells({ nx: Math.round(ts.M / 0.0052), jitter: 0.95, seed: seed + 11 });
  const voids = new Cells({ nx: Math.round(ts.M / 0.004), jitter: 0.9, seed: seed + 12 });
  // crack network (≈0.55 m cells, heavily warped)
  const crackC = new Cells({ nx: Math.max(2, Math.round(ts.M / 0.55)), jitter: 0.9, seed: seed + 13 });
  const crackW1 = new Fbm({ period: 6, octaves: 4, seed: seed + 14 }), crackW2 = new Fbm({ period: 6, octaves: 4, seed: seed + 15 });
  const crackKeep = new Fbm({ period: 4, octaves: 3, seed: seed + 16 });
  // sealant lines follow a coarser warped network
  const sealC = along ? new Cells({ nx: 2, ny: 6, jitter: 0.85, seed: seed + 17 }) : new Cells({ nx: 6, ny: 2, jitter: 0.85, seed: seed + 17 });
  const sealKeep = new Fbm({ period: 3, octaves: 3, seed: seed + 18 });

  const stoneTone = (c) => {      // per-stone colour (linear) – greys with warm / cool / reddish members
    const t = coarse.rand(c, 1), k = coarse.rand(c, 2);
    const base = 0.075 + 0.22 * t * t * t + 0.05 * t;
    if (k < 0.18) return [base * 1.12, base * 0.98, base * 0.86];       // warm / brownish
    if (k < 0.30) return [base * 1.18, base * 0.92, base * 0.82];       // reddish
    if (k < 0.50) return [base * 0.93, base * 0.99, base * 1.06];       // blue-grey
    return [base, base * 0.995, base * 0.98];
  };
  const C = F(N), cavDust = F(N);
  for (let y = 0; y < N; y++) {
    const v = (y + 0.5) / N;
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N, i = y * N + x;
      const m = macro.at(u, v), wear = wearF.at(u, v), ty = tyre.at(u, v);
      const ageL = clamp01(age + 0.25 * m + 0.15 * wear);
      // binder / mastic (fines + bitumen): darkens when fresh, greys with age
      const bnoise = binderF.at(u, v);
      let bin = lerp(0.032, 0.085, ageL) * (1 + 0.18 * bnoise);
      let r = bin * 1.02, g = bin, b = bin * 0.97;
      let h = -0.0004 + 0.00015 * bnoise;
      let rough = lerp(0.78, 0.92, ageL);
      // medium grains (sand / chips) – small light specks
      const qm = medium.query(u, v, 1);
      const mr = 0.22 + 0.25 * medium.rand(qm.id, 1);
      const mIn = medium.rand(qm.id, 3) < 0.55 ? smooth(mr * mr, mr * mr * 0.55, qm.d2) : 0;
      if (mIn > 0) {
        const t = (0.07 + 0.14 * medium.rand(qm.id, 2)) * lerp(0.55, 1.0, ageL);
        r = lerp(r, t * 1.03, mIn); g = lerp(g, t, mIn); b = lerp(b, t * 0.96, mIn);
        h += mIn * 0.0003;
      }
      // coarse stones
      // irregular (warped) stone outlines; a sparse layer of larger 13–20 mm stones on top
      const gu = u + gw1.at(u, v) * 0.0016, gv = v + gw2.at(u, v) * 0.0016;
      const qb = big.query(gu, gv, 2);
      const bigIn = big.rand(qb.id, 3) < 0.22 ? smooth(0.0, 0.12, qb.edge - 0.12) : 0;
      const q = bigIn > 0.5 ? { id: qb.id + 777777, edge: qb.edge * 1.7, d2: qb.d2 } : coarse.query(gu, gv, 2);
      const present = bigIn > 0.5 || coarse.rand(q.id, 3) < 0.74;
      if (present) {
        const rad = 0.30 + 0.22 * coarse.rand(q.id, 4);
        // angular-ish: blend euclid with border distance
        const inside = smooth(-0.02, 0.10, q.edge - (0.5 - rad) * 0.9);
        if (inside > 0) {
          let [sr, sg, sb] = stoneTone(q.id);
          const conv = 0.45 * ageL;                                 // dusty / oxidised stones converge to grey
          sr = lerp(sr, bin * 1.25, conv); sg = lerp(sg, bin * 1.22, conv); sb = lerp(sb, bin * 1.18, conv);
          // exposure: binder film covers stones on fresh asphalt, worn away on the tops with age / traffic
          const expo = clamp01(0.25 + ageL * 0.9 + 0.25 * coarse.rand(q.id, 5) + 0.25 * wear) * inside;
          const shade = 0.82 + 0.3 * clamp01(q.edge * 2.2);     // brighter tops, darker rims
          r = lerp(r, sr * shade, expo); g = lerp(g, sg * shade, expo); b = lerp(b, sb * shade, expo);
          h += inside * (0.0007 + 0.0012 * coarse.rand(q.id, 6)) * Math.sqrt(clamp01(q.edge * 2.5));
          rough = lerp(rough, 0.82 + 0.12 * coarse.rand(q.id, 7) - 0.08 * clamp01(-ty), expo);
        }
      }
      // voids / pores
      const qv = voids.query(u, v, 1);
      if (voids.rand(qv.id, 1) < 0.10 + 0.25 * ravel * clamp01(wear + 0.5)) {
        const vr = 0.18 + 0.2 * voids.rand(qv.id, 2);
        const vin = smooth(vr * vr, vr * vr * 0.35, qv.d2);
        r *= 1 - 0.65 * vin; g *= 1 - 0.65 * vin; b *= 1 - 0.65 * vin; h -= vin * 0.0012; rough = lerp(rough, 0.97, vin);
      }
      // tyre / traffic staining: darker streaks along traffic
      const tyreDark = smooth(0.0, 0.6, ty) * 0.16 * stains;
      r *= 1 - tyreDark; g *= 1 - tyreDark; b *= 1 - tyreDark * 0.9;
      rough = lerp(rough, 0.78, tyreDark);
      // macro brightness (patchy, sun-bleached)
      const bl = blotch.at(u, v);
      const mb = (1 + 0.16 * m + 0.06 * wear) * (1 - 0.13 * smooth(0.0, 0.45, bl) + 0.07 * smooth(0.1, -0.4, bl));
      r *= mb; g *= mb; b *= mb * 0.995;
      ts.r[i] = r; ts.g[i] = g; ts.b[i] = b; ts.H[i] = h; ts.rough[i] = rough;
      cavDust[i] = dustF.at(u, v);
      // cracks
      if (cracks > 0) {
        const wu = u + crackW1.at(u, v) * 0.035, wv = v + crackW2.at(u, v) * 0.035;
        const qc = crackC.query(wu, wv, 2);
        const keep = h01(Math.min(qc.id, qc.eid), Math.max(qc.id, qc.eid), seed + 99) < cracks;
        const fade = smooth(-0.1, 0.25, crackKeep.at(u, v));
        if (keep && fade > 0) {
          const wpx = (0.6 + 1.6 * fade) * px;                          // crack half-width in metres
          const dm = qc.edge / crackC.nx * ts.M;                        // metres to border
          const core = smooth(wpx, wpx * 0.2, dm) * fade;
          const halo = smooth(wpx * 6, wpx, dm) * fade * 0.35;
          C[i] = core;
          const k = 1 - 0.8 * core - 0.15 * halo;
          ts.r[i] *= k; ts.g[i] *= k; ts.b[i] *= k;
          ts.H[i] -= core * 0.004 + halo * 0.0006;
          ts.rough[i] = lerp(ts.rough[i], 0.98, core);
        }
      }
      // crack-sealant bands (black, smoother, slightly raised, feathered)
      if (sealant > 0) {
        const wu = u + crackW2.at(v, u) * 0.055, wv = v + crackW1.at(v, u) * 0.055;
        const qs = sealC.query(wu, wv, 2);
        const keep = h01(Math.min(qs.id, qs.eid), Math.max(qs.id, qs.eid), seed + 77) < sealant;
        const fade = smooth(-0.25, 0.05, sealKeep.at(u, v));
        if (keep && fade > 0) {
          const dm = qs.edge / (along ? sealC.ny : sealC.nx) * ts.M;
          const wdt = 0.012 + 0.012 * (0.5 + 0.5 * crackKeep.at(v, u));   // half-width 12–24 mm
          const band = smooth(wdt + 0.004, wdt - 0.002, dm + 0.003 * binderF.at(u * 3, v * 3)) * fade;
          if (band > 0) {
            const t = 0.028 + 0.012 * age;
            ts.r[i] = lerp(ts.r[i], t, band * 0.92); ts.g[i] = lerp(ts.g[i], t * 0.98, band * 0.92); ts.b[i] = lerp(ts.b[i], t * 0.96, band * 0.92);
            ts.H[i] = lerp(ts.H[i], 0.0007, band);
            ts.rough[i] = lerp(ts.rough[i], 0.7 + 0.1 * age, band);
          }
        }
      }
    }
  }
  // oil / drip stains (dark, slightly glossy), clustered
  const nStain = Math.round(18 * stains);
  for (let s = 0; s < nStain; s++) {
    const cx = R() * N, cy = R() * N, rad = (0.04 + 0.10 * R() * R()) / px, str = 0.25 + 0.35 * R();
    const satellites = 1 + R.int(0, 6);
    for (let k = 0; k < satellites; k++) {
      const ox = k === 0 ? 0 : R.gauss() * rad * 1.2, oy = k === 0 ? 0 : R.gauss() * rad * 1.2;
      const rr = k === 0 ? rad : rad * (0.15 + 0.35 * R());
      around(N, cx + ox, cy + oy, rr * 1.6, (i, dx, dy) => {
        const d = Math.hypot(dx, dy) / rr + 0.25 * macro.at(dx / N * 9 + s, dy / N * 9);
        const a = smooth(1.15, 0.6, d) * str;
        if (a <= 0) return;
        ts.r[i] *= 1 - a * 0.55; ts.g[i] *= 1 - a * 0.55; ts.b[i] *= 1 - a * 0.5;
        ts.rough[i] = lerp(ts.rough[i], 0.76, a);
      });
    }
  }
  // dust in cavities (light tan), stronger with age
  const cav = cavity(ts.H, N, 2, 0.0008);
  for (let i = 0; i < N * N; i++) {
    const d = clamp01(cav[i]) * clamp01(0.35 + 0.6 * cavDust[i]) * (0.25 + 0.6 * age) * (1 - C[i]);
    ts.mixRGB(i, 0.115, 0.105, 0.09, d * 0.5);
  }
  return ts;
}

def('asphalt', 2048, 3.0, (ts) => {
  asphaltCore(ts, { seed: 101, age: 0.42, dir: 'u', cracks: 0.22, sealant: 0.0, ravel: 0.1, stains: 1 });
  ts.normalStrength = 1.0; ts.saveOpts = { a: 1024, n: 1024, o: 512, qn: 78 };
  return ts;
});
def('asphalt-old', 2048, 3.0, (ts) => {
  asphaltCore(ts, { seed: 202, age: 0.85, dir: 'v', cracks: 0.5, sealant: 0.3, ravel: 0.6, stains: 0.7 });
  ts.normalStrength = 1.0; ts.saveOpts = { a: 1024, n: 1024, o: 512, qn: 78 };
  return ts;
});

// ── shared helpers for patterned sets ──
// running-bond grid: `cols` units across, `rows` courses, odd rows shifted by `shift` units
function bond(u, v, cols, rows, shift = 0.5) {
  const y = v * rows, j = Math.floor(y), fy = y - j;
  const x = u * cols + ((wrapi(j, rows) & 1) ? shift : 0), i = Math.floor(x), fx = x - i;
  const wi = wrapi(i, cols), wj = wrapi(j, rows);
  return { i: wi, j: wj, id: wj * cols + wi, fx, fy };
}
const gr = (x, y, s) => h01(x, y, s) - 0.5;            // per-pixel grain

// generic cast concrete surface (mottling, paste variation, bug-holes, fine grain)
function concreteBase(ts, { seed, base = [0.33, 0.32, 0.30], mott = 0.12, pores = 0.06, rough = 0.88, warm = 0.03 }) {
  const N = ts.N;
  const m1 = new Fbm({ period: 2, octaves: 7, gain: 0.55, seed: seed + 1 });
  const m2 = new Fbm({ period: 9, octaves: 5, gain: 0.55, seed: seed + 2 });
  const m3 = new Fbm({ period: 48, octaves: 3, gain: 0.5, seed: seed + 3 });
  const poreC = new Cells({ nx: Math.round(ts.M / 0.008), jitter: 0.9, seed: seed + 4 });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const a = m1.at(u, v), b = m2.at(u, v), c = m3.at(u, v);
    const k = 1 + mott * a + 0.06 * b + 0.035 * c + 0.03 * gr(x, y, seed);
    ts.r[i] = base[0] * k * (1 + warm * a); ts.g[i] = base[1] * k; ts.b[i] = base[2] * k * (1 - warm * a);
    ts.H[i] = 0.00045 * b + 0.00018 * c + 0.00007 * gr(x, y, seed + 9);
    ts.rough[i] = rough + 0.04 * b;
    const q = poreC.query(u, v, 1);
    if (poreC.rand(q.id, 1) < pores) {
      const rr = 0.1 + 0.32 * Math.pow(poreC.rand(q.id, 2), 2);
      const pin = smooth(rr * rr, rr * rr * 0.35, q.d2);
      if (pin > 0) { const kk = 1 - 0.55 * pin; ts.r[i] *= kk; ts.g[i] *= kk; ts.b[i] *= kk; ts.H[i] -= 0.0022 * pin; ts.rough[i] = lerp(ts.rough[i], 0.97, pin); }
    }
  }
}
// vertical streak field: sources (0..1) run down (+rows) with per-column modulation
function streaks(N, src, { decay = 0.995, colSeed = 1, colPeriod = 180, wobble = 0.004, max = false }) {
  const col = new Fbm({ period: [colPeriod, 2], octaves: 3, gain: 0.5, seed: colSeed });
  const wob = new Fbm({ period: [3, 7], octaves: 3, seed: colSeed + 1 });
  const run = max ? runDownMax(src, N, decay) : runDown(src, N, decay);
  return fieldFrom(N, (u, v, x, y) => {
    const xi = wrapi(Math.round((u + wob.at(u, v) * wobble) * N - 0.5), N);
    return run[y * N + xi] * clamp01(0.55 + 1.6 * col.at(u, v));
  });
}
// streak that starts at the source value and decays exponentially downward (no accumulation)
function runDownMax(src, N, decay) {
  const out = F(N);
  for (let x = 0; x < N; x++) {
    let acc = 0;
    for (let p = 0; p < 2; p++) for (let y = 0; y < N; y++) { const i = y * N + x; acc = Math.max(acc * decay, src[i]); if (p === 1) out[i] = acc; }
  }
  return out;
}

def('concrete', 1024, 3.0, (ts) => {
  const N = ts.N, R = RNG(311);
  ts.saveOpts = { n: 1024 };
  concreteBase(ts, { seed: 310, base: [0.335, 0.325, 0.305], mott: 0.10, pores: 0.07 });
  const stain = new Fbm({ period: 3, octaves: 6, gain: 0.55, seed: 312 });
  const finBreak = new Fbm({ period: 20, octaves: 3, seed: 313 });
  const runSrc = F(N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    // formwork panel joints (1.0 m × 1.5 m panels) – faint fins
    const du = Math.min(...[0, 1 / 3, 2 / 3, 1].map((p) => Math.abs(u - p))) * ts.M;
    const dv = Math.min(...[0, 0.5, 1].map((p) => Math.abs(v - p))) * ts.M;
    const fin = Math.max(smooth(0.004, 0.0008, du), smooth(0.004, 0.0008, dv)) * clamp01(0.6 + finBreak.at(u, v) * 1.5);
    if (fin > 0) { ts.H[i] += 0.0007 * fin; const k = 1 - 0.07 * fin; ts.r[i] *= k; ts.g[i] *= k; ts.b[i] *= k; }
    // damp / water-absorption blotches
    const st = smooth(0.18, 0.5, stain.at(u, v));
    const k2 = 1 - 0.13 * st; ts.r[i] *= k2; ts.g[i] *= k2; ts.b[i] *= k2 * 0.99;
  }
  // form-tie plugs (Pコン) on a 0.75 m grid, mortar-filled, a few weeping rust
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
    const cx = ((a + 0.5) / 4) * N + R.gauss() * 1.5, cy = ((b + 0.5) / 4) * N + R.gauss() * 1.5;
    const rr = 0.0155 / ts.px, tone = 0.9 + 0.12 * R();
    around(N, cx, cy, rr * 1.6, (i, dx, dy) => {
      const d = Math.hypot(dx, dy) / rr;
      const inn = smooth(1.05, 0.9, d), ring = smooth(1.35, 1.0, d) - inn;
      ts.H[i] += -0.0025 * inn - 0.0006 * ring;
      ts.r[i] *= lerp(1, tone * 1.02, inn) * (1 - 0.12 * ring); ts.g[i] *= lerp(1, tone, inn) * (1 - 0.12 * ring); ts.b[i] *= lerp(1, tone * 0.97, inn) * (1 - 0.12 * ring);
      if (d < 0.6) runSrc[i] = R() < 0.0 ? 0 : runSrc[i];
    });
    if (R() < 0.3) around(N, cx, cy + rr, 2, (i) => { runSrc[i] = 0.6; });
  }
  const run = streaks(N, runSrc, { decay: 0.985, colSeed: 315, colPeriod: 200 });
  for (let i = 0; i < N * N; i++) { const t = clamp01(run[i] * 9); ts.mixRGB(i, ts.r[i] * 0.85, ts.g[i] * 0.6, ts.b[i] * 0.42, t * 0.6); }
  ts.aoScales = [[2, 0.0015, 0.5], [8, 0.004, 0.3]];
});

def('concrete-weathered', 1024, 4.0, (ts) => {
  const N = ts.N, R = RNG(401);
  concreteBase(ts, { seed: 400, base: [0.25, 0.245, 0.23], mott: 0.14, pores: 0.1, rough: 0.92 });
  const ero = new Fbm({ period: 3, octaves: 6, gain: 0.55, seed: 402 });
  const agg = new Cells({ nx: Math.round(ts.M / 0.012), jitter: 0.95, seed: 403 });
  const algae = new Fbm({ period: 5, octaves: 6, gain: 0.6, seed: 404 });
  const crackC = new Cells({ nx: 3, jitter: 0.9, seed: 405 });
  const cw1 = new Fbm({ period: 5, octaves: 4, seed: 406 }), cw2 = new Fbm({ period: 5, octaves: 4, seed: 407 });
  const colFine = new Fbm({ period: [36, 1], octaves: 2, gain: 0.5, seed: 413 }), colClus = new Fbm({ period: [6, 1], octaves: 2, seed: 414 });
  const darkSrc = F(N), saltSrc = F(N), crack = F(N);
  ts.saveOpts = { n: 1024 };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    // each 2 m pour has its own shade
    const lift = Math.floor(v * 2);
    const lk = 1 + (h01(lift, 3, 415) - 0.5) * 0.08;
    ts.r[i] *= lk; ts.g[i] *= lk; ts.b[i] *= lk;
    // eroded skin → exposed aggregate (sea spray)
    const e = smooth(0.05, 0.45, ero.at(u, v));
    if (e > 0) {
      const q = agg.query(u, v, 1);
      if (agg.rand(q.id, 1) < 0.7) {
        const rr = 0.25 + 0.2 * agg.rand(q.id, 2);
        const inn = smooth(rr * rr, rr * rr * 0.5, q.d2) * e;
        const t = 0.12 + 0.28 * agg.rand(q.id, 3);
        ts.mixRGB(i, t * 1.03, t, t * 0.95, inn * 0.85);
        ts.H[i] += inn * 0.0015;
      }
      ts.H[i] -= e * 0.0006; ts.rough[i] = lerp(ts.rough[i], 0.97, e);
    }
    // lift joints (v = 0, 0.5): fine recessed line with a slight lip
    const dv = Math.min(Math.abs(v - 0.5), v, 1 - v) * ts.M;
    const joint = smooth(0.007, 0.002, dv);
    if (joint > 0) { ts.H[i] -= 0.003 * joint; const k = 1 - 0.18 * joint; ts.r[i] *= k; ts.g[i] *= k; ts.b[i] *= k; }
    // streak sources just below each joint, clustered along the wall; plus sparse ledge spots
    const below = (v % 0.5) * ts.M;
    if (below > 0.006 && below < 0.03) darkSrc[i] = smooth(-0.15, 0.35, colFine.at(u, 0.31)) * clamp01(0.4 + 1.3 * colClus.at(u, 0.77));
    if (h01(x >> 1, y >> 1, 409) < 0.0006) darkSrc[i] = Math.max(darkSrc[i], 0.4 + 0.5 * h01(x, y, 416));
    // cracks (few, warped) → efflorescence below
    const qc = crackC.query(u + cw1.at(u, v) * 0.06, v + cw2.at(u, v) * 0.06, 2);
    if (h01(Math.min(qc.id, qc.eid), Math.max(qc.id, qc.eid), 410) < 0.4) {
      const c = smooth(0.0022, 0.0006, qc.edge / crackC.nx * ts.M) * clamp01(0.3 + cw1.at(v, u) * 2);
      crack[i] = c;
      if (c > 0.3) saltSrc[i] = 0.8;
    }
  }
  const dark = blur(streaks(N, darkSrc, { decay: 0.9965, colSeed: 411, colPeriod: 12, wobble: 0.003, max: true }), N, 1.5, 0);
  const salt = streaks(N, saltSrc, { decay: 0.993, colSeed: 412, colPeriod: 60, wobble: 0.0015, max: true });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const d = clamp01(dark[i] * 1.1);
    ts.mixRGB(i, 0.05, 0.055, 0.046, d * 0.8);            // soot / algae rain streaks
    ts.rough[i] = lerp(ts.rough[i], 0.85, d * 0.6);
    ts.mixRGB(i, 0.5, 0.5, 0.48, clamp01(salt[i]) * 0.5); // efflorescence below cracks
    // diffuse damp / algae band toward the bottom of each pour
    const lp = (v * 2) % 1;
    const al = smooth(0.55, 1.0, lp) * clamp01(0.35 + 0.9 * algae.at(u, v));
    ts.mixRGB(i, 0.07, 0.08, 0.062, al * 0.45);
    const c = crack[i];
    if (c > 0) { const k = 1 - 0.7 * c; ts.r[i] *= k; ts.g[i] *= k; ts.b[i] *= k; ts.H[i] -= 0.003 * c; }
  }
  ts.aoScales = [[2, 0.0015, 0.5], [10, 0.005, 0.3]];
});

// 間知石 谷積み — diagonal (diamond) laid split stones in mortar, ~0.4 m faces
def('stone-masonry', 2048, 4.0, (ts) => {
  const N = ts.N, M = ts.M, R = RNG(501);
  const C = new Cells({ nx: 10, ny: 20, stagger: 0.5, jitter: 0.32, seed: 502, weights: 0.10, iso: true });
  const w1 = new Fbm({ period: 10, octaves: 4, gain: 0.5, seed: 503 }), w2 = new Fbm({ period: 10, octaves: 4, gain: 0.5, seed: 504 });
  const face = new Fbm({ period: 40, octaves: 5, gain: 0.55, seed: 505 });
  const chip = new Cells({ nx: 160, jitter: 0.9, seed: 506 });
  const mott = new Fbm({ period: 16, octaves: 5, gain: 0.6, seed: 507 });
  const lich = new Fbm({ period: 24, octaves: 5, gain: 0.6, seed: 508 });
  const big = new Fbm({ period: 2, octaves: 4, gain: 0.5, seed: 509 });
  const mortarN = new Fbm({ period: 160, octaves: 3, seed: 510 });
  const mort = F(N), srcDark = F(N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const q = C.query(u + w1.at(u, v) * 0.004, v + w2.at(u, v) * 0.004, 3);
    const em = q.edge / C.nx * M;                     // metres to the joint centre line
    const jw = 0.011 + 0.006 * C.rand(q.id, 9) + 0.003 * w1.at(v * 3, u * 3);   // joint half-width
    const inStone = smooth(jw - 0.002, jw + 0.004, em);
    // stone relief: rounded edges + random tilt + split-face roughness + small chips
    const sdx = q.dx * M, sdy = q.dy * M;
    const tilt = (C.rand(q.id, 1) - 0.5) * 0.06 * sdx + (C.rand(q.id, 2) - 0.5) * 0.06 * sdy;
    const bulge = 0.02 * Math.pow(smooth(0.0, 0.055, em - jw), 0.6) - 0.012 * (sdx * sdx + sdy * sdy) / 0.04;
    const qc = chip.query(u, v, 1);
    const ch = chip.rand(qc.id, 1) < 0.05 ? -0.0025 * smooth(0.5, 0.0, qc.d2) : 0;
    const fr = face.at(u, v);
    const hs = Math.max(0, bulge + 0.012) + tilt + 0.005 * fr + ch + 0.0003 * gr(x, y, 511);
    const hm = -0.012 + 0.0015 * mortarN.at(u, v) + 0.0003 * gr(x, y, 512);
    ts.H[i] = lerp(hm, Math.max(hm, hs), inStone);
    mort[i] = 1 - inStone;
    // colour: per-stone grey andesite / tuff tones
    const t = C.rand(q.id, 3), hue = C.rand(q.id, 4);
    let base = 0.075 + 0.14 * t;
    let sr = base, sg = base, sb = base * 1.02;
    if (hue < 0.25) { sr *= 1.12; sg *= 1.04; sb *= 0.92; }          // brownish
    else if (hue < 0.38) { sr *= 0.96; sg *= 1.03; sb *= 0.98; }     // greenish
    else if (hue < 0.6) { sr *= 0.95; sg *= 0.98; sb *= 1.05; }      // bluish
    const mk = 1 + 0.22 * mott.at(u, v) + 0.12 * fr + 0.05 * gr(x, y, 513);
    const edgeLight = 1 + 0.18 * smooth(0.06, 0.0, em - jw) * inStone;  // weathered arrises
    sr *= mk * edgeLight; sg *= mk * edgeLight; sb *= mk * edgeLight;
    // lichen (pale crust) spots on stone faces
    const li = smooth(0.42, 0.6, lich.at(u, v) + 0.15 * big.at(u, v)) * inStone;
    sr = lerp(sr, 0.30, li * 0.7); sg = lerp(sg, 0.31, li * 0.7); sb = lerp(sb, 0.28, li * 0.7);
    // mortar: light grey, dirty
    const mt = 0.17 + 0.05 * mortarN.at(u, v) + 0.03 * big.at(u, v);
    ts.r[i] = lerp(mt * 1.02, sr, inStone); ts.g[i] = lerp(mt, sg, inStone); ts.b[i] = lerp(mt * 0.96, sb, inStone);
    ts.rough[i] = lerp(0.95, 0.82 + 0.1 * t - 0.05 * li, inStone);
    // dark algae sources along the lower side of joints
    if (inStone < 0.5 && q.dy < 0 && C.rand(q.id, 7) < 0.3) srcDark[i] = 0.5 * C.rand(q.id, 8);
  }
  // weep holes (水抜き穴): 2 per tile
  for (const [hx, hy] of [[0.27, 0.62], [0.77, 0.12]]) {
    const cx = hx * N, cy = hy * N, rr = 0.04 / ts.px;
    around(N, cx, cy, rr * 1.5, (i, dx, dy) => {
      const d = Math.hypot(dx, dy) / rr;
      const hole = smooth(1.0, 0.85, d), rim = smooth(1.3, 1.0, d) - hole;
      ts.H[i] = lerp(ts.H[i], -0.06, hole) + 0.004 * rim;
      ts.mixRGB(i, 0.015, 0.015, 0.014, hole * 0.95);
      ts.mixRGB(i, 0.12, 0.12, 0.115, rim * 0.6);
      if (d < 0.9 && dy > 0) srcDark[i] = 1.2;
    });
  }
  const dark = streaks(N, srcDark, { decay: 0.993, colSeed: 515, colPeriod: 70, wobble: 0.002, max: true });
  for (let i = 0; i < N * N; i++) {
    const d = clamp01(dark[i] * 1.2);
    ts.mixRGB(i, 0.03, 0.033, 0.028, d * 0.6);
    const mk = 1 - 0.12 * mort[i] * clamp01(dark[i] * 30);
    ts.r[i] *= mk; ts.g[i] *= mk; ts.b[i] *= mk;
  }
  ts.aoScales = [[3, 0.004, 0.45], [12, 0.012, 0.4], [40, 0.03, 0.2]];
  ts.saveOpts = { a: 1024, n: 1024, o: 512 };
});

// concrete block wall (390×190 blocks, 10 mm joints, running bond)
def('block-wall', 1024, 2.4, (ts) => {
  ts.saveOpts = { n: 1024, qn: 78 };
  const N = ts.N, M = ts.M;
  concreteBase(ts, { seed: 600, base: [0.30, 0.29, 0.265], mott: 0.08, pores: 0.22, rough: 0.93 });
  const spk = new Cells({ nx: Math.round(M / 0.004), jitter: 0.95, seed: 601 });
  const blk = new Fbm({ period: 6, octaves: 4, seed: 602 });
  const src = F(N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const b = bond(u, v, 6, 12, 0.5);
    const ex = Math.min(b.fx, 1 - b.fx) * 0.4, ey = Math.min(b.fy, 1 - b.fy) * 0.2;
    const e = Math.min(ex, ey);
    const inB = smooth(0.004, 0.0065, e);
    const tone = 1 + (h01(b.id, 1, 603) - 0.5) * 0.16;
    const q = spk.query(u, v, 1);
    const s = spk.rand(q.id, 1) < 0.35 ? (spk.rand(q.id, 2) - 0.45) * 0.5 * smooth(0.25, 0.1, q.d2) : 0;
    const k = tone * (1 + s) * (1 + 0.05 * blk.at(u, v));
    ts.r[i] *= lerp(0.88, k, inB); ts.g[i] *= lerp(0.88, k, inB); ts.b[i] *= lerp(0.86, k * 0.995, inB);
    const round = smooth(0.0, 0.006, e - 0.004);
    ts.H[i] += lerp(-0.005, -0.0015 + 0.0015 * round + (h01(b.id, 2, 604) - 0.5) * 0.001, inB);
    ts.rough[i] = lerp(0.96, ts.rough[i], inB);
    if (inB < 0.5 && b.fy < 0.5 && h01(x >> 2, b.j, 605) < 0.25) src[i] = 0.5;     // top-of-block joints
  }
  const dark = streaks(N, src, { decay: 0.993, colSeed: 606, colPeriod: 120, wobble: 0.003 });
  for (let i = 0; i < N * N; i++) { const d = clamp01(dark[i] * 16); ts.mixRGB(i, 0.06, 0.062, 0.055, d * 0.5); }
  ts.aoScales = [[2, 0.002, 0.5], [8, 0.005, 0.35]];
});

// railway ballast: angular crushed stone 30–60 mm, rust-brown brake dust staining
def('ballast', 1024, 2.0, (ts) => {
  const N = ts.N, M = ts.M;
  const L = [new Cells({ nx: 44, jitter: 0.9, seed: 701, weights: 0.25 }), new Cells({ nx: 53, jitter: 0.9, seed: 702, weights: 0.25 }), new Cells({ nx: 61, jitter: 0.9, seed: 703, weights: 0.2 })];
  const stain = new Fbm({ period: 3, octaves: 6, gain: 0.55, seed: 704 });
  const fines = new Fbm({ period: 30, octaves: 4, seed: 705 });
  const rough = new Fbm({ period: 220, octaves: 2, seed: 706 });
  const facetTone = new Float32Array(1);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    let best = -1, bl = 0, bid = 0, bk = 0;
    for (let l = 0; l < 3; l++) {
      const C = L[l], q = C.query(u, v, 2);
      const em = q.edge / C.nx * M;
      const dx = -q.dx * M, dy = -q.dy * M;               // pixel relative to stone centre (m)
      const topH = 0.018 + 0.016 * C.rand(q.id, 1) - l * 0.006;
      // faceted convex top: min over random planes
      let h = 1e9, kmin = 0;
      for (let k = 0; k < 5; k++) {
        const a = (C.rand(q.id, 10 + k) + k) / 5 * TAU, sl = 0.55 + 0.9 * C.rand(q.id, 20 + k);
        const ph = topH - sl * (dx * Math.cos(a) + dy * Math.sin(a)) - 0.004 * k * C.rand(q.id, 30 + k);
        if (ph < h) { h = ph; kmin = k; }
      }
      h = Math.min(h, -0.012 + em * 1.6) + 0.0007 * rough.at(u, v);
      if (h > best) { best = h; bl = l; bid = q.id; bk = kmin; }
    }
    const C = L[bl];
    ts.H[i] = Math.max(best, -0.03 + 0.004 * fines.at(u, v));
    const low = smooth(-0.008, -0.022, best);               // crevice
    const t = C.rand(bid, 2), hue = C.rand(bid, 3);
    let base = 0.10 + 0.17 * t;
    let r = base, g = base, b = base * 1.01;
    if (hue < 0.3) { r *= 1.1; g *= 1.0; b *= 0.9; } else if (hue < 0.45) { r *= 0.93; g *= 0.98; b *= 1.06; } else if (hue < 0.5) { r *= 1.25; g *= 1.2; b *= 1.15; }
    const fac = 0.9 + 0.2 * h01(bid, bk, 707);              // facet-to-facet tone (fresh fractures)
    r *= fac; g *= fac; b *= fac;
    // rust-brown staining, stronger on upper faces
    const st = clamp01(0.55 + 0.6 * stain.at(u, v)) * (0.6 + 0.4 * smooth(-0.01, 0.02, best));
    r = lerp(r, r * 1.12 + 0.02, st * 0.8); g = lerp(g, g * 0.82, st * 0.8); b = lerp(b, b * 0.62, st * 0.8);
    // crevice fines (dark brown dust)
    r = lerp(r, 0.035, low); g = lerp(g, 0.026, low); b = lerp(b, 0.018, low);
    ts.r[i] = r * (1 + 0.04 * gr(x, y, 708)); ts.g[i] = g * (1 + 0.04 * gr(x, y, 709)); ts.b[i] = b;
    ts.rough[i] = lerp(0.82 + 0.1 * C.rand(bid, 4), 0.97, low);
  }
  ts.normalStrength = 0.9;
  ts.aoScales = [[3, 0.006, 0.5], [10, 0.015, 0.45], [30, 0.03, 0.2]];
  ts.saveOpts = { n: 1024, qn: 76 };
});

// Shichirigahama sand: dark grey-brown iron sand, wind ripples, footprints, shell bits, seaweed
def('sand', 2048, 2.5, (ts) => {
  const N = ts.N, M = ts.M, px = ts.px, R = RNG(801);
  const mac = new Fbm({ period: 2, octaves: 6, gain: 0.55, seed: 802 });
  const rw = new Fbm({ period: 3, octaves: 4, seed: 803 });
  const rp = new Fbm({ period: 2, octaves: 3, seed: 804 });
  const disturb = F(N), Hf = F(N);
  // footprints: trails of shoe prints (forefoot + heel lobes, noisy outline), fresh & old, plus trampled dimples
  const fp = F(N), fpOld = F(N);
  const edgeN = new Fbm({ period: 40, octaves: 3, seed: 808 });
  const print = (cx, cy, ang, scale, depth, dst) => {
    const L2 = 0.14 * scale / px;
    around(N, cx, cy, L2 * 1.8, (i, dx, dy) => {
      const a = (dx * Math.cos(ang) + dy * Math.sin(ang)) / L2, b = (-dx * Math.sin(ang) + dy * Math.cos(ang)) / L2;
      const wdt = 0.36 - 0.06 * smooth(0.2, -0.6, a) - 0.05 * smooth(-0.1, -0.35, a) * smooth(-0.75, -0.35, a);
      const d = Math.hypot(a, b / wdt) + 0.16 * edgeN.at((cx + dx) / N, (cy + dy) / N);
      const pit = smooth(1.0, 0.5, d) * (0.75 + 0.25 * Math.abs(a));
      const rim = smooth(1.5, 1.0, d) * (1 - pit) * (0.6 + 0.4 * edgeN.at((cx + dx) / N * 2, (cy + dy) / N * 2));
      dst[i] = Math.min(dst[i], -depth * pit) + depth * 0.3 * rim;
      disturb[i] = Math.max(disturb[i], smooth(1.8, 0.8, d));
    });
  };
  for (let tr = 0; tr < 5; tr++) {
    const x0 = R() * N, y0 = R() * N, ang = R() * TAU, stepL = 0.7 / px * (0.85 + 0.3 * R()), old = R() < 0.55;
    const n = 4 + R.int(0, 7), sc = 0.85 + 0.3 * R();
    for (let k = 0; k < n; k++) {
      const side = (k & 1) ? 1 : -1, wob = R.gauss() * 0.15;
      const cx = x0 + Math.cos(ang) * stepL * k * 0.5 - Math.sin(ang) * side * 0.09 / px, cy = y0 + Math.sin(ang) * stepL * k * 0.5 + Math.cos(ang) * side * 0.09 / px;
      print(cx, cy, ang + wob, sc, old ? 0.005 + 0.005 * R() : 0.008 + 0.006 * R(), old ? fpOld : fp);
    }
  }
  for (let k = 0; k < 90; k++) {   // trampled, shapeless dimples
    const cx = R() * N, cy = R() * N, rr = (0.04 + 0.08 * R()) / px, dep = 0.002 + 0.004 * R();
    around(N, cx, cy, rr * 1.4, (i, dx, dy) => { const dd = Math.hypot(dx, dy) / rr; fpOld[i] -= dep * smooth(1.0, 0.2, dd); disturb[i] = Math.max(disturb[i], 0.5 * smooth(1.3, 0.5, dd)); });
  }
  const ob = blur(fpOld, N, 6);
  for (let i = 0; i < N * N; i++) fp[i] = Math.min(fp[i], 0) + Math.max(fp[i], 0) + ob[i];
  const fpb = blur(fp, N, 4.5);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const m = mac.at(u, v);
    // wind ripples ~10 cm, crests along x, wiggly, patchy amplitude, asymmetric profile
    const ph = (v + rw.at(u, v) * 0.02) * 25 + 0.4 * Math.sin(u * TAU * 3 + v * 9);
    const f = ph - Math.floor(ph);
    const prof = f < 0.7 ? f / 0.7 : (1 - f) / 0.3;          // gentle stoss, steep lee
    const amp = 0.0035 * smooth(-0.2, 0.35, rp.at(u, v)) * (1 - 0.8 * disturb[i]);
    let h = amp * (prof - 0.5) + 0.0012 * m + 0.00025 * gr(x, y, 805) + fpb[i];
    Hf[i] = h;
    const k = 1 + 0.12 * m + 0.09 * gr(x, y, 806);
    let r = 0.155 * k, g = 0.135 * k, b = 0.108 * k;
    const sp = h01(x, y, 807);
    if (sp < 0.03) { r *= 0.45; g *= 0.45; b *= 0.47; }       // magnetite grains
    else if (sp > 0.988) { r *= 1.9; g *= 1.85; b *= 1.75; }   // quartz / shell grains
    // disturbed / footprint interiors slightly darker & moister
    const din = clamp01(-fpb[i] / 0.006);
    r *= 1 - 0.12 * din; g *= 1 - 0.12 * din; b *= 1 - 0.1 * din;
    // ripple troughs collect dark heavy minerals
    const tr = amp > 0 ? smooth(0.25, 0.0, prof) * amp / 0.0035 : 0;
    r *= 1 - 0.18 * tr; g *= 1 - 0.18 * tr; b *= 1 - 0.16 * tr;
    ts.r[i] = r; ts.g[i] = g; ts.b[i] = b; ts.H[i] = h; ts.rough[i] = 0.9 + 0.05 * m - 0.04 * din;
  }
  // debris: shell fragments, pebbles, dried seaweed
  for (let k = 0; k < 260; k++) {
    const cx = R() * N, cy = R() * N, rr = (0.002 + 0.006 * R() * R()) / px, kind = R();
    const col = kind < 0.6 ? [0.42 + 0.15 * R(), 0.38 + 0.12 * R(), 0.3 + 0.1 * R()] : [0.05 + 0.08 * R(), 0.05 + 0.07 * R(), 0.05 + 0.06 * R()];
    const ex = 0.5 + R(), an = R() * TAU;
    around(N, cx, cy, rr * 2, (i, dx, dy) => {
      const a = (dx * Math.cos(an) + dy * Math.sin(an)) / (rr * ex), b = (-dx * Math.sin(an) + dy * Math.cos(an)) / rr;
      const d = Math.hypot(a, b);
      const c = smooth(1.0, 0.7, d);
      if (c <= 0) return;
      ts.mixRGB(i, col[0], col[1], col[2], c);
      ts.H[i] += c * 0.0015 * (1 - d * d);
      ts.rough[i] = lerp(ts.rough[i], kind < 0.6 ? 0.7 : 0.8, c);
    });
  }
  for (let k = 0; k < 22; k++) {
    let x = R() * N, y = R() * N, a = R() * TAU; const pts = [];
    const n = 4 + R.int(0, 8);
    for (let s = 0; s < n; s++) { pts.push([x, y]); a += R.gauss() * 0.5; x += Math.cos(a) * 3.5; y += Math.sin(a) * 3.5; }
    const w = 1.2 + 2.5 * R(), tone = R();
    strokePolyline(N, pts, w, (i, cov) => { ts.mixRGB(i, 0.03 + 0.03 * tone, 0.025 + 0.02 * tone, 0.012, cov * 0.9); ts.H[i] += cov * 0.001; ts.rough[i] = lerp(ts.rough[i], 0.75, cov); });
  }
  ts.aoScales = [[3, 0.0015, 0.4], [16, 0.006, 0.35]];
  ts.normalStrength = 1.0;
  ts.saveOpts = { a: 1024, n: 1024, o: 512 };
});

def('soil', 1024, 2.0, (ts) => {
  ts.saveOpts = { n: 1024, qn: 78 };
  const N = ts.N, M = ts.M, px = ts.px, R = RNG(901);
  const mac = new Fbm({ period: 3, octaves: 6, gain: 0.6, seed: 902 });
  const clod = new Cells({ nx: 90, jitter: 0.9, seed: 903 });
  const peb = new Cells({ nx: 160, jitter: 0.9, seed: 904 });
  const dry = new Cells({ nx: 14, jitter: 0.9, seed: 905 });
  const dw1 = new Fbm({ period: 8, octaves: 3, seed: 906 }), dw2 = new Fbm({ period: 8, octaves: 3, seed: 907 });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const m = mac.at(u, v);
    const qc = clod.query(u, v, 1);
    const cl = Math.sqrt(clamp01(qc.edge * 2)) * 0.003 * clod.rand(qc.id, 1);
    let k = 1 + 0.2 * m + 0.12 * (clod.rand(qc.id, 2) - 0.5) + 0.06 * gr(x, y, 908);
    let r = 0.085 * k, g = 0.064 * k, b = 0.045 * k;
    let h = cl + 0.002 * m + 0.0003 * gr(x, y, 909);
    const qp = peb.query(u, v, 1);
    if (peb.rand(qp.id, 1) < 0.12) {
      const rr = 0.2 + 0.25 * peb.rand(qp.id, 2);
      const inn = smooth(rr * rr, rr * rr * 0.5, qp.d2);
      const t = 0.1 + 0.15 * peb.rand(qp.id, 3);
      r = lerp(r, t * 1.05, inn); g = lerp(g, t, inn); b = lerp(b, t * 0.92, inn);
      h += inn * 0.003;
    }
    const qd = dry.query(u + dw1.at(u, v) * 0.01, v + dw2.at(u, v) * 0.01, 2);
    const cr = smooth(0.0025, 0.0007, qd.edge / dry.nx * M) * smooth(-0.1, 0.3, m);
    r *= 1 - 0.5 * cr; g *= 1 - 0.5 * cr; b *= 1 - 0.5 * cr; h -= cr * 0.004;
    // lighter dry crust on raised clods
    const dc = smooth(0.0, 0.003, cl) * 0.25;
    r = lerp(r, 0.13, dc); g = lerp(g, 0.105, dc); b = lerp(b, 0.08, dc);
    ts.r[i] = r; ts.g[i] = g; ts.b[i] = b; ts.H[i] = h; ts.rough[i] = 0.93 + 0.05 * cr;
  }
  // leaf litter & twigs
  for (let k = 0; k < 70; k++) {
    const cx = R() * N, cy = R() * N, L2 = (0.015 + 0.03 * R()) / px, W2 = L2 * (0.35 + 0.2 * R()), an = R() * TAU;
    const t = R(), col = t < 0.5 ? [0.16, 0.08, 0.03] : t < 0.8 ? [0.09, 0.055, 0.03] : [0.2, 0.15, 0.06];
    around(N, cx, cy, L2 * 1.2, (i, dx, dy) => {
      const a = (dx * Math.cos(an) + dy * Math.sin(an)) / L2, b = (-dx * Math.sin(an) + dy * Math.cos(an)) / W2;
      const d = a * a + b * b / Math.max(0.05, 1 - a * a);
      const c = smooth(1.0, 0.8, d);
      if (c <= 0) return;
      ts.mixRGB(i, col[0] * (0.85 + 0.3 * h01(i, 1, 910)), col[1], col[2], c * 0.95);
      ts.H[i] = Math.max(ts.H[i], 0.003 + 0.002 * (1 - a * a)) * c + ts.H[i] * (1 - c);
      ts.rough[i] = lerp(ts.rough[i], 0.8, c);
    });
  }
  for (let k = 0; k < 18; k++) {
    let x = R() * N, y = R() * N, a = R() * TAU; const pts = [];
    for (let s = 0; s < 6; s++) { pts.push([x, y]); a += R.gauss() * 0.25; x += Math.cos(a) * 8; y += Math.sin(a) * 8; }
    strokePolyline(N, pts, 2 + 2 * R(), (i, cov) => { ts.mixRGB(i, 0.07, 0.05, 0.035, cov); ts.H[i] += cov * 0.003; });
  }
});

// lawn / weedy roadside grass in December (green with straw), seen from above
def('grass', 1024, 2.0, (ts) => {
  const N = ts.N, px = ts.px, R = RNG(1001);
  const mac = new Fbm({ period: 3, octaves: 5, gain: 0.55, seed: 1002 });
  const dryF = new Fbm({ period: 4, octaves: 5, gain: 0.55, seed: 1003 });
  for (let i = 0; i < N * N; i++) { ts.r[i] = 0.03; ts.g[i] = 0.028; ts.b[i] = 0.015; ts.H[i] = 0; ts.rough[i] = 0.95; }
  const layers = 5;
  for (let l = 0; l < layers; l++) {
    const n = 15000;
    const lit = 0.45 + 0.55 * (l / (layers - 1));
    for (let k = 0; k < n; k++) {
      const x0 = R() * N, y0 = R() * N;
      const u = x0 / N, v = y0 / N;
      const dryness = clamp01(0.35 + 1.4 * dryF.at(u, v));
      const len = (0.025 + 0.06 * R()) / px, a = R() * TAU, curve = R.gauss() * 0.3;
      const w = 1.0 + 1.3 * R();
      const t = R();
      let col;
      if (t < dryness * 0.55) col = [0.16 + 0.08 * R(), 0.13 + 0.06 * R(), 0.06 + 0.03 * R()];      // straw
      else if (t < 0.75) col = [0.035 + 0.03 * R(), 0.07 + 0.05 * R(), 0.012 + 0.01 * R()];          // green
      else col = [0.08 + 0.04 * R(), 0.11 + 0.04 * R(), 0.025 + 0.015 * R()];                         // yellow-green
      const mk = 1 + 0.25 * mac.at(u, v);
      const pts = [];
      let x = x0, y = y0, aa = a;
      for (let s = 0; s <= 4; s++) { pts.push([x, y]); aa += curve; x += Math.cos(aa) * len / 4; y += Math.sin(aa) * len / 4; }
      const hb = 0.004 * (l + 1);
      strokePolyline(N, pts, w, (i, cov, along) => {
        const tip = 1 - along / len;
        const c = cov * (0.6 + 0.4 * tip);
        const sh = lit * (0.75 + 0.35 * tip) * mk;
        ts.mixRGB(i, col[0] * sh, col[1] * sh, col[2] * sh, c);
        ts.H[i] = lerp(ts.H[i], hb * (0.6 + 0.4 * tip), c);
        ts.rough[i] = lerp(ts.rough[i], 0.8, c);
      });
    }
  }
  ts.aoScales = [[2, 0.004, 0.5], [8, 0.01, 0.4]];
  ts.normalStrength = 0.6;
  ts.saveOpts = { qa: 76, qn: 74, qo: 72 };
});

// exterior stucco / spray-finish plaster (neutral; tinted in the shader)
def('plaster', 1024, 3.0, (ts) => {
  const N = ts.N, M = ts.M, R = RNG(1101);
  const spray = new Cells({ nx: Math.round(M / 0.0035), jitter: 0.95, seed: 1102 });
  const trow = new Fbm({ period: 6, octaves: 4, gain: 0.5, seed: 1103 });
  const mac = new Fbm({ period: 2, octaves: 6, gain: 0.55, seed: 1104 });
  const crackC = new Cells({ nx: 4, jitter: 0.9, seed: 1105 });
  const cw1 = new Fbm({ period: 7, octaves: 4, seed: 1106 }), cw2 = new Fbm({ period: 7, octaves: 4, seed: 1107 });
  const src = F(N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const q = spray.query(u, v, 1);
    const bump = spray.rand(q.id, 1) < 0.65 ? Math.sqrt(clamp01(1 - q.d2 / (0.2 + 0.25 * spray.rand(q.id, 2)))) : 0;
    const m = mac.at(u, v);
    ts.H[i] = 0.0006 * bump + 0.0004 * trow.at(u, v) + 0.0001 * gr(x, y, 1108);
    const k = 1 + 0.05 * m + 0.04 * (bump - 0.5) + 0.02 * gr(x, y, 1109);
    ts.r[i] = 0.66 * k; ts.g[i] = 0.65 * k; ts.b[i] = 0.62 * k;
    ts.rough[i] = 0.86 + 0.04 * m;
    const qc = crackC.query(u + cw1.at(u, v) * 0.05, v + cw2.at(u, v) * 0.05, 2);
    if (h01(Math.min(qc.id, qc.eid), Math.max(qc.id, qc.eid), 1110) < 0.25) {
      const c = smooth(0.0014, 0.0004, qc.edge / crackC.nx * M) * clamp01(0.2 + cw1.at(v, u) * 2.2);
      if (c > 0) { const kk = 1 - 0.45 * c; ts.r[i] *= kk; ts.g[i] *= kk; ts.b[i] *= kk; ts.H[i] -= 0.001 * c; if (c > 0.5) src[i] = 0.3; }
    }
    if (h01(x, y, 1111) < 0.0004) src[i] = 0.8;
  }
  const dark = streaks(N, src, { decay: 0.996, colSeed: 1112, colPeriod: 200, wobble: 0.003 });
  for (let i = 0; i < N * N; i++) { const d = clamp01(dark[i] * 25); ts.mixRGB(i, 0.3, 0.3, 0.285, d * 0.35); }
  ts.aoScales = [[2, 0.0008, 0.35], [8, 0.002, 0.2]];
});

// stone-look brick tiles (二丁掛) – beige, per-tile colour variation, sandstone grain
def('tile-beige', 1024, 2.4, (ts) => {
  ts.saveOpts = { n: 1024, qn: 78 };
  const N = ts.N, M = ts.M;
  const grain = new Fbm({ period: 120, octaves: 3, seed: 1201 });
  const mac = new Fbm({ period: 3, octaves: 5, seed: 1202 });
  const pits = new Cells({ nx: Math.round(M / 0.005), jitter: 0.9, seed: 1203 });
  const src = F(N);
  const cols = 10, rows = 32, uw = M / cols, uh = M / rows;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const b = bond(u, v, cols, rows, 0.5);
    const e = Math.min(Math.min(b.fx, 1 - b.fx) * uw, Math.min(b.fy, 1 - b.fy) * uh);
    const inT = smooth(0.0035, 0.0055, e);
    const t = h01(b.id, 1, 1204), hue = h01(b.id, 2, 1205);
    let r = 0.40 + 0.12 * t, g = 0.345 + 0.1 * t, bb = 0.26 + 0.08 * t;
    if (hue < 0.25) { r *= 1.05; g *= 0.96; bb *= 0.92; } else if (hue < 0.45) { r *= 0.93; g *= 0.95; bb *= 1.0; } else if (hue < 0.55) { r *= 1.08; g *= 1.04; bb *= 0.9; }
    const gk = 1 + 0.07 * grain.at(u, v) + 0.05 * gr(x, y, 1206) + 0.05 * mac.at(u, v);
    const q = pits.query(u, v, 1);
    const pit = pits.rand(q.id, 1) < 0.08 ? smooth(0.2, 0.05, q.d2) : 0;
    r *= gk * (1 - 0.35 * pit); g *= gk * (1 - 0.35 * pit); bb *= gk * (1 - 0.35 * pit);
    const mortar = 0.26;
    ts.r[i] = lerp(mortar, r, inT); ts.g[i] = lerp(mortar * 0.98, g, inT); ts.b[i] = lerp(mortar * 0.94, bb, inT);
    ts.H[i] = lerp(-0.003, 0.0006 * grain.at(u, v) + (h01(b.id, 3, 1207) - 0.5) * 0.0008 - 0.0008 * pit, inT) + 0.001 * smooth(0, 0.004, e - 0.0035) * inT;
    ts.rough[i] = lerp(0.95, 0.8 + 0.06 * t, inT);
    if (inT < 0.5 && b.fy > 0.5 && h01(b.id, 4, 1208) < 0.12) src[i] = 0.4;
  }
  const dark = streaks(N, src, { decay: 0.99, colSeed: 1209, colPeriod: 160, wobble: 0.002 });
  for (let i = 0; i < N * N; i++) { const d = clamp01(dark[i] * 14); ts.mixRGB(i, 0.12, 0.11, 0.09, d * 0.45); }
  ts.aoScales = [[2, 0.0015, 0.45], [6, 0.003, 0.25]];
});

// ceramic siding: horizontal lap boards (0.2 m) with embossed grain, one vertical joint per tile
def('siding', 512, 3.0, (ts) => {
  const N = ts.N, M = ts.M;
  const grain = new Fbm({ period: [2, 90], octaves: 4, gain: 0.55, seed: 1301 });
  const mac = new Fbm({ period: 2, octaves: 5, seed: 1302 });
  const rows = 15, bh = M / rows;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const yy = v * rows, j = Math.floor(yy), f = yy - j;            // f: 0 top … 1 bottom of board
    const lap = 0.0035 * f;                                           // boards thicken toward the bottom edge
    const groove = smooth(0.985, 0.96, f) * smooth(0.0, 0.02, f);    // shadow groove at bottom
    const du = Math.min(u, 1 - u) * M, vj = smooth(0.004, 0.0015, du);
    const g = grain.at(u, v);
    ts.H[i] = lap * groove + 0.00035 * g - 0.003 * vj;
    const k = (1 + 0.035 * g + 0.04 * mac.at(u, v) + 0.03 * (h01(j, 1, 1303) - 0.5)) * (1 - 0.35 * (1 - groove)) * (1 - 0.4 * vj);
    ts.r[i] = 0.47 * k; ts.g[i] = 0.46 * k; ts.b[i] = 0.43 * k;
    ts.rough[i] = 0.68 + 0.05 * g;
  }
  ts.aoScales = [[2, 0.0015, 0.4], [6, 0.003, 0.3]];
});

// J-type kawara (wavy clay roof tiles), ibushi dark silver-grey
def('roof-tile', 512, 2.0, (ts) => {
  const N = ts.N, M = ts.M;
  const mac = new Fbm({ period: 3, octaves: 5, seed: 1401 });
  const lich = new Fbm({ period: 20, octaves: 5, gain: 0.6, seed: 1402 });
  const cols = 7, rows = 8;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const yy = v * rows, j = Math.floor(yy), f = yy - j;                // f 0 = top (upper, covered) … 1 = exposed lower edge
    const xs = u * cols + ((j & 1) ? 0.0 : 0.0), ci = Math.floor(xs), fx = xs - ci;
    const wave = Math.sin(fx * TAU - Math.PI / 2) * 0.5 + 0.5;          // 0 trough … 1 crest
    const ridge = Math.pow(wave, 0.8);
    const id = wrapi(j, rows) * cols + wrapi(ci, cols);
    const edge = smooth(0.97, 0.9, f);
    ts.H[i] = 0.028 * ridge + 0.012 * f * edge + (h01(id, 1, 1403) - 0.5) * 0.002 - 0.006 * (1 - edge);
    const t = h01(id, 2, 1404);
    const k = (0.82 + 0.32 * t) * (1 + 0.1 * mac.at(u, v)) * (0.9 + 0.1 * ridge) * (0.82 + 0.18 * edge);
    let r = 0.085 * k, g = 0.09 * k, b = 0.098 * k;
    const li = smooth(0.48, 0.62, lich.at(u, v)) * (1 - ridge * 0.5);
    r = lerp(r, 0.2, li * 0.6); g = lerp(g, 0.2, li * 0.6); b = lerp(b, 0.17, li * 0.6);
    // dust in troughs
    const tr = smooth(0.35, 0.0, wave) * 0.4;
    r = lerp(r, 0.13, tr); g = lerp(g, 0.12, tr); b = lerp(b, 0.1, tr);
    ts.r[i] = r; ts.g[i] = g; ts.b[i] = b;
    ts.rough[i] = 0.45 + 0.15 * t + 0.3 * li + 0.25 * tr;
  }
  ts.aoScales = [[3, 0.004, 0.45], [12, 0.012, 0.4]];
});

// weathered timber boards along u
def('wood', 1024, 2.0, (ts) => {
  ts.saveOpts = { n: 1024, qn: 78 };
  const N = ts.N, M = ts.M, R = RNG(1501);
  const grainA = new Fbm({ period: [1, 70], octaves: 5, gain: 0.6, seed: 1502 });
  const grainB = new Fbm({ period: [2, 24], octaves: 4, gain: 0.5, seed: 1503 });
  const mac = new Fbm({ period: 2, octaves: 5, seed: 1504 });
  const rows = 16, bh = M / rows;
  const knots = [];
  for (let k = 0; k < 10; k++) knots.push([R(), R(), 0.008 + 0.012 * R()]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const yy = v * rows, j = Math.floor(yy), f = yy - j;
    const off = h01(j, 1, 1505);
    const uu = u + off;
    // knots distort the grain
    let kd = 0, kc = 0;
    for (const [kx, ky, kr] of knots) {
      let dx = (u - kx) * M; dx -= Math.round(dx / M) * M; let dy = (v - ky) * M; dy -= Math.round(dy / M) * M;
      const d = Math.hypot(dx * 0.6, dy) / kr;
      kd += Math.exp(-d * d) * 0.6; kc = Math.max(kc, smooth(1.0, 0.6, d));
    }
    const g = grainA.at(uu, v + kd * 0.01) + 0.4 * grainB.at(uu, v);
    const rings = Math.sin((v * rows * 6 + g * 3 + kd * 4) * Math.PI) * 0.5 + 0.5;
    const gap = smooth(0.03, 0.0, Math.min(f, 1 - f) * bh - 0.002);
    const ends = Math.min(Math.abs(((uu % 1) + 1) % 1 - 0.0), Math.abs(((uu % 1) + 1) % 1 - 1)) * M;
    const joint = smooth(0.003, 0.001, ends);
    const silver = clamp01(0.55 + 0.6 * mac.at(u, v) + 0.2 * (h01(j, 2, 1506) - 0.5));
    let r = lerp(0.16, 0.22, silver), gg = lerp(0.12, 0.205, silver), b = lerp(0.085, 0.185, silver);
    const k = (0.8 + 0.3 * rings * 0.6 + 0.15 * g) * (1 - 0.6 * kc);
    r *= k; gg *= k; b *= k;
    const dark = Math.max(gap, joint);
    r = lerp(r, 0.02, dark); gg = lerp(gg, 0.018, dark); b = lerp(b, 0.015, dark);
    ts.r[i] = r; ts.g[i] = gg; ts.b[i] = b;
    ts.H[i] = 0.0008 * g + 0.0004 * rings - 0.006 * dark - 0.001 * kc + 0.0015 * smooth(0, 0.01, Math.min(f, 1 - f) * bh);
    ts.rough[i] = 0.82 + 0.08 * silver + 0.08 * dark;
  }
  // nails (rusty heads) near board ends
  for (let j = 0; j < rows; j++) for (const s of [0.012, 0.5]) {
    const cx = ((s + 0.012 + h01(j, 1, 1505)) % 1) * N, cy = ((j + 0.5) / rows) * N;
    around(N, cx, cy, 6, (i, dx, dy) => { const d = Math.hypot(dx, dy); const c = smooth(3.5, 2.5, d), halo = smooth(6, 3, d) * 0.4; ts.mixRGB(i, 0.09, 0.04, 0.02, Math.max(c, halo)); ts.H[i] += c * 0.0008; });
  }
  ts.aoScales = [[2, 0.002, 0.5], [6, 0.004, 0.3]];
});

// interlocking concrete pavers, basket weave (2× 0.2×0.1 per 0.2 m cell)
def('paver', 1024, 2.0, (ts) => {
  ts.saveOpts = { n: 1024, qn: 78 };
  const N = ts.N, M = ts.M, R = RNG(1601);
  concreteBase(ts, { seed: 1600, base: [0.27, 0.245, 0.21], mott: 0.06, pores: 0.12, rough: 0.9 });
  const wear = new Fbm({ period: 3, octaves: 5, seed: 1602 });
  const cells = 10;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const cx = u * cells, cy = v * cells, ci = Math.floor(cx), cj = Math.floor(cy);
    let fx = cx - ci, fy = cy - cj, half;
    const horiz = ((ci + cj) & 1) === 0;
    if (horiz) { half = fy < 0.5 ? 0 : 1; fy = (fy % 0.5) * 2; } else { half = fx < 0.5 ? 0 : 1; fx = (fx % 0.5) * 2; }
    const w = horiz ? 0.2 : 0.1, h = horiz ? 0.1 : 0.2;
    const e = Math.min(Math.min(fx, 1 - fx) * w, Math.min(fy, 1 - fy) * h);
    const id = (wrapi(cj, cells) * cells + wrapi(ci, cells)) * 2 + half;
    const inP = smooth(0.0015, 0.0035, e);
    const t = h01(id, 1, 1603), hue = h01(id, 2, 1604);
    let k = 0.86 + 0.28 * t;
    let r = k, g = k, b = k;
    if (hue < 0.3) { r *= 1.08; g *= 0.98; b *= 0.9; } else if (hue < 0.45) { r *= 0.92; g *= 0.95; b *= 1.02; }
    const wv = 1 + 0.08 * wear.at(u, v);
    ts.r[i] *= lerp(0.55, r * wv, inP); ts.g[i] *= lerp(0.55, g * wv, inP); ts.b[i] *= lerp(0.52, b * wv, inP);
    ts.H[i] += lerp(-0.004, 0.0012 * smooth(0, 0.005, e - 0.0015) + (h01(id, 3, 1605) - 0.5) * 0.0012, inP);
    ts.rough[i] = lerp(0.96, ts.rough[i] - 0.05 * t, inP);
  }
  // chewing-gum spots & small stains
  for (let k = 0; k < 40; k++) {
    const cx = R() * N, cy = R() * N, rr = (0.006 + 0.008 * R()) / ts.px, tone = 0.06 + 0.06 * R();
    around(N, cx, cy, rr * 1.3, (i, dx, dy) => { const c = smooth(1.0, 0.8, Math.hypot(dx, dy) / rr); if (c > 0) { ts.mixRGB(i, tone, tone, tone * 0.95, c * 0.8); ts.H[i] += c * 0.0005; ts.rough[i] = lerp(ts.rough[i], 0.7, c); } });
  }
  ts.aoScales = [[2, 0.0015, 0.5], [6, 0.004, 0.3]];
});

// weathered hot-dip galvanized steel: spangle grains, dull patina, white rust, rain marks (albedo + ORM only)
def('galvanized', 1024, 1.0, (ts) => {
  const N = ts.N, M = ts.M;
  const sp = new Cells({ nx: 70, jitter: 0.95, seed: 1701, weights: 0.6 });
  const dend = new Fbm({ period: 160, octaves: 3, seed: 1702 });
  const pat = new Fbm({ period: 3, octaves: 6, gain: 0.55, seed: 1703 });
  const wr = new Fbm({ period: 6, octaves: 6, gain: 0.6, seed: 1704 });
  const src = F(N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const q = sp.query(u, v, 2);
    const a = sp.rand(q.id, 1) * Math.PI;
    const ux = u * Math.cos(a) - v * Math.sin(a), vy = u * Math.sin(a) + v * Math.cos(a);
    const fe = Math.abs(Math.sin((ux * 900 + dend.at(u, v) * 3))) * 0.5;          // feathery dendrite texture
    const t = sp.rand(q.id, 2);
    const p = pat.at(u, v);
    let refl = 0.5 + 0.12 * t - 0.03 * fe + 0.04 * p;
    let rough = 0.38 + 0.25 * sp.rand(q.id, 3) + 0.08 * fe;
    const border = smooth(0.06, 0.0, q.edge);
    refl *= 1 - 0.15 * border; rough += 0.1 * border;
    // dull grey patina overall
    const patina = clamp01(0.55 + 0.5 * p);
    let r = lerp(refl, 0.42, patina * 0.6), g = lerp(refl * 1.005, 0.425, patina * 0.6), b = lerp(refl * 1.01, 0.43, patina * 0.6);
    let metal = lerp(1.0, 0.75, patina);
    rough = lerp(rough, 0.62, patina * 0.7);
    // white rust (zinc carbonate) – chalky, dielectric
    const w = smooth(0.28, 0.55, wr.at(u, v) + 0.1 * dend.at(u * 0.5, v * 0.5));
    r = lerp(r, 0.58, w); g = lerp(g, 0.58, w); b = lerp(b, 0.56, w);
    metal = lerp(metal, 0.05, w); rough = lerp(rough, 0.9, w);
    ts.r[i] = r; ts.g[i] = g; ts.b[i] = b; ts.metal[i] = metal; ts.rough[i] = rough;
    if (w > 0.6 && h01(x >> 2, y >> 3, 1705) < 0.2) src[i] = 0.3;
  }
  const run = streaks(N, src, { decay: 0.99, colSeed: 1706, colPeriod: 140 });
  for (let i = 0; i < N * N; i++) { const d = clamp01(run[i] * 20); ts.mixRGB(i, 0.3, 0.3, 0.29, d * 0.4); ts.rough[i] = lerp(ts.rough[i], 0.8, d * 0.5); }
  ts.ao = F(N, 1);
  ts.saveOpts = { noNormal: true, a: 512, o: 512 };
});

// corroded steel (heavy rust): flaking layers, pitting, ochre powder, dark magnetite patches
def('rust', 1024, 1.0, (ts) => {
  ts.saveOpts = { n: 1024, qn: 78 };
  const N = ts.N, M = ts.M;
  const w1 = new Fbm({ period: 4, octaves: 5, seed: 1801 }), w2 = new Fbm({ period: 4, octaves: 5, seed: 1802 });
  const lay = new Fbm({ period: 3, octaves: 7, gain: 0.6, seed: 1803 });
  const flake = new Cells({ nx: 55, jitter: 0.95, seed: 1804, weights: 0.4 });
  const pit = new Cells({ nx: 260, jitter: 0.9, seed: 1805 });
  const och = new Fbm({ period: 8, octaves: 5, gain: 0.6, seed: 1806 });
  const src = F(N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const wu = u + w1.at(u, v) * 0.03, wv = v + w2.at(u, v) * 0.03;
    const L = lay.at(wu, wv);
    const q = flake.query(wu, wv, 2);
    const fl = flake.rand(q.id, 1) < 0.5 ? smooth(0.0, 0.08, q.edge) * (0.5 + flake.rand(q.id, 2)) : 0;
    const qp = pit.query(u, v, 1);
    const pt = pit.rand(qp.id, 1) < 0.015 ? smooth(0.3, 0.05, qp.d2) : 0;
    let h = 0.0012 * L + 0.0006 * fl - 0.0012 * pt + 0.0001 * gr(x, y, 1807);
    // colour by layer depth
    const t = clamp01(0.45 + 0.9 * L + 0.07 * fl + 0.1 * lay.at(wu * 3, wv * 3));
    let r = lerp(0.04, 0.16, t), g = lerp(0.02, 0.066, t), b = lerp(0.012, 0.026, t);
    const o = smooth(0.25, 0.6, och.at(u, v));
    r = lerp(r, 0.26, o * 0.35); g = lerp(g, 0.12, o * 0.35); b = lerp(b, 0.04, o * 0.35);
    const mg = smooth(-0.3, -0.55, L);               // black magnetite / bare metal patches
    r = lerp(r, 0.035, mg); g = lerp(g, 0.03, mg); b = lerp(b, 0.028, mg);
    r *= 1 - 0.5 * pt; g *= 1 - 0.5 * pt; b *= 1 - 0.5 * pt;
    const k = 1 + 0.08 * gr(x, y, 1808);
    ts.r[i] = r * k; ts.g[i] = g * k; ts.b[i] = b * k; ts.H[i] = h;
    ts.rough[i] = 0.82 + 0.12 * o - 0.25 * mg * 0.5;
    ts.metal[i] = mg * 0.35;
    if (o > 0.6 && h01(x >> 2, y >> 2, 1809) < 0.1) src[i] = 0.4;
  }
  const run = streaks(N, src, { decay: 0.99, colSeed: 1810, colPeriod: 120 });
  for (let i = 0; i < N * N; i++) { const d = clamp01(run[i] * 16); ts.mixRGB(i, 0.24, 0.09, 0.03, d * 0.5); }
  ts.aoScales = [[2, 0.001, 0.5], [8, 0.003, 0.3]];
});

// paint wear masks: R = rust potential (blooms + drips), G = chip/scratch potential, B = grime/salt potential
// + normal (orange peel, dents, blisters, pitting)
def('paint-wear', 1024, 1.0, (ts) => {
  const N = ts.N, M = ts.M, px = ts.px, R = RNG(1901);
  const rustBase = new Fbm({ period: 3, octaves: 6, gain: 0.6, seed: 1902 });
  const chipF = new Fbm({ period: 12, octaves: 5, gain: 0.65, seed: 1903 });
  const chipC = new Cells({ nx: 90, jitter: 0.95, seed: 1904 });
  const grime = new Fbm({ period: 2, octaves: 6, gain: 0.55, seed: 1905 });
  const peel = new Fbm({ period: 220, octaves: 2, seed: 1906 });
  const dent = new Fbm({ period: 6, octaves: 3, seed: 1907 });
  const rustR = F(N), drip = F(N);
  const clus = new Fbm({ period: 2, octaves: 3, gain: 0.5, seed: 1912 });
  // rust blooms: spots with varying peak potential
  for (let k = 0; k < 140; k++) {
    const cx = R() * N, cy = R() * N, rr = (0.003 + 0.02 * Math.pow(R(), 2.2)) / px;
    const peak = (0.7 + 0.3 * R()) * smooth(-0.25, 0.35, clus.at(cx / N, cy / N));          // corrosion clusters
    around(N, cx, cy, rr * 2.2, (i, dx, dy) => {
      const d = Math.hypot(dx, dy) / rr * (1 + 0.35 * rustBase.at(dx / N * 7 + k * 0.13, dy / N * 7));
      const val = peak * Math.exp(-d * d * 0.9);
      if (val > rustR[i]) rustR[i] = val;
      if (d < 0.8 && dy > 0) drip[i] = Math.max(drip[i], 0.5 * peak);
    });
  }
  const dr = streaks(N, drip, { decay: 0.985, colSeed: 1908, colPeriod: 300, wobble: 0.001, max: true });
  const gsrc = F(N);
  for (let i = 0; i < N * N; i++) if (h01(i, 1, 1909) < 0.0006) gsrc[i] = 1;
  const gst = streaks(N, gsrc, { decay: 0.996, colSeed: 1910, colPeriod: 240 });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const rb = (0.4 + 0.3 * rustBase.at(u, v) + 0.12 * rustBase.at(u * 5, v * 5)) * (0.75 + 0.25 * smooth(-0.3, 0.4, clus.at(u, v)));
    const rr = Math.max(rustR[i] * 1.05, rb, rb * 0.6 + clamp01(dr[i] * 1.2) * 0.62);
    // chips: clustered cells with irregular outlines
    const q = chipC.query(u + chipF.at(v, u) * 0.004, v + chipF.at(u, v) * 0.004, 1);
    const cl = chipF.at(u, v);
    const cp = chipC.rand(q.id, 1) * smooth(-0.1, 0.5, cl) * smooth(0.5, 0.05, q.d2);
    const scratch = smooth(0.985, 1.0, Math.abs(Math.sin((u * 37 + v * 11 + chipF.at(u * 2, v * 2) * 0.6) * TAU))) * smooth(0.25, 0.5, cl) * 0.95;
    const chip = clamp01(0.3 + 0.25 * cl + 0.7 * cp + scratch * 0.45);
    const gm = clamp01(0.45 + 0.55 * grime.at(u, v) + clamp01(gst[i] * 18) * 0.35);
    ts.r[i] = rr; ts.g[i] = chip; ts.b[i] = gm;
    // height: orange peel + dents + rust blisters / pitting
    const blister = smooth(0.7, 0.95, rr) * (0.5 + 0.5 * peel.at(u * 0.3, v * 0.3));
    ts.H[i] = 0.00004 * peel.at(u, v) + 0.0002 * dent.at(u, v) + 0.0004 * blister + 0.00012 * smooth(0.7, 1.0, rr) * gr(x, y, 1911) - 0.00015 * smooth(0.82, 0.95, chip);
  }
  equalize(ts.r); equalize(ts.g);
  ts.ao = F(N, 1);
  ts.saveOpts = { mask: true };
});

// ═════════════════════════════ main ═════════════════════════════════════════
const args = process.argv.slice(2);
let previewDir = null;
const names = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--preview') previewDir = args[++i];
  else names.push(args[i]);
}
fs.mkdirSync(OUT, { recursive: true });
const todo = names.length ? names : Object.keys(SETS);
let total = 0;
for (const name of todo) {
  const s = SETS[name];
  if (!s) { console.error('unknown set', name); continue; }
  const t0 = Date.now();
  const ts = new TexSet(name, s.N, s.metres);
  s.fn(ts);
  ts.finish();
  const sizes = ts.save(ts.saveOpts || {});
  const kb = Object.values(sizes).reduce((a, b) => a + b, 0) / 1024;
  total += kb;
  const st = stats(ts.r), sg = stats(ts.g), sb = stats(ts.b), sr = stats(ts.rough);
  console.log(`${name.padEnd(20)} ${s.N}² ${s.metres}m  ${(Date.now() - t0) / 1000}s  ` +
    Object.entries(sizes).map(([k, v]) => `${k} ${(v / 1024).toFixed(0)}k`).join(' ') +
    `  meanAlbedo(lin) ${st.mean.toFixed(3)},${sg.mean.toFixed(3)},${sb.mean.toFixed(3)} rough ${sr.mean.toFixed(2)}`);
  if (previewDir) preview(ts, previewDir);
}
console.log(`total ${(total / 1024).toFixed(2)} MB`);
