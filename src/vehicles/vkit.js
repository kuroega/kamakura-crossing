// ─────────────────────────────────────────────────────────────────────────────
//  vkit — small geometry toolkit for the vehicle package (train + traffic).
//   • GeoBuilder: accumulates triangles with per-vertex attributes (color, pbr…)
//     so one draw call can carry many differently-shaded parts.
//   • emitGrid: parametric surface → quads, analytic-ish normals, auto winding.
//   • 2D helpers (rounded rects, triangulation) for window/door openings.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _n = new THREE.Vector3(), _m3 = new THREE.Matrix3();
const _col = new THREE.Color();

export const D2R = Math.PI / 180;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/** hex / [r,g,b] (sRGB hex → linear, arrays taken as linear) */
export function rgb(c) {
  if (Array.isArray(c)) return c;
  _col.set(c);
  return [_col.r, _col.g, _col.b];
}

export class GeoBuilder {
  /** attrs: { uv:2, color:3|4, pbr:4, ... } — every vertex gets the current values */
  constructor(attrs = {}) {
    this.sizes = { ...attrs };
    this.data = { position: [], normal: [] };
    this.cur = {};
    for (const [k, n] of Object.entries(attrs)) { this.data[k] = []; this.cur[k] = new Array(n).fill(k === 'color' ? 1 : 0); }
  }
  get count() { return this.data.position.length / 3; }
  /** set({ color: 0xffffff | [r,g,b], pbr: [r,m,e,x], uv: [u,v], ... }) ; partial pbr via rough/metal/emis/aux */
  set(o) {
    for (const k in o) {
      const v = o[k];
      if (k === 'color' && this.cur.color) {
        const c = rgb(v); this.cur.color[0] = c[0]; this.cur.color[1] = c[1]; this.cur.color[2] = c[2];
        if (c.length > 3 && this.cur.color.length > 3) this.cur.color[3] = c[3];
      } else if (k === 'rough' && this.cur.pbr) this.cur.pbr[0] = v;
      else if (k === 'metal' && this.cur.pbr) this.cur.pbr[1] = v;
      else if (k === 'emis' && this.cur.pbr) this.cur.pbr[2] = v;
      else if (k === 'aux' && this.cur.pbr) this.cur.pbr[3] = v;
      else if (k === 'alpha' && this.cur.color && this.cur.color.length > 3) this.cur.color[3] = v;
      else if (this.cur[k]) { for (let i = 0; i < this.cur[k].length; i++) this.cur[k][i] = v[i] ?? 0; }
    }
    return this;
  }
  /** shorthand for the usual pbr layout [rough, metal, emis, aux] */
  mat(color, rough = 0.6, metal = 0, emis = 0, aux = 0) { return this.set({ color, pbr: [rough, metal, emis, aux] }); }
  vert(p, n, uv) {
    const d = this.data;
    d.position.push(p.x, p.y, p.z);
    d.normal.push(n.x, n.y, n.z);
    for (const k in this.cur) {
      if (k === 'uv' && uv) { d.uv.push(uv[0], uv[1]); continue; }
      const c = this.cur[k];
      for (let i = 0; i < c.length; i++) d[k].push(c[i]);
    }
  }
  /** triangle; winding is fixed so that the face agrees with the supplied normals */
  tri(a, b, c, na, nb, nc, ua, ub, uc) {
    _a.subVectors(b, a); _b.subVectors(c, a); _n.crossVectors(_a, _b);
    _c.copy(na).add(nb).add(nc);
    if (_n.dot(_c) < 0) { this.vert(a, na, ua); this.vert(c, nc, uc); this.vert(b, nb, ub); }
    else { this.vert(a, na, ua); this.vert(b, nb, ub); this.vert(c, nc, uc); }
  }
  quad(a, b, c, d, na, nb, nc, nd, ua, ub, uc, ud) {
    this.tri(a, b, c, na, nb, nc, ua, ub, uc);
    this.tri(a, c, d, na, nc, nd, ua, uc, ud);
  }
  /** flat-shaded polygon fan helper (convex) */
  flat(pts, n, uvs) {
    for (let i = 1; i < pts.length - 1; i++) this.tri(pts[0], pts[i], pts[i + 1], n, n, n, uvs?.[0], uvs?.[i], uvs?.[i + 1]);
  }
  /** merge an existing BufferGeometry (indexed or not) with matrix; uv copied when present */
  add(g, matrix, opts = {}) {
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    if (!nor) g.computeVertexNormals();
    const N = g.attributes.normal;
    if (matrix) _m3.getNormalMatrix(matrix);
    const idx = g.index ? g.index.array : null;
    const cnt = idx ? idx.length : pos.count;
    const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const Nn = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const U = [[0, 0], [0, 0], [0, 0]];
    const flip = matrix ? matrix.determinant() < 0 : false;
    for (let i = 0; i < cnt; i += 3) {
      for (let k = 0; k < 3; k++) {
        const vi = idx ? idx[i + k] : i + k;
        P[k].fromBufferAttribute(pos, vi); Nn[k].fromBufferAttribute(N, vi);
        if (matrix) { P[k].applyMatrix4(matrix); Nn[k].applyMatrix3(_m3).normalize(); }
        if (opts.flipNormals) Nn[k].negate();
        if (uv) { U[k][0] = uv.getX(vi); U[k][1] = uv.getY(vi); }
      }
      const o = flip ? [0, 2, 1] : [0, 1, 2];
      for (const k of o) this.vert(P[k], Nn[k], uv ? U[k] : undefined);
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    const d = this.data;
    g.setAttribute('position', new THREE.Float32BufferAttribute(d.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(d.normal, 3));
    for (const k in this.cur) g.setAttribute(k, new THREE.Float32BufferAttribute(d[k], this.cur[k].length));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}

/**
 * Parametric surface F(u,v,out) sampled on us × vs. pick(i,j) → builder|null for each cell.
 * hint(p,out) gives an outward direction used to orient normals.  uvFn(u,v) optional.
 */
export function emitGrid(F, us, vs, pick, hint, uvFn) {
  const nu = us.length, nv = vs.length;
  const P = [], N = [];
  const t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), q0 = new THREE.Vector3(), q1 = new THREE.Vector3(), h = new THREE.Vector3();
  const u0 = us[0], u1 = us[nu - 1], v0 = vs[0], v1 = vs[nv - 1];
  const eu = Math.abs(u1 - u0) * 1e-4 + 1e-7, ev = Math.abs(v1 - v0) * 1e-4 + 1e-7;
  const lo = (a, b) => Math.min(a, b), hi = (a, b) => Math.max(a, b);
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const u = us[i], v = vs[j];
      const p = new THREE.Vector3(); F(u, v, p);
      const ua = clamp(u - eu, lo(u0, u1), hi(u0, u1)), ub = clamp(u + eu, lo(u0, u1), hi(u0, u1));
      const va = clamp(v - ev, lo(v0, v1), hi(v0, v1)), vb = clamp(v + ev, lo(v0, v1), hi(v0, v1));
      F(ub, v, q1); F(ua, v, q0); t1.subVectors(q1, q0);
      F(u, vb, q1); F(u, va, q0); t2.subVectors(q1, q0);
      const n = new THREE.Vector3().crossVectors(t1, t2);
      hint(p, h);
      if (n.lengthSq() < 1e-14) n.copy(h);
      n.normalize();
      if (n.dot(h) < 0) n.negate();
      P.push(p); N.push(n);
    }
  }
  const at = (i, j) => j * nu + i;
  for (let j = 0; j < nv - 1; j++) {
    for (let i = 0; i < nu - 1; i++) {
      const b = pick(i, j, (us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2);
      if (!b) continue;
      const a00 = at(i, j), a10 = at(i + 1, j), a11 = at(i + 1, j + 1), a01 = at(i, j + 1);
      const uv = uvFn ? [uvFn(us[i], vs[j]), uvFn(us[i + 1], vs[j]), uvFn(us[i + 1], vs[j + 1]), uvFn(us[i], vs[j + 1])] : [];
      b.quad(P[a00], P[a10], P[a11], P[a01], N[a00], N[a10], N[a11], N[a01], uv[0], uv[1], uv[2], uv[3]);
    }
  }
  return { P, N, nu, nv };
}

/** rounded rectangle, CCW, as [[x,y],…] */
export function roundRect(x0, x1, y0, y1, r, seg = 5) {
  r = Math.max(0.0005, Math.min(r, (x1 - x0) / 2 - 1e-4, (y1 - y0) / 2 - 1e-4));
  const pts = [];
  const cs = [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]];
  for (const [cx, cy, a0] of cs) for (let k = 0; k <= seg; k++) { const a = (a0 + 90 * k / seg) * D2R; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return pts;
}

/** triangulate a 2D contour with holes → list of [a,b,c] point triples ([x,y] arrays) */
export function triangulate2D(contour, holes = []) {
  const toV = (a) => a.map(([x, y]) => new THREE.Vector2(x, y));
  const c = toV(contour), hs = holes.map(toV);
  const tris = THREE.ShapeUtils.triangulateShape(c, hs);
  const all = [...contour, ...holes.flat()];
  return tris.map(([a, b, cc]) => [all[a], all[b], all[cc]]);
}

/** add 2D triangles mapped to 3D by map(x,y) → {p, n} */
export function addMapped(builder, tris, map, uvFn) {
  for (const [a, b, c] of tris) {
    const A = map(a[0], a[1]), B = map(b[0], b[1]), C = map(c[0], c[1]);
    builder.tri(A.p, B.p, C.p, A.n, B.n, C.n, uvFn?.(a), uvFn?.(b), uvFn?.(c));
  }
}

/** a strip between two equal-length 2D polylines (closed loops) mapped with mapA / mapB */
export function addLoft(builder, loopA, loopB, mapA, mapB, closed = true, nFn) {
  const n = loopA.length;
  const lim = closed ? n : n - 1;
  for (let i = 0; i < lim; i++) {
    const j = (i + 1) % n;
    const a = mapA(...loopA[i]), b = mapA(...loopA[j]), c = mapB(...loopB[j]), d = mapB(...loopB[i]);
    const nn = nFn ? nFn(loopA[i], loopA[j]) : null;
    builder.quad(a.p, b.p, c.p, d.p, nn || a.n, nn || b.n, nn || c.n, nn || d.n);
  }
}

/** matrix helper */
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export function M(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx, order = 'XYZ') {
  _e.set(rx, ry, rz, order); _q.setFromEuler(_e); _s.set(sx, sy, sz); _p.set(x, y, z);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

/** cylinder from a to b (Vector3) → matrix + geometry ready for builder.add */
export function cylAB(b, a, c, r, seg = 8, r2 = r, caps = true) {
  const dir = new THREE.Vector3().subVectors(c, a);
  const len = dir.length();
  if (len < 1e-5) return;
  const g = new THREE.CylinderGeometry(r2, r, len, seg, 1, !caps);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, c).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  b.add(g, m);
}

/** rounded box (extruded rounded rect) — w along x, h along y, d along z */
export function roundBox(w, h, d, r = 0.03, seg = 2) {
  const s = new THREE.Shape();
  const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2;
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3);
  s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1); s.lineTo(x0 + r, y1);
  s.quadraticCurveTo(x0, y1, x0, y1 - r); s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: seg });
  g.translate(0, 0, -d / 2);
  return g;
}

/** canvas helper (no dependency on geom.canvasTexture so helpers stay self-contained) */
export function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
