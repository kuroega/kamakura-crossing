// ─────────────────────────────────────────────────────────────────────────────
//  north/kit.js — shared helpers for the north-world package:
//  geometry primitives (UVs in metres), vertex-colour tinting, a Builder that
//  merges everything per material, procedural canvas textures (window interiors,
//  leaf atlas, weathering decals, railings, shutters, gratings, pavers…) and the
//  package's own node materials.
//
//  Vertex colours: every piece carries a `color` attribute. Shared library
//  materials are cloned with vertexColors=true (M(name)), so the colour acts as a
//  per-piece albedo multiplier (house paint variation, damp bases, …).
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import {
  texture, uv, vec3, vec4, float, color, mix, step, positionWorld, mx_fractal_noise_float,
  attribute, vertexColor, normalViewGeometry, smoothstep, positionView
} from 'three/tsl';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const WHITE = new THREE.Color(1, 1, 1);
/** linear multiplier colour */
export const C = (r, g = r, b = r) => new THREE.Color(r, g, b);
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ── deterministic value noise (for layout & vertex colours) ─────────────────
function h2(ix, iy, s) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function vnoise(x, y, s = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = h2(ix, iy, s), b = h2(ix + 1, iy, s), c = h2(ix, iy + 1, s), d = h2(ix + 1, iy + 1, s);
  return (a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy) * 2 - 1;   // [-1,1]
}
export function fbm(x, y, oct = 4, s = 0) {
  let a = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { a += vnoise(x * f, y * f, s + i * 17) * amp; n += amp; amp *= 0.5; f *= 2.03; }
  return a / n;
}
export const hash01 = (a, b = 0, s = 0) => h2(Math.floor(a * 97.3), Math.floor(b * 61.7), s);

// ── vertex colours ───────────────────────────────────────────────────────────
export function paint(g, c) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
/** per-vertex colour: fn(x, y, z, nx, ny, nz) → [r,g,b] */
export function paintFn(g, fn) {
  const p = g.attributes.position, nr = g.attributes.normal, n = p.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const c = fn(p.getX(i), p.getY(i), p.getZ(i), nr ? nr.getX(i) : 0, nr ? nr.getY(i) : 1, nr ? nr.getZ(i) : 0);
    a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2];
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// ── geometry primitives (uv in metres) ──────────────────────────────────────
export function box(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uvA = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uvA.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    uvA.setXY(i, uvA.getX(i) * (nx > 0.5 ? d : w), uvA.getY(i) * (ny > 0.5 ? d : h));
  }
  return g;
}
export function boxMM(x0, y0, z0, x1, y1, z1) {
  const g = box(Math.max(1e-3, x1 - x0), Math.max(1e-3, y1 - y0), Math.max(1e-3, z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}
export function boxC(cx, cy, cz, w, h, d, ry = 0) {
  const g = box(w, h, d); if (ry) g.rotateY(ry); g.translate(cx, cy, cz); return g;
}
/** box along the horizontal segment a→b, from y0 to y1, thickness t, offset `off` to the left of a→b */
export function segBox(ax, az, bx, bz, y0, y1, t, off = 0) {
  const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
  const g = box(L, y1 - y0, t);
  g.translate(0, 0, -off);
  g.rotateY(Math.atan2(-dz, dx));
  g.translate((ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2);
  return g;
}
const _e1 = new THREE.Vector3(), _e3 = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3(), _t = new THREE.Vector3();
/** quad p0→p1→p2→p3 (CCW seen from the front). uvRect [u0,v0,u1,v1] or metre UVs */
export function quad(p0, p1, p2, p3, uvRect = null) {
  const P = [p0, p1, p2, p3];
  _e1.subVectors(p1, p0); _e3.subVectors(p3, p0);
  _n.crossVectors(_e1, _e3).normalize();
  _u.copy(_e1).normalize(); _v.crossVectors(_n, _u);
  const pos = new Float32Array(12), nor = new Float32Array(12), uvs = new Float32Array(8);
  for (let i = 0; i < 4; i++) {
    pos[i * 3] = P[i].x; pos[i * 3 + 1] = P[i].y; pos[i * 3 + 2] = P[i].z;
    nor[i * 3] = _n.x; nor[i * 3 + 1] = _n.y; nor[i * 3 + 2] = _n.z;
    if (uvRect) {
      uvs[i * 2] = (i === 1 || i === 2) ? uvRect[2] : uvRect[0];
      uvs[i * 2 + 1] = (i >= 2) ? uvRect[3] : uvRect[1];
    } else {
      _t.subVectors(P[i], p0);
      uvs[i * 2] = _t.dot(_u); uvs[i * 2 + 1] = _t.dot(_v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
export function tri(p0, p1, p2) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z]), 3));
  _e1.subVectors(p1, p0); _e3.subVectors(p2, p0); _n.crossVectors(_e1, _e3).normalize();
  _u.copy(_e1).normalize(); _v.crossVectors(_n, _u);
  const uvs = [0, 0, _e1.dot(_u), 0, _e3.dot(_u), _e3.dot(_v)];
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([_n.x, _n.y, _n.z, _n.x, _n.y, _n.z, _n.x, _n.y, _n.z]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  g.setIndex([0, 1, 2]);
  return g;
}
export function cyl(x, y0, z, rBot, rTop, h, seg = 8, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
  g.translate(x, y0 + h / 2, z); return g;
}
const _up = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion();
export function cylBetween(a, b, r0, r1 = r0, seg = 6, open = true) {
  _t.subVectors(b, a); const len = _t.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, open);
  g.translate(0, len / 2, 0);
  _q.setFromUnitVectors(_up, _t.normalize()); g.applyQuaternion(_q);
  g.translate(a.x, a.y, a.z);
  return g;
}
/**
 * Regular grid surface. fn(i, j) → [x, y, z, u, v]. `up` (Vector3) orients the
 * winding so the averaged face normal points along it.
 */
export function grid(ni, nj, fn, up = null) {
  const nv = (ni + 1) * (nj + 1);
  const pos = new Float32Array(nv * 3), uvs = new Float32Array(nv * 2);
  for (let i = 0; i <= ni; i++) for (let j = 0; j <= nj; j++) {
    const k = i * (nj + 1) + j, r = fn(i, j);
    pos[k * 3] = r[0]; pos[k * 3 + 1] = r[1]; pos[k * 3 + 2] = r[2];
    uvs[k * 2] = r[3] ?? r[0]; uvs[k * 2 + 1] = r[4] ?? r[2];
  }
  const idx = new (nv > 65000 ? Uint32Array : Uint16Array)(ni * nj * 6);
  let o = 0;
  for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) {
    const a = i * (nj + 1) + j, b = (i + 1) * (nj + 1) + j, c = b + 1, d = a + 1;
    idx[o++] = a; idx[o++] = b; idx[o++] = d; idx[o++] = b; idx[o++] = c; idx[o++] = d;
  }
  if (up) {   // fix winding
    let sx = 0, sy = 0, sz = 0;
    for (let t = 0; t < idx.length; t += 6 * Math.max(1, Math.floor(ni * nj / 64))) {
      const A = idx[t] * 3, B = idx[t + 1] * 3, D = idx[t + 2] * 3;
      const ux = pos[B] - pos[A], uy = pos[B + 1] - pos[A + 1], uz = pos[B + 2] - pos[A + 2];
      const vx = pos[D] - pos[A], vy = pos[D + 1] - pos[A + 1], vz = pos[D + 2] - pos[A + 2];
      sx += uy * vz - uz * vy; sy += uz * vx - ux * vz; sz += ux * vy - uy * vx;
    }
    if (sx * up.x + sy * up.y + sz * up.z < 0) for (let t = 0; t < idx.length; t += 3) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}
/** basis transform: local (x = u, y = up, z = n) → world */
export function frameMatrix(origin, uDir, nDir) {
  const m = new THREE.Matrix4();
  m.makeBasis(uDir, _up, nDir); m.setPosition(origin);
  return m;
}

// ── Builder: merges per material, keeps vertex colours ──────────────────────
export class Builder {
  constructor(ctx, name) { this.b = new ctx.geom.Batcher({ keepColor: true }); this.name = name; this.n = 0; }
  add(g, m, tint = null, cast = true) {
    if (!g) return this;
    if (tint) paint(g, tint); else if (!g.attributes.color) paint(g, WHITE);
    this.b.add(g, m, null, { castShadow: cast });
    this.n++;
    return this;
  }
  build() { return this.b.build(this.name); }
}

// ═════════════════════════════ canvas textures ══════════════════════════════
function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function toTex(c, { srgb = true, wrap = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
function prng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rgb = (c, k = 1, a = 1) => `rgba(${clamp(Math.round(c[0] * k), 0, 255)},${clamp(Math.round(c[1] * k), 0, 255)},${clamp(Math.round(c[2] * k), 0, 255)},${a})`;
const hx = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

/** 4×4 cell atlas uv rect (with padding) */
export function cell4(i, pad = 3 / 512) {
  const c = i % 4, r = (i / 4) | 0;
  return [c / 4 + pad, 1 - (r + 1) / 4 + pad, (c + 1) / 4 - pad, 1 - r / 4 - pad];
}

// ── window interiors (row 3 = lit) ──────────────────────────────────────────
function drawWindowAtlas() {
  const S = 512, s = 128, c = cv(S, S), g = c.getContext('2d'), r = prng(11);
  const fold = (x, y, base, x0, x1, amp, f) => {
    for (let i = x0; i < x1; i++) { const k = 1 - amp * 0.5 + amp * (0.5 + 0.5 * Math.sin((i - x0) * f + Math.sin(i * 0.13) * 1.3)); g.fillStyle = rgb(base, k); g.fillRect(x + i, y, 1, s); }
  };
  const darkRoom = (x, y, top, bot, furn) => {
    const gr = g.createLinearGradient(0, y, 0, y + s); gr.addColorStop(0, top); gr.addColorStop(1, bot);
    g.fillStyle = gr; g.fillRect(x, y, s, s);
    for (let k = 0; k < furn; k++) { g.fillStyle = rgb([28 + r() * 20, 27 + r() * 18, 25 + r() * 15]); const w = 15 + r() * 50, h = 10 + r() * 45; g.fillRect(x + r() * (s - w), y + s - h - r() * 20, w, h); }
    g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(x + s * 0.1, y + s * 0.08, s * 0.8, 3);
  };
  const types = ['dark', 'lace', 'blind', 'curtainHalf', 'frost', 'dark2', 'curtainBlue', 'shoji', 'blindHalf', 'curtainPink', 'dark3', 'frost2', 'litWarm', 'litCurtain', 'litBlind', 'litCool'];
  types.forEach((t, i) => {
    const x = (i % 4) * s, y = ((i / 4) | 0) * s;
    g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip();
    switch (t) {
      case 'dark': darkRoom(x, y, '#0a0d10', '#181b1e', 3); break;
      case 'dark2': darkRoom(x, y, '#0d0f12', '#1d1c1a', 2); g.fillStyle = '#2a2826'; g.fillRect(x + 50, y + 8, 28, 6); break;
      case 'dark3': darkRoom(x, y, '#0c1013', '#15181b', 4); break;
      case 'lace': fold(x, y, hx('#d9d6cc'), 0, s, 0.22, 0.55); break;
      case 'curtainHalf': darkRoom(x, y, '#0b0e10', '#16191b', 2); fold(x, y, hx('#c4b493'), 0, 58, 0.3, 0.5); fold(x, y, hx('#c4b493'), 100, s, 0.3, 0.5); break;
      case 'curtainBlue': fold(x, y, hx('#8fa2b1'), 0, s, 0.28, 0.45); break;
      case 'curtainPink': fold(x, y, hx('#c7aaa0'), 0, s, 0.26, 0.5); break;
      case 'blind': case 'blindHalf': case 'litBlind': {
        const lit = t === 'litBlind';
        if (!lit) darkRoom(x, y, '#0b0d10', '#17191c', 2); else { g.fillStyle = '#3a2610'; g.fillRect(x, y, s, s); }
        const yEnd = t === 'blindHalf' ? s * 0.55 : s;
        for (let yy = 0; yy < yEnd; yy += 7) { g.fillStyle = lit ? '#f0c07a' : rgb(hx('#d3cfc4'), 0.9 + r() * 0.1); g.fillRect(x, y + yy, s, 5); }
        break;
      }
      case 'frost': case 'frost2': {
        g.fillStyle = t === 'frost' ? '#a4abad' : '#9aa19f'; g.fillRect(x, y, s, s);
        for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${r() < 0.5 ? 255 : 0},${r() < 0.5 ? 255 : 0},255,0.05)`; g.fillRect(x + r() * s, y + r() * s, 2, 2); }
        const gr = g.createRadialGradient(x + 70, y + 80, 5, x + 70, y + 80, 50); gr.addColorStop(0, 'rgba(40,45,48,0.35)'); gr.addColorStop(1, 'rgba(40,45,48,0)');
        g.fillStyle = gr; g.fillRect(x, y, s, s); break;
      }
      case 'shoji': {
        g.fillStyle = '#d6cfbb'; g.fillRect(x, y, s, s); g.fillStyle = '#5c4a35';
        for (let k = 0; k <= 4; k++) g.fillRect(x + k * (s / 4) - 1, y, 3, s);
        for (let k = 0; k <= 3; k++) g.fillRect(x, y + k * (s / 3) - 1, s, 3);
        break;
      }
      case 'litWarm': {
        const gr = g.createLinearGradient(0, y, 0, y + s); gr.addColorStop(0, '#ffd59a'); gr.addColorStop(1, '#c9803c');
        g.fillStyle = gr; g.fillRect(x, y, s, s);
        g.fillStyle = 'rgba(60,35,15,0.75)'; g.fillRect(x + 10, y + 80, 40, 48); g.fillRect(x + 80, y + 95, 40, 33);
        break;
      }
      case 'litCurtain': fold(x, y, hx('#f2c88c'), 0, s, 0.3, 0.5); break;
      case 'litCool': { const gr = g.createLinearGradient(0, y, 0, y + s); gr.addColorStop(0, '#dfe8ee'); gr.addColorStop(1, '#93a7b4'); g.fillStyle = gr; g.fillRect(x, y, s, s); g.fillStyle = 'rgba(30,35,40,0.6)'; g.fillRect(x + 20, y + 90, 90, 38); break; }
    }
    g.restore();
  });
  return c;
}

// ── leaf / grass / frond atlas: colour canvas + separate alpha mask ─────────
export const LEAF = {
  small: [0.002, 0.502, 0.248, 0.998], big: [0.252, 0.502, 0.498, 0.998],
  grass: [0.002, 0.002, 0.248, 0.498], pine: [0.252, 0.002, 0.498, 0.498],
  frond: [0.502, 0.502, 0.998, 0.998], frondDry: [0.502, 0.002, 0.998, 0.498]
};
function drawLeafAtlas() {
  const W = 1024, H = 512;
  const cc = cv(W, H), mc = cv(W, H), gc = cc.getContext('2d'), gm = mc.getContext('2d');
  gc.fillStyle = '#3a5124'; gc.fillRect(0, 0, W, H);
  gm.fillStyle = '#000'; gm.fillRect(0, 0, W, H);
  const lens = (g, L, Wd) => { g.beginPath(); g.moveTo(-L, 0); g.quadraticCurveTo(0, -Wd * 1.9, L, 0); g.quadraticCurveTo(0, Wd * 1.9, -L, 0); g.closePath(); };
  const both = (fn) => { fn(gc, false); fn(gm, true); };
  const cluster = (ox, oy, seed, n, R, Lmin, Lmax, pal, rib, twig) => both((g, mask) => {
    const r = prng(seed);
    if (twig) for (let k = 0; k < twig; k++) {
      const a = r() * Math.PI * 2, L = R * (0.5 + r() * 0.5);
      g.strokeStyle = mask ? '#fff' : '#4d3c2a'; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(ox + 128, oy + 128); g.lineTo(ox + 128 + Math.cos(a) * L, oy + 128 + Math.sin(a) * L); g.stroke();
    }
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = Math.pow(r(), 0.65) * R;
      const x = ox + 128 + Math.cos(a) * d, y = oy + 128 + Math.sin(a) * d * 0.95;
      const L = Lmin + r() * (Lmax - Lmin), Wd = L * (0.36 + r() * 0.16);
      const col = pal[Math.floor(r() * pal.length)], lum = 0.8 + 0.35 * (1 - d / R) * r() + (y < oy + 100 ? 0.08 : 0);
      g.save(); g.translate(x, y); g.rotate(r() * Math.PI * 2);
      lens(g, L, Wd);
      if (mask) g.fillStyle = '#fff';
      else { const gr = g.createLinearGradient(-L, -Wd, L, Wd); gr.addColorStop(0, rgb(col, lum * 0.78)); gr.addColorStop(1, rgb(col, lum * 1.12)); g.fillStyle = gr; }
      g.fill();
      if (rib && !mask) { g.strokeStyle = 'rgba(190,210,140,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-L * 0.85, 0); g.lineTo(L * 0.85, 0); g.stroke(); }
      g.restore();
    }
  });
  const greens = ['#2b4119', '#3b5821', '#4f6e2a', '#5f7b31', '#6f8636', '#355131'].map(hx);
  cluster(0, 0, 3, 190, 112, 6, 11, greens, false, 7);
  cluster(256, 0, 5, 62, 110, 15, 25, ['#28401c', '#36522a', '#4a6a2e', '#5b7a35', '#2f4b26'].map(hx), true, 5);
  // grass tuft
  both((g, mask) => {
    const r = prng(9);
    for (let i = 0; i < 64; i++) {
      const bx = 128 + (r() - 0.5) * 60, by = 512, th = -Math.PI / 2 + (r() - 0.5) * 1.5;
      const L = 70 + r() * 165, w = 2.5 + r() * 3.5, bend = (r() - 0.5) * 70;
      const tx = bx + Math.cos(th) * L + bend, ty = by + Math.sin(th) * L;
      const cx = bx + Math.cos(th) * L * 0.5, cy = by + Math.sin(th) * L * 0.55;
      const col = ['#4a6327', '#5e7430', '#738437', '#8b8c4a', '#a09765', '#3d5622'].map(hx)[Math.floor(r() * 6)];
      g.fillStyle = mask ? '#fff' : rgb(col, 0.85 + r() * 0.3);
      g.beginPath(); g.moveTo(bx - w, by); g.quadraticCurveTo(cx - w * 0.5, cy, tx, ty); g.quadraticCurveTo(cx + w * 0.5, cy, bx + w, by); g.closePath(); g.fill();
    }
  });
  // pine needle tufts
  both((g, mask) => {
    const r = prng(13);
    for (let t = 0; t < 9; t++) {
      const cx = 256 + 40 + r() * 176, cy = 256 + 40 + r() * 176;
      g.strokeStyle = mask ? '#fff' : '#4a3a28'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(384, 384); g.lineTo(cx, cy); g.stroke();
      for (let k = 0; k < 46; k++) {
        const a = r() * Math.PI * 2, L = 16 + r() * 26;
        g.strokeStyle = mask ? '#fff' : rgb(hx(['#22361a', '#2d4620', '#3a5526'][k % 3]), 0.85 + r() * 0.3); g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * L, cy + Math.sin(a) * L * 0.8); g.stroke();
      }
    }
  });
  // palm fronds (rachis along +x)
  const frond = (oy, seed, pal, rach, droop) => both((g, mask) => {
    const r = prng(seed), x0 = 516, x1 = 1016, yc = oy + 128;
    const yAt = (x) => yc + droop * Math.pow((x - x0) / (x1 - x0), 2) * 30;
    for (let k = 0; k < 46; k++) {
      const t = k / 46, x = x0 + 20 + t * (x1 - x0 - 30), y = yAt(x);
      for (const side of [-1, 1]) {
        if (r() < 0.06) continue;
        const L = (100 - 72 * t) * (0.8 + 0.35 * r()), a = side * (0.95 - 0.25 * t + (r() - 0.5) * 0.3);
        g.save(); g.translate(x, y); g.rotate(-a + Math.PI * 0.0); g.translate(L * 0.5 * Math.cos(0.35), 0);
        g.rotate(0.35 * side);
        lens(g, L * 0.5, 2.6 + r() * 1.6);
        g.fillStyle = mask ? '#fff' : rgb(pal[Math.floor(r() * pal.length)], 0.82 + r() * 0.36);
        g.fill(); g.restore();
      }
    }
    g.strokeStyle = mask ? '#fff' : rach; g.lineWidth = 5; g.beginPath(); g.moveTo(x0, yAt(x0));
    for (let x = x0; x <= x1; x += 20) g.lineTo(x, yAt(x)); g.stroke();
  });
  frond(0, 21, ['#35532a', '#45652f', '#557336', '#3d5a2c', '#6b7a3a'].map(hx), '#77744a', 0.3);
  frond(256, 23, ['#7a6b40', '#8d7b4c', '#6a5c37', '#9c8a58', '#5d6a36'].map(hx), '#6d5a3a', 1.0);
  return [cc, mc];
}

// ── weathering decal atlas (4×4 cells) ──────────────────────────────────────
export const DEC = { streaks: 0, streaks2: 1, grime: 2, moss: 3, rust: 4, salt: 5, crackNet: 6, crack: 7, oil: 8, dirt: 9, litter: 10, sealant: 11, damp: 12, soot: 13, sand: 14, tyre: 15 };
function drawDecalAtlas() {
  const S = 512, s = 128, c = cv(S, S), g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  const r = prng(77);
  const at = (i) => [(i % 4) * s, ((i / 4) | 0) * s];
  const blot = (x, y, rad, col) => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, col); gr.addColorStop(1, col.replace(/[\d.]+\)$/, '0)')); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); };
  const sideFade = (x, y) => {  // fade left/right edges of a cell
    g.save(); g.globalCompositeOperation = 'destination-in';
    const gr = g.createLinearGradient(x, 0, x + s, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.18, 'rgba(0,0,0,1)'); gr.addColorStop(0.82, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x, y, s, s); g.restore();
  };
  const streaks = (i, col, n, amax, minL) => {
    const [x, y] = at(i);
    g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip();
    const top = g.createLinearGradient(0, y, 0, y + 22); top.addColorStop(0, col + (amax * 0.8) + ')'); top.addColorStop(1, col + '0)');
    g.fillStyle = top; g.fillRect(x, y, s, 22);
    for (let k = 0; k < n; k++) {
      const sx = x + 6 + r() * (s - 12), w = 0.8 + r() * 3.2, L = s * (minL + r() * (1 - minL));
      const gr = g.createLinearGradient(0, y, 0, y + L); gr.addColorStop(0, col + (amax * (0.3 + 0.7 * r())) + ')'); gr.addColorStop(1, col + '0)');
      g.fillStyle = gr; g.fillRect(sx, y, w, L);
    }
    g.restore(); sideFade(x, y);
  };
  streaks(DEC.streaks, 'rgba(38,34,28,', 70, 0.5, 0.2);
  streaks(DEC.streaks2, 'rgba(30,28,24,', 34, 0.65, 0.45);
  streaks(DEC.rust, 'rgba(110,52,20,', 26, 0.55, 0.3);
  streaks(DEC.salt, 'rgba(236,233,224,', 40, 0.45, 0.15);
  // base grime / moss (dark at bottom, noisy top edge)
  for (const [i, col, col2] of [[DEC.grime, [40, 37, 30], [55, 50, 40]], [DEC.moss, [38, 52, 22], [60, 72, 30]], [DEC.damp, [30, 30, 28], [30, 30, 28]]]) {
    const [x, y] = at(i);
    g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip();
    for (let px = 0; px < s; px += 2) {
      const hgt = s * (0.35 + 0.4 * (0.5 + 0.5 * Math.sin(px * 0.11 + r() * 0.6)) * (0.6 + 0.4 * r()));
      const gr = g.createLinearGradient(0, y + s, 0, y + s - hgt); gr.addColorStop(0, rgb(col, 1, 0.85)); gr.addColorStop(0.6, rgb(col2, 1, 0.35)); gr.addColorStop(1, rgb(col2, 1, 0));
      g.fillStyle = gr; g.fillRect(x + px, y + s - hgt, 2, hgt);
    }
    if (i === DEC.moss) for (let k = 0; k < 40; k++) blot(x + r() * s, y + s - r() * s * 0.5, 4 + r() * 10, `rgba(${50 + r() * 30},${70 + r() * 30},${25 + r() * 15},0.5)`);
    g.restore(); sideFade(x, y);
  }
  { // soot under eaves: dark at top
    const [x, y] = at(DEC.soot); const gr = g.createLinearGradient(0, y, 0, y + s); gr.addColorStop(0, 'rgba(30,28,26,0.7)'); gr.addColorStop(1, 'rgba(30,28,26,0)'); g.fillStyle = gr; g.fillRect(x, y, s, s); sideFade(x, y);
  }
  // cracks
  const crackPath = (x0, y0, ang, len, w, col) => {
    g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); let x = x0, y = y0;
    for (let k = 0; k < len; k++) { ang += (r() - 0.5) * 0.9; x += Math.cos(ang) * 4; y += Math.sin(ang) * 4; g.lineTo(x, y); } g.stroke();
  };
  { const [x, y] = at(DEC.crackNet); g.save(); g.beginPath(); g.rect(x + 2, y + 2, s - 4, s - 4); g.clip();
    for (let k = 0; k < 26; k++) crackPath(x + r() * s, y + r() * s, r() * 6.3, 6 + r() * 12, 1 + r() * 1.2, 'rgba(18,17,15,0.85)'); g.restore(); }
  { const [x, y] = at(DEC.crack); g.save(); g.beginPath(); g.rect(x + 2, y + 2, s - 4, s - 4); g.clip();
    crackPath(x + 4, y + s / 2, 0, 32, 1.6, 'rgba(16,15,13,0.9)'); for (let k = 0; k < 5; k++) crackPath(x + 10 + r() * 100, y + s / 2 + (r() - 0.5) * 20, r() * 6.3, 4 + r() * 6, 1, 'rgba(16,15,13,0.8)'); g.restore(); }
  { const [x, y] = at(DEC.sealant); g.save(); g.beginPath(); g.rect(x + 2, y + 2, s - 4, s - 4); g.clip();
    crackPath(x + 4, y + s / 2, 0, 31, 5, 'rgba(10,10,10,0.95)'); crackPath(x + 40, y + s / 2, 1.2, 10, 4, 'rgba(10,10,10,0.9)'); g.restore(); }
  // blotches
  { const [x, y] = at(DEC.oil); for (let k = 0; k < 14; k++) blot(x + 64 + (r() - 0.5) * 50, y + 64 + (r() - 0.5) * 50, 10 + r() * 26, 'rgba(14,13,12,0.35)'); }
  { const [x, y] = at(DEC.dirt); for (let k = 0; k < 30; k++) blot(x + 14 + r() * 100, y + 14 + r() * 100, 6 + r() * 18, `rgba(${60 + r() * 20},${54 + r() * 15},${42 + r() * 10},0.3)`); }
  { const [x, y] = at(DEC.sand); for (let k = 0; k < 60; k++) blot(x + 10 + r() * 108, y + 10 + r() * 108, 5 + r() * 14, `rgba(${150 + r() * 25},${136 + r() * 20},${108 + r() * 15},0.35)`); }
  { const [x, y] = at(DEC.tyre); g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip(); for (let k = 0; k < 4; k++) { const gx = x + 20 + k * 28 + r() * 8; const gr = g.createLinearGradient(gx, 0, gx + 14, 0); gr.addColorStop(0, 'rgba(20,20,20,0)'); gr.addColorStop(0.5, 'rgba(20,20,20,0.35)'); gr.addColorStop(1, 'rgba(20,20,20,0)'); g.fillStyle = gr; g.fillRect(gx, y, 14, s); } g.restore();
    const gr = g.createLinearGradient(0, y, 0, y + s); g.save(); g.globalCompositeOperation = 'destination-in'; gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.2, 'rgba(0,0,0,1)'); gr.addColorStop(0.8, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x, y, s, s); g.restore(); }
  { const [x, y] = at(DEC.litter); for (let k = 0; k < 70; k++) { g.save(); g.translate(x + 8 + r() * 112, y + 8 + r() * 112); g.rotate(r() * 6.3); g.fillStyle = rgb(hx(['#6b4a26', '#8a6a35', '#5a4a2a', '#9a7a40', '#4d5a2a'][k % 5]), 0.8 + r() * 0.3, 0.9); g.beginPath(); g.ellipse(0, 0, 3 + r() * 4, 1.5 + r() * 2, 0, 0, 6.3); g.fill(); g.restore(); } }
  return c;
}

// ── small tiling textures ────────────────────────────────────────────────────
function drawRail() {   // one vertical baluster per tile (tile = 0.11 m)
  const c = cv(32, 32), g = c.getContext('2d'); g.clearRect(0, 0, 32, 32);
  const gr = g.createLinearGradient(11, 0, 21, 0); gr.addColorStop(0, '#9a9d9e'); gr.addColorStop(0.5, '#d7dadb'); gr.addColorStop(1, '#8c8f90');
  g.fillStyle = gr; g.fillRect(11, 0, 10, 32); return c;
}
function drawMesh() {   // diamond chain-link (tile = 0.06 m)
  const c = cv(64, 64), g = c.getContext('2d'); g.clearRect(0, 0, 64, 64);
  g.strokeStyle = '#a4a7a6'; g.lineWidth = 3.2;
  for (const [a, b, cc, d] of [[0, 0, 64, 64], [64, 0, 0, 64], [-32, 32, 32, 96], [32, -32, 96, 32], [32, -32, -32, 32], [96, 32, 32, 96]]) { g.beginPath(); g.moveTo(a, b); g.lineTo(cc, d); g.stroke(); }
  return c;
}
function drawShutter() { // corrugated roller shutter (tile = 0.6 m tall)
  const c = cv(16, 128), g = c.getContext('2d');
  for (let y = 0; y < 128; y++) { const k = 0.8 + 0.2 * Math.sin(y / 128 * Math.PI * 2 * 8) + (y % 16 === 0 ? -0.25 : 0); g.fillStyle = rgb([214, 212, 205], k); g.fillRect(0, y, 16, 1); }
  return c;
}
function drawGrate() {   // steel grating (tile 0.25 m): bars along v
  const c = cv(64, 64), g = c.getContext('2d'), r = prng(5); g.clearRect(0, 0, 64, 64);
  for (let x = 0; x < 64; x += 8) { g.fillStyle = rgb([70, 66, 60], 0.8 + r() * 0.4); g.fillRect(x, 0, 3, 64); }
  g.fillStyle = '#4a443d'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 32, 64, 2);
  for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(${110 + r() * 40},${55 + r() * 20},25,0.5)`; g.fillRect(r() * 64, r() * 64, 2 + r() * 3, 2 + r() * 3); }
  return c;
}
function drawCirclePaver() {   // stamped concrete slab with circle dimples (tile 0.6 m)
  const N = 256, c = cv(N, N), g = c.getContext('2d'), r = prng(31);
  g.fillStyle = '#bab6ad'; g.fillRect(0, 0, N, N);
  for (let k = 0; k < 2600; k++) { const v = 150 + r() * 60; g.fillStyle = `rgba(${v},${v - 3},${v - 9},0.35)`; g.fillRect(r() * N, r() * N, 1 + r() * 2, 1 + r() * 2); }
  for (let k = 0; k < 6; k++) { const gr = g.createRadialGradient(r() * N, r() * N, 2, r() * N, r() * N, 60); gr.addColorStop(0, 'rgba(90,85,75,0.12)'); gr.addColorStop(1, 'rgba(90,85,75,0)'); g.fillStyle = gr; g.fillRect(0, 0, N, N); }
  const st = N / 6;
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    const x = (i + 0.5 + (j % 2) * 0.5) * st, y = (j + 0.5) * st;
    for (const ox of [0, -N, N]) {
      g.fillStyle = '#8f8b83'; g.beginPath(); g.arc(x + ox, y, 9.5, 0, 6.3); g.fill();
      g.fillStyle = '#a9a59c'; g.beginPath(); g.arc(x + ox - 0.8, y - 0.8, 7.2, 0, 6.3); g.fill();
    }
  }
  g.fillStyle = '#7d7a73'; g.fillRect(0, 0, N, 2); g.fillRect(0, 0, 2, N);
  return c;
}
function drawManhole() {
  const N = 128, c = cv(N, N), g = c.getContext('2d'), r = prng(3);
  g.fillStyle = '#4a4640'; g.fillRect(0, 0, N, N);
  g.fillStyle = '#3a3733'; g.beginPath(); g.arc(64, 64, 63, 0, 6.3); g.fill();
  g.strokeStyle = '#575249'; g.lineWidth = 3; for (const rr of [58, 44, 24]) { g.beginPath(); g.arc(64, 64, rr, 0, 6.3); g.stroke(); }
  g.lineWidth = 2.2; for (let k = 0; k < 24; k++) { const a = k / 24 * 6.283; g.beginPath(); g.moveTo(64 + Math.cos(a) * 26, 64 + Math.sin(a) * 26); g.lineTo(64 + Math.cos(a) * 43, 64 + Math.sin(a) * 43); g.stroke(); }
  for (let k = 0; k < 120; k++) { g.fillStyle = `rgba(${100 + r() * 60},${50 + r() * 25},20,0.35)`; g.fillRect(r() * N, r() * N, 2, 2); }
  return c;
}
function drawAC() {     // front of an AC outdoor unit
  const c = cv(128, 96), g = c.getContext('2d');
  g.fillStyle = '#dcdad2'; g.fillRect(0, 0, 128, 96);
  g.fillStyle = '#2a2a29'; g.beginPath(); g.arc(48, 48, 38, 0, 6.3); g.fill();
  g.strokeStyle = '#8a8984'; g.lineWidth = 2; for (const rr of [36, 28, 20, 12]) { g.beginPath(); g.arc(48, 48, rr, 0, 6.3); g.stroke(); }
  g.beginPath(); g.moveTo(10, 48); g.lineTo(86, 48); g.moveTo(48, 10); g.lineTo(48, 86); g.stroke();
  g.fillStyle = '#c9c7bf'; for (let y = 14; y < 86; y += 6) g.fillRect(96, y, 24, 3);
  g.fillStyle = 'rgba(60,55,45,0.25)'; g.fillRect(0, 84, 128, 12);
  return c;
}
function drawStationSign() {
  const c = cv(512, 192), g = c.getContext('2d');
  g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, 512, 192);
  g.fillStyle = '#1a1a1a'; g.textAlign = 'center';
  g.font = 'bold 66px "Hiragino Sans","Noto Sans JP",sans-serif'; g.fillText('鎌倉高校前', 256, 72);
  g.font = '22px "Hiragino Sans","Noto Sans JP",sans-serif'; g.fillText('かまくらこうこうまえ', 256, 102);
  g.font = '24px Helvetica, Arial, sans-serif'; g.fillText('Kamakura-Kōkōmae', 256, 130);
  g.fillStyle = '#2d6b3c'; g.fillRect(0, 146, 512, 46);
  g.fillStyle = '#ffffff'; g.font = '19px "Hiragino Sans",sans-serif'; g.textAlign = 'left'; g.fillText('← こしごえ  Koshigoe', 14, 176);
  g.textAlign = 'right'; g.fillText('しちりがはま  Shichirigahama →', 498, 176);
  g.strokeStyle = '#9a9a96'; g.lineWidth = 6; g.strokeRect(3, 3, 506, 186);
  return c;
}

// ═════════════════════════════ materials ═══════════════════════════════════
export function makeKit(ctx) {
  const { mat } = ctx;
  const cache = new Map();
  /** shared library material cloned with vertex colours enabled */
  const M = (name, o) => {
    const key = name + (o ? JSON.stringify(o) : '');
    let m = cache.get(key);
    if (!m) { const base = mat(name, o); m = base.clone(); m.vertexColors = true; m.name = name + '~north'; cache.set(key, m); }
    return m;
  };

  const winTex = toTex(drawWindowAtlas(), { wrap: false });
  const [leafC, leafM] = drawLeafAtlas();
  const leafTex = toTex(leafC, { wrap: false }), leafMask = toTex(leafM, { srgb: false, wrap: false });
  const decalTex = toTex(drawDecalAtlas(), { wrap: false });
  const railTex = toTex(drawRail()), meshTex = toTex(drawMesh()), shutterTex = toTex(drawShutter());
  const grateTex = toTex(drawGrate()), circleTex = toTex(drawCirclePaver()), manTex = toTex(drawManhole(), { wrap: false });
  const acTex = toTex(drawAC(), { wrap: false }), signTex = toTex(drawStationSign(), { wrap: false });

  const std = (p) => { const m = new THREE.MeshStandardNodeMaterial(p); return m; };

  // windows: interior atlas behind glossy glass, bottom row emissive (lit rooms)
  const win = std({ roughness: 0.05, metalness: 0 }); win.name = 'north-window';
  win.map = winTex; win.vertexColors = true;
  win.emissiveNode = texture(winTex, uv()).rgb.mul(step(uv().y, 0.25)).mul(2.2);

  // foliage cards: alpha-masked atlas, translucent back-lighting, outward normals on both faces
  const leaf = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.82, metalness: 0 });
  leaf.name = 'north-leaf'; leaf.alphaTest = 0.5; leaf.vertexColors = true;
  leaf.specularIntensity = 0.3;
  leaf.alphaTestNode = float(0.5).sub(smoothstep(8.0, 70.0, positionView.z.negate()).mul(0.3));   // keep distant foliage from thinning out under mipmapping   // waxy but not mirror-like: keeps back-lit hedges green instead of milky
  const lc = texture(leafTex, uv()), lm = texture(leafMask, uv());
  leaf.colorNode = vec4(lc.rgb.mul(vec3(0.74, 0.84, 0.56)), lm.r);   // deeper, more saturated foliage
  leaf.normalNode = normalViewGeometry;
  leaf.thicknessColorNode = lc.rgb.mul(vertexColor().rgb).mul(vec3(0.8, 1.0, 0.25));
  leaf.thicknessDistortionNode = float(0.3);
  leaf.thicknessAmbientNode = float(0.0);
  leaf.thicknessAttenuationNode = float(0.6);
  leaf.thicknessPowerNode = float(4.0);
  leaf.thicknessScaleNode = float(0.9);

  // dense inner foliage (hides the inside of hedges / crowns)
  const core = new THREE.MeshLambertNodeMaterial(); core.name = 'north-foliage-core'; core.vertexColors = true;   // diffuse only: no grazing sheen
  core.colorNode = mix(color(0x13200b), color(0x2f4419), mx_fractal_noise_float(positionWorld.mul(3.3), 3, 2.0, 0.5, 1.0).mul(0.5).add(0.5));

  // weathering decals (vertex colour .r = opacity)
  const mkDecal = (rough, name) => {
    const m = std({ transparent: true, depthWrite: false, roughness: rough, metalness: 0 });
    m.name = name; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const dt = texture(decalTex, uv());
    m.colorNode = dt.rgb; m.opacityNode = dt.a.mul(attribute('color', 'vec3').x);
    return m;
  };
  const decal = mkDecal(0.92, 'north-decal'), decalGloss = mkDecal(0.32, 'north-decal-gloss');

  const alpha = (map, p, name) => { const m = std(p); m.name = name; m.map = map; m.alphaTest = 0.5; m.side = THREE.DoubleSide; m.vertexColors = true; return m; };
  const rail = alpha(railTex, { roughness: 0.38, metalness: 0.6 }, 'north-rail');
  const mesh = alpha(meshTex, { roughness: 0.45, metalness: 0.6 }, 'north-mesh');
  const grate = alpha(grateTex, { roughness: 0.62, metalness: 0.55 }, 'north-grate'); grate.side = THREE.FrontSide;
  const shutter = std({ roughness: 0.45, metalness: 0.3 }); shutter.name = 'north-shutter'; shutter.map = shutterTex; shutter.vertexColors = true;
  const alu = std({ color: 0xbec2c3, roughness: 0.34, metalness: 0.72 }); alu.name = 'north-alu'; alu.vertexColors = true;
  const acFront = std({ roughness: 0.5, metalness: 0 }); acFront.name = 'north-ac'; acFront.map = acTex; acFront.vertexColors = true;
  const circle = std({ roughness: 0.86, metalness: 0 }); circle.name = 'north-circle-paver'; circle.map = circleTex; circle.vertexColors = true;
  const manhole = std({ roughness: 0.5, metalness: 0.65 }); manhole.name = 'north-manhole'; manhole.map = manTex; manhole.vertexColors = true;
  const sign = std({ roughness: 0.5, metalness: 0 }); sign.name = 'north-sign'; sign.map = signTex;
  const dark = std({ color: 0x0c0c0c, roughness: 0.9, metalness: 0 }); dark.name = 'north-dark'; dark.vertexColors = true;
  const glass = M('glass-clear');

  return {
    M, LEAF, DEC,
    mats: { win, leaf, core, decal, decalGloss, rail, mesh, grate, shutter, alu, acFront, circle, manhole, sign, dark, glass },
    tex: { winTex, leafTex, decalTex }
  };
}
