// ─────────────────────────────────────────────────────────────────────────────
//  north/terrain.js — backdrop hills north of the track (x ∈ [−800, 800],
//  z ∈ [−420, −2.6]): coarse heightfield that rises inland, carved flat under
//  every detailed plot / street ("pads"), kept below the low WSW sun ray over
//  the slope road (so the road keeps its stripes of sunlight), retaining walls
//  along the track, instanced low-poly houses and tree clumps, and Kamakura
//  High School on the hilltop.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { attribute, color, float, hash, instanceIndex, mix, step, positionWorld, mx_fractal_noise_float, mx_noise_vec3, vec3, vec4, normalView, cameraViewMatrix } from 'three/tsl';
import { C, V, fbm, smooth, clamp, lerp, grid, paintFn, boxMM, quad, segBox } from './kit.js';

const TAN_SUN = Math.tan(6.5 * Math.PI / 180);
const SH = { x: -0.7767, z: 0.6290 };            // horizontal direction toward the sun

export function makeTerrain(ctx, K, pads) {
  const { cfg } = ctx;
  const slopeExt = (z) => (z >= -240 ? cfg.slopeY(z) : cfg.slopeY(-240) + 0.07 * (-240 - z));
  /** track-side bluff line (retaining walls) */
  const bluffZ = (x) => (x > 44 && x < 165 ? -3.75 : -7.5);
  const bluffH = (x) => 1.3 + 2.6 * (0.5 + 0.5 * fbm(x / 55, 3.3, 3, 41));

  function natural(x, z) {
    const zb = bluffZ(x), d = Math.max(0, -z + zb);           // distance behind the bluff
    let h = bluffH(x) + 44 * (1 - Math.exp(-d / 92));
    h += fbm(x / 170, z / 140, 4, 5) * 11 * smooth(0, 70, d) + fbm(x / 47, z / 41, 3, 9) * 2.6 * smooth(0, 25, d);
    if (z > zb) h = 0.2;                                         // shelf along the track
    else if (z > zb - 3) h = lerp(bluffH(x), h, (zb - z) / 3);
    // the slope-road valley
    const ax = Math.abs(x), lat = x > 0 ? 0.13 * (x - 5) : 0.065 * (-x - 5);
    const valley = slopeExt(z) + Math.max(0, lat) + 0.5;
    h = lerp(valley, h, smooth(52, 135, ax));
    // keep the backdrop under the sun ray that lights the slope road
    if (x < -5) {
      const s = -x / -SH.x, zr = z - SH.z * s;
      if (zr > -240 && zr < -2) h = Math.min(h, Math.max(cfg.slopeY(zr) + TAN_SUN * s - 9.5, 0.2));
    }
    return h;
  }
  function padAt(x, z) {   // lowest pad constraint at (x,z) incl. soft margin
    let y = Infinity;
    for (const p of pads) {
      const m = p.margin ?? 2.5;
      if (x < p.x0 - m || x > p.x1 + m || z < p.z0 - m || z > p.z1 + m) continue;
      const py = (typeof p.y === 'function' ? p.y(clamp(x, p.x0, p.x1), clamp(z, p.z0, p.z1)) : p.y) - (p.below ?? 0.35);
      const dx = Math.max(p.x0 - x, 0, x - p.x1), dz = Math.max(p.z0 - z, 0, z - p.z1), dd = Math.hypot(dx, dz);
      y = Math.min(y, py + dd * (p.bank ?? 1.2));
    }
    return y;
  }
  const heightAt = (x, z) => Math.min(natural(x, z), padAt(x, z));

  // ── heightfield mesh ──────────────────────────────────────────────────────
  function buildMesh(B) {
    const xs = [];
    for (let x = -69; x <= 69.01; x += 3) xs.push(x);
    xs.push(-5.3, -4.85, 4.95, 5.4); xs.sort((a, b) => a - b);   // follow the sidewalk edges (no terrain poking out at wall feet)
    for (let x = 69, st = 3; x < 800;) { st *= 1.11; x = Math.min(800, x + st); xs.push(x); xs.unshift(-x); }
    const zs = [-2.6, -3.7, -4.9, -6.2, -7.4, -8.6];
    for (let z = -11; z >= -258; z -= 3) zs.push(z);
    for (let z = -258, st = 3; z > -420;) { st *= 1.16; z = Math.max(-420, z - st); zs.push(z); }
    const g = grid(zs.length - 1, xs.length - 1, (i, j) => { const x = xs[j], z = zs[i]; return [x, heightAt(x, z), z, x, -z]; }, new THREE.Vector3(0, 1, 0));
    paintFn(g, (x, y, z, nx, ny) => {
      const steep = 1 - ny, f = fbm(x / 90, z / 90, 3, 77);
      const shelf = z > bluffZ(x) ? 1 : 0;
      const forest = smooth(-0.05, 0.35, f) * smooth(30, 90, -z);
      let c = [0.95, 1.0, 0.85];
      c = [lerp(c[0], 0.55, forest), lerp(c[1], 0.66, forest), lerp(c[2], 0.45, forest)];
      const sb = smooth(0.25, 0.55, steep);
      c = [lerp(c[0], 1.15, sb), lerp(c[1], 0.92, sb), lerp(c[2], 0.72, sb)];
      if (shelf) c = [1.2, 1.1, 0.9];
      return c;
    });
    B.add(g, K.M('grass'), null, true);
  }

  // ── retaining walls along the track (outside the detailed area) ──────────
  function buildBluffWalls(B) {
    const segs = [];
    for (let x = 45; x < 560; x += 12 + (Math.abs(Math.sin(x * 12.9)) * 14)) segs.push(x);
    const L = segs.length;
    for (let k = 0; k < L - 1; k++) {
      const xa = segs[k], xb = segs[k + 1], za = bluffZ(xa + 0.1), zb2 = bluffZ(xb - 0.1);
      if (za !== zb2) continue;
      const m = ['concrete-weathered', 'stone-masonry', 'block-wall', 'concrete-weathered'][k % 4];
      const top = Math.max(bluffH(xa), bluffH(xb)) + 0.15;
      B.add(boxMM(xa, 0.1, za - 0.6, xb, top, za), K.M(m), C(0.85 + 0.2 * Math.abs(Math.sin(k * 3.1))), true);
    }
    for (let x = -245; x > -560; x -= 18) {
      const m = ['stone-masonry', 'concrete-weathered', 'block-wall'][Math.abs(Math.round(x / 18)) % 3];
      B.add(boxMM(x - 18, 0.1, -8.1, x, bluffH(x) + 0.15, -7.5), K.M(m), C(0.9), true);
    }
  }

  // ── instanced houses & trees ─────────────────────────────────────────────
  function houseGeometry(kind) {
    const P = [], N = [], part = [], wid = [];
    let w = 0;
    const pushQuad = (a, b, c, d, pt, id = 0) => {
      const e1 = new THREE.Vector3().subVectors(b, a), e3 = new THREE.Vector3().subVectors(d, a), n = new THREE.Vector3().crossVectors(e1, e3).normalize();
      for (const v of [a, b, c, a, c, d]) { P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); part.push(pt); wid.push(id); }
    };
    const pushTri = (a, b, c, pt) => {
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
      for (const v of [a, b, c]) { P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); part.push(pt); wid.push(0); }
    };
    const wallTop = kind === 2 ? 1.0 : 1.0;
    // walls (+ base band)
    const sides = [[V(-0.5, 0, 0.5), V(0.5, 0, 0.5)], [V(0.5, 0, 0.5), V(0.5, 0, -0.5)], [V(0.5, 0, -0.5), V(-0.5, 0, -0.5)], [V(-0.5, 0, -0.5), V(-0.5, 0, 0.5)]];
    for (const [a, b] of sides) {
      pushQuad(a.clone().setY(0.08), b.clone().setY(0.08), b.clone().setY(wallTop), a.clone().setY(wallTop), 0);
      pushQuad(a.clone().setY(-0.4), b.clone().setY(-0.4), b.clone().setY(0.08), a.clone().setY(0.08), 3);
      // windows: 2 rows
      const out = new THREE.Vector3().subVectors(b, a); const len = out.length(); out.normalize();
      const nrm = new THREE.Vector3(out.z, 0, -out.x).multiplyScalar(0.004);
      const cols = Math.abs(a.z - b.z) < 1e-3 ? 3 : 2;
      for (const [y0, y1] of kind === 2 ? [[0.12, 0.3], [0.42, 0.6], [0.72, 0.9]] : [[0.16, 0.42], [0.6, 0.84]]) for (let c = 0; c < cols; c++) {
        const t0 = (c + 0.25) / cols, t1 = (c + 0.72) / cols;
        const p0 = a.clone().lerp(b, t0).add(nrm), p1 = a.clone().lerp(b, t1).add(nrm);
        pushQuad(p0.clone().setY(y0), p1.clone().setY(y0), p1.clone().setY(y1), p0.clone().setY(y1), 2, ++w);
      }
    }
    if (kind === 0) {          // gable, ridge along x
      const o = 0.07, yr = 1.36;
      pushQuad(V(-0.5 - o, 0.97, 0.5 + o), V(0.5 + o, 0.97, 0.5 + o), V(0.5 + o, yr, 0), V(-0.5 - o, yr, 0), 1);
      pushQuad(V(0.5 + o, 0.97, -0.5 - o), V(-0.5 - o, 0.97, -0.5 - o), V(-0.5 - o, yr, 0), V(0.5 + o, yr, 0), 1);
      pushTri(V(0.5, 1, 0.5), V(0.5, 1, -0.5), V(0.5, yr - 0.02, 0), 0);
      pushTri(V(-0.5, 1, -0.5), V(-0.5, 1, 0.5), V(-0.5, yr - 0.02, 0), 0);
    } else if (kind === 1) {   // hip
      const o = 0.07, yr = 1.3, rl = 0.18;
      pushQuad(V(-0.5 - o, 0.97, 0.5 + o), V(0.5 + o, 0.97, 0.5 + o), V(rl, yr, 0), V(-rl, yr, 0), 1);
      pushQuad(V(0.5 + o, 0.97, -0.5 - o), V(-0.5 - o, 0.97, -0.5 - o), V(-rl, yr, 0), V(rl, yr, 0), 1);
      pushTri(V(0.5 + o, 0.97, 0.5 + o), V(0.5 + o, 0.97, -0.5 - o), V(rl, yr, 0), 1);
      pushTri(V(-0.5 - o, 0.97, -0.5 - o), V(-0.5 - o, 0.97, 0.5 + o), V(-rl, yr, 0), 1);
    } else {                   // flat roof + parapet
      pushQuad(V(-0.5, 1.0, 0.5), V(0.5, 1.0, 0.5), V(0.5, 1.0, -0.5), V(-0.5, 1.0, -0.5), 1);
      for (const [a, b] of sides) pushQuad(a.clone().setY(1.0), b.clone().setY(1.0), b.clone().setY(1.06), a.clone().setY(1.06), 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
    g.setAttribute('wid', new THREE.Float32BufferAttribute(wid, 1));
    return g;
  }
  function houseMaterial() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    m.name = 'north-far-house';
    const part = attribute('part', 'float'), wid = attribute('wid', 'float');
    const i = float(instanceIndex);
    const h1 = hash(i.mul(1.731).add(3.1)), h2 = hash(i.mul(2.917).add(11.7)), h3 = hash(i.mul(0.613).add(27.3));
    const wall = mix(mix(color(0xe4e0d6), color(0xd6cbb6), step(0.5, h1)), mix(color(0xb9bcba), color(0x9aa3a8), step(0.55, h2)), step(0.74, h1)).mul(h3.mul(0.2).add(0.88));
    const roofC = mix(mix(color(0x3b3e43), color(0x574a40), step(0.55, h3)), mix(color(0x34495a), color(0x7c4a36), step(0.5, h1)), step(0.72, h2));
    const w0 = float(1).sub(step(0.5, part)), w1 = step(0.5, part).sub(step(1.5, part)), w2 = step(1.5, part).sub(step(2.5, part)), w3 = step(2.5, part);
    m.colorNode = wall.mul(w0).add(roofC.mul(w1)).add(color(0x15191c).mul(w2)).add(color(0x8a877f).mul(w3));
    m.roughnessNode = float(0.88).sub(w2.mul(0.75)).sub(w1.mul(0.25));
    const lit = step(0.9, hash(i.mul(13.1).add(wid.mul(7.77))));
    m.emissiveNode = vec3(1.0, 0.62, 0.3).mul(w2).mul(lit).mul(1.6);
    return m;
  }
  function treeGeometry() {
    const geos = [];
    for (const [ox, oy, oz, s] of [[0.1, 0.56, 0.05, 0.56], [-0.26, 0.47, -0.1, 0.46]]) {
      const g = new THREE.IcosahedronGeometry(s, 0); g.translate(ox, oy, oz); g.userData.c = [ox, oy, oz]; geos.push(g);
    }
    let n = 0; for (const g of geos) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3); let o = 0;
    for (const g of geos) { pos.set(g.attributes.position.array, o); o += g.attributes.position.array.length; }
    const nrm = new Float32Array(n * 3); let q = 0;
    for (const gg of geos) { const [cx, cy, cz] = gg.userData.c; for (let i = 0; i < gg.attributes.position.count; i++, q++) {   // smooth (blob) normals + lumps
      const x = pos[q * 3], y = pos[q * 3 + 1], z = pos[q * 3 + 2];
      const dx = x - cx, dy = y - cy, dz = z - cz, l = Math.hypot(dx, dy * 0.8, dz) || 1;
      nrm[q * 3] = dx / l; nrm[q * 3 + 1] = dy * 0.8 / l + 0.25; nrm[q * 3 + 2] = dz / l;
      const j = 1 + 0.12 * Math.sin(x * 9.1 + z * 4.3) + 0.1 * Math.cos(y * 11.3 + x * 3.1);
      pos[q * 3] = cx + dx * j; pos[q * 3 + 2] = cz + dz * j; pos[q * 3 + 1] = cy + dy * (0.95 + 0.1 * j);
    } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.normalizeNormals();
    return g;
  }
  function treeMaterial() {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
    m.name = 'north-far-tree';
    const n = mx_fractal_noise_float(positionWorld.mul(0.55), 3, 2.0, 0.5, 1.0).mul(0.5).add(0.5);
    const h = hash(float(instanceIndex).mul(3.3).add(1.0));
    const lump = mx_noise_vec3(positionWorld.mul(0.9));   // clumpy foliage shading instead of smooth balls
    m.normalNode = normalView.add(cameraViewMatrix.mul(vec4(lump.mul(0.85), 0)).xyz).normalize();
    const cl = mx_fractal_noise_float(positionWorld.mul(1.6), 2, 2.0, 0.5, 1.0).mul(0.5).add(0.5);
    m.colorNode = mix(color(0x18240f), color(0x3d5222), n).mul(h.mul(0.45).add(0.75)).mul(cl.mul(0.55).add(0.6)).mul(mix(vec3(1, 1, 1), vec3(1.15, 1.0, 0.75), step(0.85, h)));
    return m;
  }

  function scatter(ctxIn) {
    const { geom } = ctx;
    const r = geom.rng(4242);
    const inPad = (x, z, m) => pads.some((p) => x > p.x0 - m && x < p.x1 + m && z > p.z0 - m && z < p.z1 + m);
    const rayLimit = (x, z) => {
      if (x >= -5) return Infinity;
      const s = -x / -SH.x, zr = z - SH.z * s;
      return (zr > -240 && zr < -2) ? cfg.slopeY(zr) + TAN_SUN * s - 0.8 : Infinity;
    };
    const houses = [[], [], []], trees = [];
    const dummy = new THREE.Object3D();
    for (let gx = -790; gx < 790; gx += 13) for (let gz = -8; gz > -405; gz -= 12) {
      const x = gx + (r() - 0.5) * 8, z = gz + (r() - 0.5) * 7;
      if (z > bluffZ(x) - 3.5) continue;
      if (inPad(x, z, 5) || (x > -270 && x < -140 && z > -30)) continue;
      const d = -z, forest = fbm(x / 90, z / 90, 3, 77);
      const hc = heightAt(x, z), hx1 = heightAt(x + 3, z), hz1 = heightAt(x, z - 3);
      const slope = Math.hypot(hx1 - hc, hz1 - hc) / 3;
      const pHouse = (d < 140 ? 0.8 : d < 260 ? 0.5 : 0.25) * (forest > 0.2 ? 0.15 : 1) * (slope > 0.7 ? 0.1 : 1);
      if (r() < pHouse) {
        const kind = r() < 0.5 ? 0 : r() < 0.6 ? 1 : 2;
        const w = 7 + r() * 5, dd = 6.5 + r() * 4, hh = kind === 2 ? 6 + r() * 4.5 : 5.3 + r() * 1.5;
        let base = Math.min(hc, heightAt(x + w / 2, z + dd / 2), heightAt(x - w / 2, z - dd / 2), heightAt(x + w / 2, z - dd / 2), heightAt(x - w / 2, z + dd / 2)) - 0.2;
        if (base + hh * 1.36 > rayLimit(x, z)) continue;
        dummy.position.set(x, base, z); dummy.rotation.set(0, (r() - 0.5) * 0.5 + (r() < 0.2 ? Math.PI / 2 : 0), 0); dummy.scale.set(w, hh, dd); dummy.updateMatrix();
        houses[kind].push(dummy.matrix.clone());
        if (r() < 0.6 && trees.length < 2600) { const a = r() * 6.28; trees.push([x + Math.cos(a) * (w * 0.7 + 1.5), z + Math.sin(a) * (dd * 0.7 + 1.5), 3 + r() * 3]); }
      } else {
        const nT = forest > 0.2 || slope > 0.6 ? 3 : 1;
        for (let k = 0; k < nT; k++) if (r() < (forest > 0.2 ? 0.95 : 0.45)) trees.push([x + (r() - 0.5) * 10, z + (r() - 0.5) * 10, 4 + r() * 5 * (forest > 0.2 ? 1.3 : 1)]);
      }
    }
    const group = new THREE.Group(); group.name = 'north-backdrop';
    const hm = houseMaterial();
    houses.forEach((list, kind) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(houseGeometry(kind), hm, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m)); im.instanceMatrix.needsUpdate = true;
      im.castShadow = false; im.receiveShadow = true; im.computeBoundingSphere(); im.name = 'north-far-houses-' + kind;
      group.add(im);
    });
    const keep = 2400 / Math.max(2400, trees.length);
    const tlist = trees.filter(([x, z, s]) => !inPad(x, z, 1.5) && z < bluffZ(x) - 1.0 && r() < keep);
    const ti = new THREE.InstancedMesh(treeGeometry(), treeMaterial(), tlist.length);
    let n = 0;
    for (const [x, z, s] of tlist) {
      const y = heightAt(x, z) - 0.3;
      if (y + s * 1.1 > rayLimit(x, z)) continue;
      dummy.position.set(x, y, z); dummy.rotation.set(0, r() * 6.28, 0); dummy.scale.set(s * (0.9 + r() * 0.5), s * (0.8 + r() * 0.5), s * (0.9 + r() * 0.5)); dummy.updateMatrix();
      ti.setMatrixAt(n++, dummy.matrix);
    }
    ti.count = n; ti.instanceMatrix.needsUpdate = true; ti.castShadow = false; ti.receiveShadow = true; ti.computeBoundingSphere(); ti.name = 'north-far-trees';
    group.add(ti);
    return group;
  }

  /** Kamakura High School on the hill (simple massing) */
  function school(B, b) {
    const x0 = -150, x1 = -52, z0 = -318, z1 = -303;
    const y = heightAt((x0 + x1) / 2, (z0 + z1) / 2);
    const s = { x0, x1, z0, z1, y0: y, floors: 4, fh: 3.6, found: 0.4, wall: 'plaster-white', wallTint: C(1.0, 0.99, 0.96), roof: 'flat', front: 's', apartment: true, detail: 0, lit: 0.25, streak: 0.5, ac: 0, seed: 501, parapet: 1.0 };
    b.building(B, s);
    b.building(B, { x0: -40, x1: -8, z0: -330, z1: -300, y0: heightAt(-24, -315), floors: 2, fh: 5.0, wall: 'concrete', wallTint: C(1.05), roof: 'gable', ridge: 'x', pitch: 0.18, over: 0.3, roofMat: 'roof-metal', roofTint: C(0.75, 0.85, 0.95), front: 's', detail: 0, seed: 502, noDoor: true });
    B.add(boxMM(-150, y - 0.6, -300, -40, y + 0.05, -262), K.M('soil'), C(1.15, 1.05, 0.9));
  }

  return { heightAt, natural, buildMesh, buildBluffWalls, scatter, school, bluffZ };
}
