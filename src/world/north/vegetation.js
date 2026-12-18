// ─────────────────────────────────────────────────────────────────────────────
//  north/vegetation.js — hedges, shrubs, garden trees, black pines, palms and
//  weeds built from alpha-masked leaf cards around dark "core" volumes.
//  Cards get outward (volumetric) shading normals so a bush reads as a mass of
//  leaves, not a pile of flat quads; the leaf material is translucent (SSS)
//  so the low back-light from the sea makes the foliage glow.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { V, C, cylBetween, segBox, paint, lerp } from './kit.js';

class Cards {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  quad(cx, cy, cz, ax, ay, nrm, rect, col, flip = false) {
    const b = this.p.length / 3;
    const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [sx, sy] of cs) {
      this.p.push(cx + ax.x * sx + ay.x * sy, cy + ax.y * sx + ay.y * sy, cz + ax.z * sx + ay.z * sy);
      this.n.push(nrm.x, nrm.y, nrm.z);
      this.u.push(((sx < 0) !== flip) ? rect[0] : rect[2], sy < 0 ? rect[1] : rect[3]);
      this.c.push(col.r, col.g, col.b);
    }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  /** quad from 4 explicit corners (for strips) */
  quad4(p0, p1, p2, p3, n0, n1, uv, col) {
    const b = this.p.length / 3;
    for (const p of [p0, p1, p2, p3]) { this.p.push(p.x, p.y, p.z); this.c.push(col.r, col.g, col.b); }
    for (const n of [n0, n0, n1, n1]) this.n.push(n.x, n.y, n.z);
    this.u.push(...uv);
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.p.length / 3 > 65000 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _cn = new THREE.Vector3(), _r = new THREE.Vector3(), _sn = new THREE.Vector3(), _p = new THREE.Vector3();

export function makeVegetation(ctx, K) {
  const { geom } = ctx;
  const { mats, LEAF, M } = K;
  const bark = M('wood-old');
  let cards = new Cards();
  let coreGeos = [], barkGeos = [];

  function card(r, px, py, pz, sn, size, rect, col, spread = 0.75, upBias = 0.3) {
    _cn.set(sn.x + (r() - 0.5) * spread * 2, sn.y + (r() - 0.5) * spread * 2, sn.z + (r() - 0.5) * spread * 2).normalize();
    _r.set(r() - 0.5, r() - 0.5, r() - 0.5);
    _a.crossVectors(_cn, _r).normalize().multiplyScalar(size * 0.5);
    _b.crossVectors(_cn, _a).normalize().multiplyScalar(size * 0.5);
    const shade = _p.copy(sn).addScaledVector(UP, upBias).normalize();
    cards.quad(px, py, pz, _a, _b, shade, rect, col, r() < 0.5);
  }
  const tintJit = (t, r, k = 0.28, extra = 1) => C(t.r * (1 - k / 2 + k * r()) * extra, t.g * (1 - k / 2 + k * r()) * extra, t.b * (1 - k / 2 + k * r()) * extra);

  /** trimmed hedge along a→b */
  function hedge({ ax, az, bx, bz, y0, h = 0.9, w = 0.8, tint = C(1), seed = 1, density = 24, size = 0.36, rect = LEAF.small, wobble = 0.08 }) {
    const r = geom.rng(seed);
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, px = -uz, pz = ux;
    coreGeos.push(paint(segBox(ax, az, bx, bz, y0, y0 + h - 0.07, Math.max(0.1, w - 0.16)), C(tint.r * 0.9, tint.g * 0.9, tint.b * 0.9)));
    const topY = (t) => y0 + h + Math.sin(t * 1.7 + seed) * wobble * 0.5 + Math.sin(t * 0.43 + seed * 2) * wobble;
    const nTop = Math.round(L * w * density), nSide = Math.round(L * h * density);
    for (let k = 0; k < nTop; k++) {
      const t = r() * L, s = (r() - 0.5) * w;
      _sn.set(px * s * 0.6, 1, pz * s * 0.6).normalize();
      card(r, ax + ux * t + px * s, topY(t) - r() * 0.07, az + uz * t + pz * s, _sn, size * (0.75 + 0.5 * r()), rect, tintJit(tint, r, 0.3, 0.97));
    }
    for (const side of [-1, 1]) for (let k = 0; k < nSide; k++) {
      const t = r() * L, yy = y0 + 0.06 + r() * (topY(t) - y0 - 0.06), off = side * (w / 2 + (r() - 0.45) * 0.07);
      _sn.set(px * side, 0.15, pz * side).normalize();
      card(r, ax + ux * t + px * off, yy, az + uz * t + pz * off, _sn, size * (0.75 + 0.5 * r()), rect, tintJit(tint, r, 0.3, 0.95));
    }
    for (const [ex, ez, s] of [[ax, az, -1], [bx, bz, 1]]) for (let k = 0; k < Math.round(w * h * density); k++) {
      const q = (r() - 0.5) * w, yy = y0 + r() * h;
      _sn.set(ux * s, 0.1, uz * s).normalize();
      card(r, ex + ux * s * 0.04 + px * q, yy, ez + uz * s * 0.04 + pz * q, _sn, size, rect, tintJit(tint, r));
    }
  }

  /** irregular bush (ellipsoid) */
  function shrub({ x, y, z, r: R = 0.7, h = 1.1, tint = C(1), seed = 1, density = 26, size = 0.4, rect = LEAF.small, core = true, upBias = 0.25 }) {
    const r = geom.rng(seed), ry = h / 2, cy = y + ry;
    const n = Math.min(500, Math.max(10, Math.round(density * 2 * Math.PI * R * (R + ry) * 0.8)));
    if (core) {   // darker inner shell of cards: depth without a solid ball
      const nIn = Math.round(n * 0.45), ct = C(tint.r * 0.5, tint.g * 0.56, tint.b * 0.42);
      for (let k = 0; k < nIn; k++) {
        const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u), f = 0.45 + 0.35 * r();
        const dxx = s * Math.cos(a), dzz = s * Math.sin(a);
        _sn.set(dxx / R, u / ry, dzz / R).normalize();
        card(r, x + dxx * R * f, Math.max(y + 0.05, cy + u * ry * f), z + dzz * R * f, _sn, size * 1.15, rect, tintJit(ct, r, 0.3), 0.9, upBias);
      }
    }
    for (let k = 0; k < n; k++) {
      const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      let dyy = u; if (dyy < -0.35) dyy = -dyy * 0.4;
      const dxx = s * Math.cos(a), dzz = s * Math.sin(a), f = 0.88 + 0.2 * r();
      const px = x + dxx * R * f, py = cy + dyy * ry * f, pz = z + dzz * R * f;
      if (py < y + 0.04) continue;
      _sn.set(dxx / R, dyy / ry, dzz / R).normalize();
      card(r, px, py, pz, _sn, size * (0.75 + 0.5 * r()), rect, tintJit(tint, r, 0.3, 0.92 + 0.16 * Math.max(0, dyy)), 0.75, upBias);
    }
  }

  /** garden / street tree; kind 'broad' | 'pine' */
  function tree({ x, y, z, h = 6, crown = 2.4, trunk = 0.15, seed = 1, tint = C(1), kind = 'broad', lean = 0.3 }) {
    const r = geom.rng(seed);
    const la = r() * Math.PI * 2, lx = Math.cos(la) * lean, lz = Math.sin(la) * lean;
    const base = V(x, y - 0.1, z), mid = V(x + lx * 0.5, y + h * 0.3, z + lz * 0.5), top = V(x + lx, y + h * (kind === 'pine' ? 0.72 : 0.55), z + lz);
    barkGeos.push(cylBetween(base, mid, trunk * 1.15, trunk * 0.9, 7, false), cylBetween(mid, top, trunk * 0.9, trunk * 0.6, 7, false));
    const nC = kind === 'pine' ? 5 + Math.floor(r() * 3) : 5 + Math.floor(r() * 3);
    for (let k = 0; k < nC; k++) {
      const a = r() * Math.PI * 2, d = crown * (kind === 'pine' ? 0.35 + 0.55 * r() : 0.2 + 0.45 * r());
      const cyy = kind === 'pine' ? y + h * (0.55 + 0.42 * (k / nC)) : y + h * (0.55 + 0.33 * r());
      const c = V(top.x + Math.cos(a) * d, cyy, top.z + Math.sin(a) * d);
      const rc = crown * (kind === 'pine' ? 0.38 + 0.18 * r() : 0.42 + 0.22 * r());
      const from = kind === 'pine' ? V(lerp(base.x, top.x, (cyy - y) / h), Math.min(cyy - 0.2, top.y + 1), lerp(base.z, top.z, (cyy - y) / h)) : top;
      barkGeos.push(cylBetween(from, V(lerp(from.x, c.x, 0.85), lerp(from.y, c.y, 0.85), lerp(from.z, c.z, 0.85)), trunk * 0.5, trunk * 0.22, 5, false));
      if (kind === 'pine') shrub({ x: c.x, y: c.y - rc * 0.22, z: c.z, r: rc, h: rc * 0.45, tint: C(tint.r * 0.8, tint.g * 0.85, tint.b * 0.8), seed: seed * 13 + k, density: 14, size: 0.55, rect: LEAF.pine, upBias: 0.5 });
      else shrub({ x: c.x, y: c.y - rc * 0.8, z: c.z, r: rc, h: rc * 1.6, tint, seed: seed * 13 + k, density: 10, size: 0.75, rect: LEAF.big });
    }
  }

  /** palm (Washingtonia/Phoenix-like): tall trunk, arching pinnate fronds + dead skirt */
  function palm({ x, y, z, h = 8, seed = 1, lean = [0.5, 0.2], fronds = 28, tint = C(1) }) {
    const r = geom.rng(seed), N = 8, P = [];
    for (let k = 0; k <= N; k++) { const t = k / N; P.push(V(x + lean[0] * Math.pow(t, 1.6), y - 0.1 + h * t, z + lean[1] * Math.pow(t, 1.6))); }
    for (let k = 0; k < N; k++) {
      const r0 = (k === 0 ? 0.36 : 0.27 - 0.07 * k / N), r1 = 0.27 - 0.07 * (k + 1) / N;
      barkGeos.push(paint(cylBetween(P[k], P[k + 1], r0, r1, 9, false), C(0.78, 0.72, 0.64)));
    }
    const T = P[N];
    const knob = new THREE.IcosahedronGeometry(0.4, 1); knob.scale(1, 0.9, 1); knob.translate(T.x, T.y + 0.1, T.z);
    coreGeos.push(paint(knob, C(0.9, 0.75, 0.5)));
    const strip = (e0, phi, L, rect, col, grav, w0) => {
      const S = 5; let q = V(T.x, T.y + 0.15, T.z); const pts = [q.clone()], dirs = [];
      for (let k = 1; k <= S; k++) {
        const d = V(Math.cos(e0) * Math.cos(phi), Math.sin(e0) - grav * Math.pow(k / S, 1.4), Math.cos(e0) * Math.sin(phi)).normalize();
        q = q.clone().addScaledVector(d, L / S); pts.push(q); dirs.push(d);
      }
      const side = V(-Math.sin(phi), 0, Math.cos(phi));
      for (let k = 0; k < S; k++) {
        const hw0 = w0 * (k === 0 ? 0.35 : 1 - 0.55 * k / S), hw1 = w0 * (1 - 0.55 * (k + 1) / S);
        const n0 = V().crossVectors(side, dirs[k]).normalize(); if (n0.y < 0) n0.negate(); n0.addScaledVector(UP, 0.6).normalize();
        const u0 = lerp(rect[0], rect[2], k / S), u1 = lerp(rect[0], rect[2], (k + 1) / S);
        const vm = (rect[1] + rect[3]) / 2, k0 = 0.55 * hw0, k1 = 0.55 * hw1;   // keeled (V-shaped) frond: readable from the side
        const L0 = pts[k].clone().addScaledVector(side, -hw0).addScaledVector(n0, k0), L1 = pts[k + 1].clone().addScaledVector(side, -hw1).addScaledVector(n0, k1);
        const R0 = pts[k].clone().addScaledVector(side, hw0).addScaledVector(n0, k0), R1 = pts[k + 1].clone().addScaledVector(side, hw1).addScaledVector(n0, k1);
        cards.quad4(L0, L1, pts[k + 1], pts[k], n0, n0, [u0, rect[1], u1, rect[1], u1, vm, u0, vm], col);
        cards.quad4(pts[k], pts[k + 1], R1, R0, n0, n0, [u0, vm, u1, vm, u1, rect[3], u0, rect[3]], col);
      }
    };
    for (let i = 0; i < fronds; i++) {
      const t = i / fronds, phi = i * 2.39996 + r() * 0.3, e0 = lerp(1.05, -0.45, t) + (r() - 0.5) * 0.25;
      strip(e0, phi, 2.6 + r() * 0.9, LEAF.frond, tintJit(tint, r, 0.25), 0.55 + 0.5 * t, 0.62);
    }
    for (let i = 0; i < 7; i++) strip(-1.25 - r() * 0.2, r() * 6.28, 1.6 + r() * 0.5, LEAF.frondDry, C(0.9, 0.85, 0.8), 0.2, 0.32);
  }

  /** crossed-quad weed / grass tufts. pts: [[x,y,z,scale?], …] */
  function tufts(pts, { h = 0.32, tint = C(0.62, 0.66, 0.45), seed = 7, rect = LEAF.grass } = {}) {
    const r = geom.rng(seed);
    for (const p of pts) {
      const hh = h * (p[3] ?? 1) * (0.6 + 0.8 * r()), a0 = r() * Math.PI;
      const col = tintJit(tint, r, 0.35);
      for (let q = 0; q < 2; q++) {
        const ang = a0 + q * Math.PI / 2, cx = Math.cos(ang), cz = Math.sin(ang);
        _a.set(cx * hh * 0.55, 0, cz * hh * 0.55); _b.set(0, hh / 2, 0);
        _sn.set(-cz * 0.35, 1, cx * 0.35).normalize();
        cards.quad(p[0], p[1] + hh / 2 - 0.03, p[2], _a, _b, _sn, rect, col, r() < 0.5);
      }
    }
  }

  /** scatter tufts along a polyline (wall bases, curbs) */
  function weedsAlong(ax, az, bx, bz, yFn, { n = 10, off = 0, h = 0.3, seed = 3, tint } = {}) {
    const r = geom.rng(seed), pts = [];
    const L = Math.hypot(bx - ax, bz - az), px = -(bz - az) / L, pz = (bx - ax) / L;
    for (let k = 0; k < n; k++) {
      const t = r(), x = ax + (bx - ax) * t + px * off, z = az + (bz - az) * t + pz * off;
      pts.push([x, yFn(x, z), z, 0.6 + r() * 0.8]);
    }
    tufts(pts, { h, seed: seed + 1, tint: tint || C(0.58, 0.62, 0.42) });
  }

  /** flush accumulated foliage into a Builder */
  function flush(B) {
    if (cards.p.length) B.add(cards.geometry(), mats.leaf, null, true);
    for (const g of coreGeos) B.add(g, mats.core, null, false);
    for (const g of barkGeos) B.add(g, bark, g.attributes.color ? null : C(0.62, 0.58, 0.54), true);
    cards = new Cards(); coreGeos = []; barkGeos = [];
  }

  return { hedge, shrub, tree, palm, tufts, weedsAlong, flush };
}
