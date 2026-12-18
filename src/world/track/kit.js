// ─────────────────────────────────────────────────────────────────────────────
//  Small geometry / material kit shared by world/track.js and world/south.js
//   • Mesher + sweep(): profile sweeps (rails, walls, curbs, ballast bed…) with
//     crease-aware normals and UVs in metres, optional end caps.
//   • derive(): wraps a shared library material with extra TSL weathering while
//     keeping whatever the library provides (procedural noise now, PBR maps later).
//   • rock geometry, instanced-mesh helper, walkable helper.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  materialColor, materialRoughness, materialMetalness, materialNormal, vec3, vec4, cameraViewMatrix
} from 'three/tsl';

// ── geometry accumulator ────────────────────────────────────────────────────
export class Mesher {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.idx = []; }
  get n() { return this.pos.length / 3; }
  v(x, y, z, nx, ny, nz, u = 0, w = 0) {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.uv.push(u, w); return this.n - 1;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  /** a,b = consecutive path samples of profile point k; c,d = same for k+1 */
  quad(a, b, c, d) { this.idx.push(a, c, b, b, c, d); }
  /** planar quad from 4 corners given counter-clockwise when seen from the front */
  face(p0, p1, p2, p3, uvScale = 1) {
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const L1 = Math.hypot(...e1) * uvScale, L2 = Math.hypot(...e2) * uvScale;
    const a = this.v(...p0, nx, ny, nz, 0, 0), b = this.v(...p1, nx, ny, nz, L1, 0);
    const c = this.v(...p2, nx, ny, nz, L1, L2), d = this.v(...p3, nx, ny, nz, 0, L2);
    this.idx.push(a, b, c, a, c, d);
  }
  /** axis-aligned box (optionally rotated about Y around its centre), skip faces with flags */
  box(cx, cy, cz, sx, sy, sz, { rotY = 0, skipBottom = false, skipTop = false } = {}) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, c = Math.cos(rotY), s = Math.sin(rotY);
    const P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const p = [P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz), P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)];
    this.face(p[4], p[5], p[6], p[7]);           // +z
    this.face(p[1], p[0], p[3], p[2]);           // -z
    this.face(p[5], p[1], p[2], p[6]);           // +x
    this.face(p[0], p[4], p[7], p[3]);           // -x
    if (!skipTop) this.face(p[7], p[6], p[2], p[3]);    // +y
    if (!skipBottom) this.face(p[0], p[1], p[5], p[4]); // -y
  }
  /** quad with the winding chosen so that its normal agrees with nWanted */
  faceAuto(p0, p1, p2, p3, nWanted) {
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (n[0] * nWanted[0] + n[1] * nWanted[1] + n[2] * nWanted[2] >= 0) this.face(p0, p1, p2, p3); else this.face(p0, p3, p2, p1);
  }
  /**
   * Prism: polygon (array of [a,b]) in the plane of two world axes extruded along the third.
   * axis 'z': poly = [x,y], from z0 to z1.  axis 'x': poly = [z,y], from x0 to x1.
   * caps: [cap at a0, cap at a1] booleans.
   */
  prism(poly, axis, a0, a1, caps = [true, true]) {
    const P = (q, a) => (axis === 'z' ? [q[0], q[1], a] : [a, q[1], q[0]]);
    let area = 0;
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1]; }
    const ccw = area > 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const d0 = q[0] - p[0], d1 = q[1] - p[1];
      let o0 = ccw ? d1 : -d1, o1 = ccw ? -d0 : d0;            // outward normal in polygon plane
      const nW = axis === 'z' ? [o0, o1, 0] : [0, o1, o0];
      this.faceAuto(P(p, a0), P(q, a0), P(q, a1), P(p, a1), nW);
    }
    const contour = poly.map((p) => new THREE.Vector2(p[0], p[1]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    [[a0, caps[0], -1], [a1, caps[1], 1]].forEach(([a, on, sg]) => {
      if (!on) return;
      const nW = axis === 'z' ? [0, 0, sg] : [sg, 0, 0];
      const base = this.n;
      for (const p of poly) this.v(...P(p, a), ...nW, p[0], p[1]);
      for (const [i, j, k] of tris) {
        const A = P(poly[i], a), Bp = P(poly[j], a), Cp = P(poly[k], a);
        const e1 = [Bp[0] - A[0], Bp[1] - A[1], Bp[2] - A[2]], e2 = [Cp[0] - A[0], Cp[1] - A[1], Cp[2] - A[2]];
        const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        if (c[0] * nW[0] + c[1] * nW[1] + c[2] * nW[2] >= 0) this.tri(base + i, base + j, base + k); else this.tri(base + i, base + k, base + j);
      }
    });
  }
  /** flat polygon in the XZ plane (array of [x,z]) with height fn(x,z) → y, facing up */
  polyXZ(poly, hf) {
    const contour = poly.map((p) => new THREE.Vector2(p[0], p[1]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const base = this.n;
    for (const [x, z] of poly) this.v(x, hf(x, z), z, 0, 1, 0, x, z);
    for (const [i, j, k] of tris) {
      const A = poly[i], Bp = poly[j], Cp = poly[k];
      const cy = (Bp[1] - A[1]) * (Cp[0] - A[0]) - (Bp[0] - A[0]) * (Cp[1] - A[1]);   // y of (B−A)×(C−A)
      if (cy >= 0) this.tri(base + i, base + j, base + k); else this.tri(base + i, base + k, base + j);
    }
  }
  /** generic hexahedron from 8 corners: bottom 0-3 (ccw from above), top 4-7 */
  hexa(p) {
    this.face(p[0], p[1], p[5], p[4]); this.face(p[1], p[2], p[6], p[5]);
    this.face(p[2], p[3], p[7], p[6]); this.face(p[3], p[0], p[4], p[7]);
    this.face(p[4], p[5], p[6], p[7]); this.face(p[3], p[2], p[1], p[0]);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ── frames for sweeps ───────────────────────────────────────────────────────
/** frames along +X at the given stations; profile s → +Z (offset z0), t → +Y (offset y0) */
export function framesX(xs, y0 = 0, z0 = 0) {
  return xs.map((x) => ({ o: [x, y0, z0], r: [0, 0, 1], u: [0, 1, 0], t: [1, 0, 0], d: x }));
}
/** frames along a polyline of [x,y,z] points; r = tangent × up (profile s points to the right of travel) */
export function framesPath(pts) {
  const out = []; let d = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[2] - a[2]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    if (i > 0) d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]);
    out.push({ o: pts[i], r: [-tz, 0, tx], u: [0, 1, 0], t: [tx, 0, tz], d });
  }
  return out;
}

const norm2 = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

/**
 * Sweep a 2D profile ([s,t] points; s → frame.r, t → frame.u) along frames.
 * Closed profiles must run CLOCKWISE in (s right, t up) for outward normals.
 * profile may be a function (frameIndex, frame) → points (same count every frame).
 */
export function sweep(M, profile, frames, { closed = false, crease = 35, caps = false, vOff = 0 } = {}) {
  const P = (fi) => (typeof profile === 'function' ? profile(fi, frames[fi]) : profile);
  const nF = frames.length, np = P(0).length, nseg = closed ? np : np - 1;
  const cosC = Math.cos(crease * Math.PI / 180);
  const base = [];
  for (let fi = 0; fi < nF; fi++) {
    const f = frames[fi], pts = P(fi);
    const segN = [], segL = [];
    for (let j = 0; j < nseg; j++) {
      const a = pts[j], b = pts[(j + 1) % np];
      const ds = b[0] - a[0], dt = b[1] - a[1], L = Math.hypot(ds, dt) || 1e-9;
      segN.push([-dt / L, ds / L]); segL.push(L);
    }
    base.push(M.n);
    let v = vOff;
    for (let j = 0; j < nseg; j++) {
      const a = pts[j], b = pts[(j + 1) % np], n = segN[j];
      const prev = (j > 0 || closed) ? segN[(j - 1 + nseg) % nseg] : null;
      const next = (j < nseg - 1 || closed) ? segN[(j + 1) % nseg] : null;
      const nA = prev && prev[0] * n[0] + prev[1] * n[1] > cosC ? norm2(prev[0] + n[0], prev[1] + n[1]) : n;
      const nB = next && next[0] * n[0] + next[1] * n[1] > cosC ? norm2(next[0] + n[0], next[1] + n[1]) : n;
      for (const [p, nn, vv] of [[a, nA, v], [b, nB, v + segL[j]]]) {
        const x = f.o[0] + f.r[0] * p[0] + f.u[0] * p[1], y = f.o[1] + f.r[1] * p[0] + f.u[1] * p[1], z = f.o[2] + f.r[2] * p[0] + f.u[2] * p[1];
        let nx = f.r[0] * nn[0] + f.u[0] * nn[1], ny = f.r[1] * nn[0] + f.u[1] * nn[1], nz = f.r[2] * nn[0] + f.u[2] * nn[1];
        const l = Math.hypot(nx, ny, nz) || 1;
        M.v(x, y, z, nx / l, ny / l, nz / l, f.d, vv);
      }
      v += segL[j];
    }
  }
  for (let fi = 0; fi < nF - 1; fi++) for (let j = 0; j < nseg; j++) {
    const a = base[fi] + 2 * j, c = a + 1, b = base[fi + 1] + 2 * j, d = b + 1;
    M.quad(a, b, c, d);
  }
  if (caps) { cap(M, P(0), frames[0], -1); cap(M, P(nF - 1), frames[nF - 1], 1); }
}

/** flat cap of a closed outline at a frame; sign −1 → faces backwards along the path */
export function cap(M, pts, f, sign) {
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const nx = f.t[0] * sign, ny = f.t[1] * sign, nz = f.t[2] * sign;
  const base = M.n;
  for (const p of pts) {
    M.v(f.o[0] + f.r[0] * p[0] + f.u[0] * p[1], f.o[1] + f.r[1] * p[0] + f.u[1] * p[1], f.o[2] + f.r[2] * p[0] + f.u[2] * p[1], nx, ny, nz, p[0], p[1]);
  }
  const P = M.pos;
  for (const [i, j, k] of tris) {
    const a = (base + i) * 3, b = (base + j) * 3, c = (base + k) * 3;
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
    if (cx * nx + cy * ny + cz * nz >= 0) M.tri(base + i, base + j, base + k); else M.tri(base + i, base + k, base + j);
  }
}

/** stations from a to b: fine spacing near |x|<near, growing geometrically beyond */
export function stations(a, b, fine = 1, near = 60, grow = 0.15, maxStep = 50) {
  const xs = [a];
  let x = a;
  while (x < b - 1e-6) {
    const ax = Math.min(Math.abs(x), Math.abs(Math.min(b, x + fine)));
    const d = ax < near ? fine : Math.min(maxStep, fine + (ax - near) * grow);
    x = Math.min(b, x + d);
    if (b - x < d * 0.3) x = b;
    xs.push(x);
  }
  return xs;
}

// ── material derivation ─────────────────────────────────────────────────────
/**
 * Clone a shared library material and wrap its colour / roughness / metalness with
 * extra TSL (weathering masks). fns receive the base node (vec3 colour / float).
 */
export function derive(base, name, { color: fc, rough: fr, metal: fm, normal: fn, setup } = {}) {
  const m = base.clone();
  m.name = name;
  const c0 = vec3(base.colorNode ?? materialColor);
  const r0 = base.roughnessNode ?? materialRoughness;
  const k0 = base.metalnessNode ?? materialMetalness;
  if (fc) m.colorNode = fc(c0);
  if (fr) m.roughnessNode = fr(r0);
  if (fm) m.metalnessNode = fm(k0);
  if (fn) m.normalNode = fn(base.normalNode ?? materialNormal);   // fn(baseViewNormal) → view-space normal
  if (setup) setup(m);
  return m;
}

/** world-space normal → view-space normal (for normalNode on identity-transform meshes) */
export const worldToViewNormal = (n) => cameraViewMatrix.mul(vec4(n, 0)).xyz.normalize();

// ── rocks / stones ──────────────────────────────────────────────────────────
/** angular stone: perturbed polyhedron, flat shaded. kind 0 octa (8 tris), 1 icosa (20), 2 icosa detail 1 (80) */
export function rockGeometry(rand, kind = 0, flat = 0.7) {
  let g = kind === 0 ? new THREE.OctahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, kind === 1 ? 0 : 1);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const sx = 0.85 + rand() * 0.35, sz = 0.8 + rand() * 0.35;
  for (let i = 0; i < p.count; i++) {
    const s = 0.72 + rand() * 0.5;
    p.setXYZ(i, p.getX(i) * s * sx, p.getY(i) * s * flat, p.getZ(i) * s * sz);
  }
  g = g.toNonIndexed();
  g.computeVertexNormals();
  const uv = new Float32Array(g.attributes.position.count * 2);
  for (let i = 0; i < g.attributes.position.count; i++) { uv[i * 2] = g.attributes.position.getX(i); uv[i * 2 + 1] = g.attributes.position.getY(i); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** InstancedMesh from a list of {p:[x,y,z], r:[rx,ry,rz], s:number|[sx,sy,sz], c:[r,g,b] (sRGB)} */
export function instanced(geometry, material, list, { castShadow = false, receiveShadow = true, name = 'inst' } = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, list.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color();
  list.forEach((it, i) => {
    e.set(it.r?.[0] || 0, it.r?.[1] || 0, it.r?.[2] || 0, 'YXZ'); q.setFromEuler(e);
    if (Array.isArray(it.s)) s.set(it.s[0], it.s[1], it.s[2]); else s.setScalar(it.s ?? 1);
    p.set(it.p[0], it.p[1], it.p[2]);
    m.compose(p, q, s); mesh.setMatrixAt(i, m);
    if (it.c) { col.setRGB(it.c[0], it.c[1], it.c[2], THREE.SRGBColorSpace); mesh.setColorAt(i, col); }
  });
  mesh.count = list.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere(); mesh.computeBoundingBox?.();
  mesh.castShadow = castShadow; mesh.receiveShadow = receiveShadow; mesh.name = name;
  return mesh;
}

/** invisible walkable helper mesh from a Mesher (or BufferGeometry) */
export function walkable(ctx, root, geo, surface) {
  const g = geo.isBufferGeometry ? geo : geo.geometry();
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial());
  mesh.visible = false; mesh.name = `walk:${surface}`; mesh.userData.surface = surface;
  mesh.matrixAutoUpdate = false; mesh.updateMatrixWorld(true);
  root.add(mesh);
  ctx.addWalkable(mesh);
  return mesh;
}

/** deterministic hash noise in [0,1) for integer-ish inputs */
export function hash2(a, b) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
/** smooth 1D value noise (deterministic), period-free, amplitude ±1 */
export function vnoise1(x, seed = 0) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return (hash2(i, seed) * (1 - u) + hash2(i + 1, seed) * u) * 2 - 1;
}
/** smooth 2D value noise ±1 */
export function vnoise2(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const h = (a, b) => hash2(a * 7919 + seed * 131, b * 104729 + seed);
  const a = h(ix, iz), b = h(ix + 1, iz), c = h(ix, iz + 1), d = h(ix + 1, iz + 1);
  return ((a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz) * 2 - 1;
}
export function fbm2(x, z, oct = 4, seed = 0) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise2(x * f, z * f, seed + i * 17); f *= 2.03; a *= 0.5; }
  return s;
}

// ── TSL helpers ─────────────────────────────────────────────────────────────
import { clamp as _clamp, float as _float } from 'three/tsl';
/** smoothstep that also works with reversed edges (a > b); a, b numbers */
export function sstep(a, b, x) {
  const t = _clamp(x.sub(a).div(b - a), 0, 1);
  return t.mul(t).mul(_float(3).sub(t.mul(2)));
}
