// Geometry helpers shared by all world / prop builders.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();

/** Make a geometry mergeable: indexed, has position/normal/uv only (+ optional color). */
export function normalizeGeometry(g, keepColor = false) {
  if (!g.index) {
    const n = g.attributes.position.count;
    const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  for (const k of Object.keys(g.attributes)) {
    if (k === 'position' || k === 'normal' || k === 'uv') continue;
    if (k === 'color' && keepColor) continue;
    g.deleteAttribute(k);
  }
  if (keepColor && !g.attributes.color) {
    const c = new Float32Array(g.attributes.position.count * 3).fill(1);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  g.morphAttributes = {};
  return g;
}

/**
 * Collects many small static pieces and merges them into one mesh per material.
 *   const b = new Batcher();
 *   b.add(geometry, material, matrix4 | {position, rotation, scale})
 *   group.add(b.build());
 */
export class Batcher {
  constructor({ castShadow = true, receiveShadow = true, keepColor = false } = {}) {
    this.groups = new Map();
    this.castShadow = castShadow; this.receiveShadow = receiveShadow; this.keepColor = keepColor;
  }
  add(geometry, material, transform, opts = {}) {
    const g = geometry.clone();
    if (transform) {
      if (transform.isMatrix4) g.applyMatrix4(transform);
      else {
        const p = transform.position || [0, 0, 0];
        const r = transform.rotation || [0, 0, 0];
        const s = transform.scale ?? 1;
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], transform.order || 'XYZ'));
        _m.compose(new THREE.Vector3(...p), q, typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
        g.applyMatrix4(_m);
      }
    }
    normalizeGeometry(g, this.keepColor);
    const key = material.uuid + (opts.castShadow === false ? ':ns' : '');
    let e = this.groups.get(key);
    if (!e) { e = { material, geos: [], castShadow: opts.castShadow ?? this.castShadow }; this.groups.set(key, e); }
    e.geos.push(g);
    return this;
  }
  /** add an existing Mesh (uses its world matrix — call root.updateMatrixWorld(true) first) */
  addMesh(mesh, opts) {
    return this.add(mesh.geometry, mesh.material, mesh.matrixWorld, opts);
  }
  build(name = 'batch') {
    const root = new THREE.Group();
    root.name = name;
    for (const e of this.groups.values()) {
      // split very large batches to keep frustum culling useful
      const merged = mergeGeometries(e.geos, false);
      if (!merged) continue;
      merged.computeBoundingSphere(); merged.computeBoundingBox();
      const mesh = new THREE.Mesh(merged, e.material);
      mesh.castShadow = e.castShadow; mesh.receiveShadow = this.receiveShadow;
      mesh.name = `${name}:${e.material.name || 'mat'}`;
      root.add(mesh);
    }
    this.groups.clear();
    return root;
  }
}

/** Box with UVs in metres (1 uv unit = 1 m) on every face. */
export function boxGeometryMeters(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const su = nx > 0.5 ? d : w;
    const sv = ny > 0.5 ? d : h;
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  return g;
}

/** Points of a hanging cable between a and b (Vector3) with mid-span sag (m). */
export function catenaryPoints(a, b, sag = 0.5, segments = 24) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    p.y -= sag * 4 * t * (1 - t);            // parabola ≈ catenary for small sag
    pts.push(p);
  }
  return pts;
}

/** Tube through points (polyline, no smoothing overshoot). radialSegments small for wires. */
export function tubeAlong(points, radius = 0.01, radialSegments = 5, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'centripetal', 0);
  return new THREE.TubeGeometry(curve, Math.max(2, points.length * 2), radius, radialSegments, closed);
}

/** Hanging wire geometry from a to b. */
export function wireGeometry(a, b, { sag = 0.5, radius = 0.008, segments = 20, radial = 4 } = {}) {
  return tubeAlong(catenaryPoints(a, b, sag, segments), radius, radial);
}

/** Cylinder between two points. */
export function cylinderBetween(a, b, rTop, rBottom = rTop, radial = 10, openEnded = false) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(rTop, rBottom, len, radial, 1, openEnded);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return g;
}

/** Extrude a 2D profile (array of [x,y]) along +Z for `length` metres, centred on z=0. */
export function extrudeProfile(profile, length, { bevel = false, curveSegments = 1 } = {}) {
  const shape = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: bevel, curveSegments });
  g.translate(0, 0, -length / 2);
  return g;
}

/** Deterministic PRNG (mulberry32). const r = rng(42); r() → [0,1) */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Canvas texture helper (for signs, labels, decals). draw(ctx2d, w, h). */
export function canvasTexture(w, h, draw, { srgb = true, anisotropy = 8, mipmaps = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  t.generateMipmaps = mipmaps;
  t.needsUpdate = true;
  return t;
}
