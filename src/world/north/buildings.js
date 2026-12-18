// ─────────────────────────────────────────────────────────────────────────────
//  north/buildings.js — parametric Japanese suburban buildings:
//  2-storey wooden houses (siding / mortar, tile or metal gable / hip / shed
//  roofs), small flat-roofed apartment blocks and modern villas. Windows are
//  framed aluminium sashes with interior-atlas glass (some rooms lit), plus
//  sills, grilles, rain-shutter boxes, doors + canopies, balconies (aluminium,
//  solid or glass rails), gutters & downpipes, AC outdoor units with pipe ducts,
//  TV antennas and weathering decals (base grime/moss, sill streaks, soot).
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { V, C, box, boxMM, quad, tri, cylBetween, paint, cell4, lerp } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const SIDE = {
  s: { n: V(0, 0, 1), u: V(1, 0, 0) }, n: { n: V(0, 0, -1), u: V(-1, 0, 0) },
  e: { n: V(1, 0, 0), u: V(0, 0, -1) }, w: { n: V(-1, 0, 0), u: V(0, 0, 1) }
};

export function makeBuildings(ctx, K) {
  const { geom } = ctx;
  const { M, mats, DEC } = K;
  const DS = THREE.DoubleSide;

  // ── facade frame helpers ─────────────────────────────────────────────────
  function facade(side, x0, x1, z0, z1, y0) {
    const S = SIDE[side];
    const o = side === 's' ? V(x0, y0, z1) : side === 'n' ? V(x1, y0, z0) : side === 'e' ? V(x1, y0, z1) : V(x0, y0, z0);
    const L = (side === 's' || side === 'n') ? x1 - x0 : z1 - z0;
    const m = new THREE.Matrix4().makeBasis(S.u, UP, S.n).setPosition(o);
    return { side, o, u: S.u, n: S.n, L, m };
  }
  const P = (F, u, v, d) => F.o.clone().addScaledVector(F.u, u).addScaledVector(UP, v).addScaledVector(F.n, d);
  const fbox = (F, uc, vc, dc, w, h, d) => { const g = box(Math.max(0.005, w), Math.max(0.005, h), Math.max(0.005, d)); g.translate(uc, vc, dc); g.applyMatrix4(F.m); return g; };
  const fquad = (F, u0, v0, u1, v1, d, rect = null) => quad(P(F, u0, v0, d), P(F, u1, v0, d), P(F, u1, v1, d), P(F, u0, v1, d), rect);
  /** quad perpendicular to the facade at u (for balcony ends): from d0 to d1 */
  const fquadSide = (F, u, v0, v1, d0, d1, rect) => quad(P(F, u, v0, d1), P(F, u, v0, d0), P(F, u, v1, d0), P(F, u, v1, d1), rect);
  /** decal: cell index, opacity */
  function decal(B, F, u0, v0, u1, v1, d, cellI, op, gloss = false) {
    if (u1 - u0 < 0.05 || v1 - v0 < 0.05) return;
    B.add(fquad(F, u0, v0, u1, v1, d, cell4(cellI, 2 / 512)), gloss ? mats.decalGloss : mats.decal, C(op), false);
  }
  /** row of decals split into ≈w-wide tiles */
  function decalRow(B, F, u0, u1, v0, v1, d, cells, op, r, w = 2.4) {
    const n = Math.max(1, Math.round((u1 - u0) / w)), step = (u1 - u0) / n;
    for (let k = 0; k < n; k++) decal(B, F, u0 + k * step - 0.1, v0, u0 + (k + 1) * step + 0.1, v1, d + k * 0.0004, cells[Math.floor(r() * cells.length)], op * (0.75 + 0.5 * r()));
  }

  // ── window ───────────────────────────────────────────────────────────────
  function windowAt(B, F, u, v, w, h, o) {
    const r = o.r, ft = o.frame || C(1), ring = o.detail > 0;
    if (ring) {
      const t = 0.05, d = 0.034;   // sash frame: front faces only (outset ~3 cm)
      B.add(fquad(F, u - t, v - t, u + w + t, v, d), mats.alu, ft, false);
      B.add(fquad(F, u - t, v + h, u + w + t, v + h + t, d), mats.alu, ft, false);
      B.add(fquad(F, u - t, v, u, v + h, d), mats.alu, ft, false);
      B.add(fquad(F, u + w, v, u + w + t, v + h, d), mats.alu, ft, false);
    } else B.add(fquad(F, u - 0.05, v - 0.05, u + w + 0.05, v + h + 0.05, 0.014), mats.alu, ft, false);
    if (o.closed) {   // rain shutters closed
      const g = fquad(F, u, v, u + w, v + h, ring ? 0.02 : 0.026); const uvA = g.attributes.uv;
      for (let i = 0; i < 4; i++) uvA.setXY(i, uvA.getX(i), uvA.getY(i) / 0.6);
      B.add(g, mats.shutter, o.shutterTint || C(0.85, 0.84, 0.8), false);
    } else {
      let cellI;
      if (o.frost) cellI = r() < 0.5 ? 4 : 11;
      else if (r() < (o.lit ?? 0.1)) cellI = 12 + Math.floor(r() * 4);
      else cellI = [0, 1, 2, 3, 5, 6, 8, 9, 10, 1, 0, 7][Math.floor(r() * 12)];
      const k = 0.75 + 0.4 * r();
      B.add(fquad(F, u, v, u + w, v + h, ring ? 0.018 : 0.026, cell4(cellI)), mats.win, C(k), false);
      if (w > 1.05) B.add(fquad(F, u + w / 2 - 0.022, v, u + w / 2 + 0.022, v + h, 0.03), mats.alu, ft, false);
    }
    if (h < 1.9) B.add(fbox(F, u + w / 2, v - 0.06, 0.06, w + 0.16, 0.035, 0.11), mats.alu, ft, false);
    if (o.grille) {
      B.add(fquad(F, u - 0.02, v - 0.02, u + w + 0.02, v + h + 0.04, 0.12, [0, 0, (w + 0.04) / 0.11, 1]), mats.rail, ft, false);
      for (const vv of [v + 0.08, v + h - 0.08]) B.add(fbox(F, u + w / 2, vv, 0.105, w + 0.06, 0.03, 0.03), mats.alu, ft, false);
    }
    if (o.shutterBox) {   // 雨戸 roller box above + side pocket
      B.add(fbox(F, u + w / 2, v + h + 0.16, 0.11, w + 0.16, 0.24, 0.2), mats.alu, o.shutterTint || C(0.8), false);
    }
    if (o.streak && r() < o.streak) decal(B, F, u - 0.08, v - 0.06 - (0.7 + r() * 1.1), u + w + 0.08, v - 0.06, 0.006, r() < 0.5 ? DEC.streaks : DEC.streaks2, 0.35 + 0.35 * r());
  }

  function doorAt(B, F, u, v, o) {
    const w = 0.92, h = 2.05, r = o.r;
    B.add(fbox(F, u + w / 2, v + h / 2 + 0.02, 0.02, w + 0.14, h + 0.1, 0.04), mats.alu, o.frame || C(0.5), false);
    B.add(fbox(F, u + w / 2, v + h / 2, 0.045, w, h, 0.03), o.doorMat || M('wood-old'), o.doorTint || C(0.55, 0.45, 0.38), false);
    B.add(fbox(F, u + w * 0.82, v + 1.0, 0.075, 0.04, 0.25, 0.04), mats.alu, C(0.9), false);
    if (r() < 0.6) B.add(fquad(F, u - 0.36, v + 0.12, u - 0.1, v + h - 0.1, 0.03, cell4(4)), mats.win, C(0.85), false);   // frosted side light
    B.add(fbox(F, u + w / 2, v + 2.48, 0.5, w + 1.0, 0.08, 1.0), o.canopyMat || M('concrete'), C(0.95));
    B.add(fbox(F, u + w / 2, v / 2, 0.38, w + 0.8, v, 0.76), M('concrete'), C(0.92));
    B.add(fbox(F, u + w + 0.3, v + 1.95, 0.06, 0.12, 0.2, 0.1), M('plastic-white'), C(1), false);
  }

  function acUnit(B, F, u, v, d0, r) {
    B.add(fbox(F, u, v + 0.3, d0 + 0.14, 0.78, 0.56, 0.28), M('plastic-white'), C(0.98, 0.96, 0.9));
    B.add(fquad(F, u - 0.37, v + 0.04, u + 0.37, v + 0.55, d0 + 0.282, [0, 0, 1, 1]), mats.acFront, C(1), false);
    B.add(fbox(F, u - 0.3, v + 0.0, d0 + 0.14, 0.06, 0.06, 0.34), mats.dark, C(1), false);
    B.add(fbox(F, u + 0.3, v + 0.0, d0 + 0.14, 0.06, 0.06, 0.34), mats.dark, C(1), false);
    if (d0 < 0.2) {   // pipe duct up the wall
      const top = v + 1.6 + r() * 0.8;
      B.add(fbox(F, u + 0.48, (v + 0.35 + top) / 2, 0.045, 0.08, top - v - 0.35, 0.08), M('plastic-white'), C(0.93, 0.9, 0.82), false);
      decal(B, F, u - 0.45, v - 0.05, u + 0.45, v + 0.35, 0.004, DEC.damp, 0.5);
    }
  }

  function antenna(B, x, y, z, r) {
    const st = M('steel-galvanized');
    B.add(cylBetween(V(x, y, z), V(x, y + 2.3, z), 0.022, 0.018, 5), st, C(0.9), false);
    const rot = r() * Math.PI;
    for (const hh of [1.6, 2.2]) {
      const L = 1.1 + r() * 0.4, cx = x + Math.cos(rot) * L * 0.35, cz = z + Math.sin(rot) * L * 0.35;
      const g = box(L, 0.025, 0.025); g.rotateY(-rot); g.translate(cx, y + hh, cz); B.add(g, st, C(0.9), false);
      for (let k = 0; k < 6; k++) {
        const t = (k / 5 - 0.5) * L * 0.9, e = box(0.02, 0.012, 0.34); e.rotateY(-rot); e.translate(cx + Math.cos(rot) * t, y + hh, cz + Math.sin(rot) * t);
        B.add(e, st, C(0.9), false);
      }
    }
  }

  // ── roofs ────────────────────────────────────────────────────────────────
  function beam(B, a, b, w, h, m, tint, cast = false) {
    const d = new THREE.Vector3().subVectors(b, a), L = d.length();
    const g = box(L, h, w);
    const mtx = new THREE.Matrix4();
    const xa = d.clone().normalize();
    let za = new THREE.Vector3().crossVectors(xa, UP); if (za.lengthSq() < 1e-6) za.set(0, 0, 1); za.normalize();
    const ya = new THREE.Vector3().crossVectors(za, xa).normalize();
    mtx.makeBasis(xa, ya, za).setPosition(a.clone().add(b).multiplyScalar(0.5));
    g.applyMatrix4(mtx); B.add(g, m, tint, cast);
  }
  /** roof in a local frame (ridge along local x), then placed. Returns ridge top y. */
  function roof(B, s, yE, r) {
    const { x0, x1, z0, z1 } = s;
    const alongZ = s.ridge === 'z';
    const W = alongZ ? z1 - z0 : x1 - x0, D = alongZ ? x1 - x0 : z1 - z0;
    const xc = (x0 + x1) / 2, zc = (z0 + z1) / 2;
    const mtx = new THREE.Matrix4().makeRotationY(alongZ ? Math.PI / 2 : 0).setPosition(xc, 0, zc);
    const T = (v) => v.applyMatrix4(mtx);
    const p = s.pitch ?? 0.45, o = s.over ?? 0.5, a = W / 2, b = D / 2;
    const yLow = yE - p * o, yR = yE + p * b;
    const rm = M(s.roofMat || 'roof-tile-dark', { side: DS }), rt = s.roofTint || C(1);
    const wallM = M(s.wall || 'siding'), wt = s.wallTint || C(1);
    const fasc = s.fascia || C(0.92);
    const type = s.roof || 'gable';
    if (type === 'gable') {
      B.add(quad(T(V(-a - o, yLow, b + o)), T(V(a + o, yLow, b + o)), T(V(a + o, yR, 0)), T(V(-a - o, yR, 0))), rm, rt);
      B.add(quad(T(V(a + o, yLow, -b - o)), T(V(-a - o, yLow, -b - o)), T(V(-a - o, yR, 0)), T(V(a + o, yR, 0))), rm, rt);
      B.add(tri(T(V(a, yE, b)), T(V(a, yE, -b)), T(V(a, yR, 0))), wallM, wt);
      B.add(tri(T(V(-a, yE, -b)), T(V(-a, yE, b)), T(V(-a, yR, 0))), wallM, wt);
      beam(B, T(V(-a - o - 0.02, yR + 0.05, 0)), T(V(a + o + 0.02, yR + 0.05, 0)), 0.26, 0.12, rm, C(rt.r * 0.8, rt.g * 0.8, rt.b * 0.8), true);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) beam(B, T(V(sx * (a + o), yLow - 0.04, sz * (b + o))), T(V(sx * (a + o), yR - 0.02, 0)), 0.04, 0.2, mats.alu, fasc);
      for (const sz of [-1, 1]) {
        beam(B, T(V(-a - o, yLow - 0.08, sz * (b + o))), T(V(a + o, yLow - 0.08, sz * (b + o))), 0.04, 0.18, mats.alu, fasc);
        beam(B, T(V(-a - o, yLow - 0.13, sz * (b + o + 0.06))), T(V(a + o, yLow - 0.13, sz * (b + o + 0.06))), 0.11, 0.09, M('plastic-gray'), s.gutter || C(1.1, 1.05, 0.95));
      }
    } else if (type === 'hip') {
      const rl = Math.max(0, a - b);
      B.add(quad(T(V(-a - o, yLow, b + o)), T(V(a + o, yLow, b + o)), T(V(rl, yR, 0)), T(V(-rl, yR, 0))), rm, rt);
      B.add(quad(T(V(a + o, yLow, -b - o)), T(V(-a - o, yLow, -b - o)), T(V(-rl, yR, 0)), T(V(rl, yR, 0))), rm, rt);
      B.add(tri(T(V(a + o, yLow, b + o)), T(V(a + o, yLow, -b - o)), T(V(rl, yR, 0))), rm, rt);
      B.add(tri(T(V(-a - o, yLow, -b - o)), T(V(-a - o, yLow, b + o)), T(V(-rl, yR, 0))), rm, rt);
      const dk = C(rt.r * 0.8, rt.g * 0.8, rt.b * 0.8);
      if (rl > 0.05) beam(B, T(V(-rl, yR + 0.05, 0)), T(V(rl, yR + 0.05, 0)), 0.26, 0.12, rm, dk, true);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) beam(B, T(V(sx * (a + o), yLow + 0.04, sz * (b + o))), T(V(sx * rl, yR + 0.05, 0)), 0.2, 0.1, rm, dk);
      for (const sz of [-1, 1]) beam(B, T(V(-a - o, yLow - 0.13, sz * (b + o + 0.06))), T(V(a + o, yLow - 0.13, sz * (b + o + 0.06))), 0.11, 0.09, M('plastic-gray'), s.gutter || C(1.1, 1.05, 0.95));
      for (const sx of [-1, 1]) beam(B, T(V(sx * (a + o + 0.06), yLow - 0.13, -b - o)), T(V(sx * (a + o + 0.06), yLow - 0.13, b + o)), 0.11, 0.09, M('plastic-gray'), s.gutter || C(1.1, 1.05, 0.95));
    } else if (type === 'shed') {   // high side at local -z
      const yHi = yE + p * (2 * b);
      B.add(quad(T(V(-a - o, yLow, b + o)), T(V(a + o, yLow, b + o)), T(V(a + o, yHi + p * o, -b - o)), T(V(-a - o, yHi + p * o, -b - o))), rm, rt);
      B.add(tri(T(V(a, yE, b)), T(V(a, yE, -b)), T(V(a, yHi, -b))), wallM, wt);
      B.add(tri(T(V(-a, yE, -b)), T(V(-a, yE, b)), T(V(-a, yHi, -b))), wallM, wt);
      B.add(quad(T(V(a, yE, -b)), T(V(-a, yE, -b)), T(V(-a, yHi, -b)), T(V(a, yHi, -b))), wallM, wt);
      beam(B, T(V(-a - o, yLow - 0.13, b + o + 0.06)), T(V(a + o, yLow - 0.13, b + o + 0.06)), 0.11, 0.09, M('plastic-gray'), s.gutter || C(1.05));
      return yHi;
    }
    return yR;
  }

  function flatRoof(B, s, yT, r, wallM, wt) {
    const { x0, x1, z0, z1 } = s;
    B.add(boxMM(x0 + 0.1, yT - 0.05, z0 + 0.1, x1 - 0.1, yT + 0.12, z1 - 0.1), M('concrete-weathered'), C(0.85));
    const ph = s.parapet ?? 0.7, t = 0.18;
    for (const g of [boxMM(x0, yT, z1 - t, x1, yT + ph, z1), boxMM(x0, yT, z0, x1, yT + ph, z0 + t), boxMM(x0, yT, z0 + t, x0 + t, yT + ph, z1 - t), boxMM(x1 - t, yT, z0 + t, x1, yT + ph, z1 - t)]) B.add(g, wallM, wt);
    for (const g of [boxMM(x0 - 0.02, yT + ph, z1 - t - 0.02, x1 + 0.02, yT + ph + 0.04, z1 + 0.02), boxMM(x0 - 0.02, yT + ph, z0 - 0.02, x1 + 0.02, yT + ph + 0.04, z0 + t + 0.02),
      boxMM(x0 - 0.02, yT + ph, z0, x0 + t + 0.02, yT + ph + 0.04, z1), boxMM(x1 - t - 0.02, yT + ph, z0, x1 + 0.02, yT + ph + 0.04, z1)]) B.add(g, mats.alu, C(0.85), false);
    // rooftop clutter
    const n = 1 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const ux = lerp(x0 + 1.2, x1 - 1.2, r()), uz = lerp(z0 + 1.2, z1 - 1.2, r());
      B.add(boxMM(ux - 0.4, yT + 0.12, uz - 0.15, ux + 0.4, yT + 0.68, uz + 0.15), M('plastic-white'), C(0.95, 0.93, 0.88));
    }
    if (s.tank) {
      const ux = lerp(x0 + 1.5, x1 - 1.5, r()), uz = lerp(z0 + 1.5, z1 - 1.5, r());
      B.add(boxMM(ux - 0.9, yT + 0.12, uz - 0.7, ux + 0.9, yT + 0.9, uz + 0.7), M('steel-galvanized'), C(0.85));
      B.add(boxMM(ux - 0.85, yT + 0.9, uz - 0.65, ux + 0.85, yT + 2.1, uz + 0.65), M('plastic-white'), C(0.9, 0.9, 0.86));
    }
    return yT + ph;
  }

  // ── balcony ──────────────────────────────────────────────────────────────
  function balcony(B, F, a, b, vF, depth, rail, o) {
    const r = o.r, wallM = o.wallM, wt = o.wallT;
    B.add(fbox(F, (a + b) / 2, vF - 0.08, depth / 2, b - a, 0.17, depth), M('concrete'), C(0.9));
    decal(B, F, a, vF - 0.17 - 1.2, b, vF - 0.17, 0.005, DEC.streaks, 0.3 + 0.3 * r());
    const top = vF + 1.1, fr = o.frame || C(0.85);
    if (rail === 'solid') {
      B.add(fbox(F, (a + b) / 2, vF + 0.5, depth - 0.05, b - a, 1.0, 0.1), wallM, wt);
      B.add(fbox(F, a + 0.05, vF + 0.5, depth / 2, 0.1, 1.0, depth - 0.1), wallM, wt);
      B.add(fbox(F, b - 0.05, vF + 0.5, depth / 2, 0.1, 1.0, depth - 0.1), wallM, wt);
      B.add(fbox(F, (a + b) / 2, vF + 1.02, depth - 0.05, b - a + 0.03, 0.05, 0.15), mats.alu, fr, false);
      decalRow(B, { ...F, o: P(F, 0, 0, depth), m: F.m.clone().setPosition(P(F, 0, 0, depth)) }, a, b, vF - 0.05, vF + 1.0, 0.002, [DEC.streaks, DEC.streaks2], 0.45, r, 2.0);
    } else {
      const n = Math.max(1, Math.round((b - a) / 1.3));
      for (let k = 0; k <= n; k++) B.add(fbox(F, lerp(a + 0.04, b - 0.04, k / n), vF + 0.55, depth - 0.04, 0.045, 1.1, 0.045), mats.alu, fr, false);
      B.add(fbox(F, (a + b) / 2, top, depth - 0.04, b - a + 0.02, 0.06, 0.09), mats.alu, fr, false);
      B.add(fbox(F, a + 0.03, top, depth / 2, 0.06, 0.06, depth), mats.alu, fr, false);
      B.add(fbox(F, b - 0.03, top, depth / 2, 0.06, 0.06, depth), mats.alu, fr, false);
      if (rail === 'glass') {
        const gm = M('glass-clear', { side: DS });
        B.add(fquad(F, a + 0.05, vF + 0.08, b - 0.05, top - 0.05, depth - 0.04), gm, C(1), false);
        B.add(fquadSide(F, a + 0.03, vF + 0.08, top - 0.05, 0.05, depth - 0.06), gm, C(1), false);
        B.add(fquadSide(F, b - 0.03, vF + 0.08, top - 0.05, depth - 0.06, 0.05), gm, C(1), false);
      } else {
        B.add(fquad(F, a + 0.03, vF + 0.06, b - 0.03, top - 0.03, depth - 0.04, [0, 0, (b - a) / 0.11, 1]), mats.rail, fr, false);
        B.add(fquadSide(F, a + 0.03, vF + 0.06, top - 0.03, 0.05, depth - 0.06, [0, 0, depth / 0.11, 1]), mats.rail, fr, false);
        B.add(fquadSide(F, b - 0.03, vF + 0.06, top - 0.03, depth - 0.06, 0.05, [0, 0, depth / 0.11, 1]), mats.rail, fr, false);
      }
    }
    if (o.laundry && r() < o.laundry) for (const dd of [depth * 0.45, depth * 0.75]) B.add(cylBetween(P(F, a + 0.15, vF + 1.55, dd), P(F, b - 0.15, vF + 1.55, dd), 0.016, 0.016, 5), mats.alu, C(0.95), false);
    if (o.ac) acUnit(B, F, lerp(a + 0.6, b - 0.6, r()), vF + 0.02, depth - 0.75, r);
  }

  /**
   * Generic building on an axis-aligned footprint.
   * s: { x0,x1,z0,z1,y0, floors, fh, found, wall, wallTint, roof:'gable'|'hip'|'shed'|'flat', ridge:'x'|'z',
   *      pitch, over, roofMat, roofTint, front:'n'|'s'|'e'|'w', balconies:[{side,floor,a,b,depth,rail}],
   *      lit, ac, antenna, detail(0|1), seed, frame (Color), apartment }
   */
  function building(B, s) {
    const r = geom.rng(s.seed || 1);
    const { x0, x1, z0, z1, y0 } = s;
    const floors = s.floors || 2, fh = s.fh || 2.85, found = s.found ?? 0.45;
    const H = found + floors * fh;
    const wallM = M(s.wall || 'siding'), wt = s.wallTint || C(1);
    const detail = s.detail ?? 1;
    const frame = s.frame || (r() < 0.5 ? C(0.95) : r() < 0.6 ? C(0.42, 0.36, 0.3) : C(0.25));
    B.add(boxMM(x0 - 0.03, y0 - 1.5, z0 - 0.03, x1 + 0.03, y0 + found, z1 + 0.03), M('concrete'), C(0.9));
    B.add(boxMM(x0, y0 + found, z0, x1, y0 + H, z1), wallM, wt);
    if (s.band) for (let f = 1; f < floors; f++) {
      const yb = y0 + found + f * fh;
      B.add(boxMM(x0 - 0.04, yb - 0.06, z0 - 0.04, x1 + 0.04, yb + 0.06, z1 + 0.04), s.bandMat || wallM, s.bandTint || C(wt.r * 0.82, wt.g * 0.82, wt.b * 0.82));
    }
    const balc = s.balconies || [];
    const opts = { r, frame, detail, lit: s.lit ?? 0.1, streak: s.streak ?? 0.3 };
    for (const side of ['s', 'n', 'e', 'w']) {
      const F = facade(side, x0, x1, z0, z1, y0);
      const role = side === s.front ? 'front' : side === 's' ? 'sun' : side === 'n' ? 'back' : 'side';
      let door = null;
      if (side === s.front && !s.noDoor) { const du = s.doorU ?? (r() < 0.5 ? 0.7 : F.L - 1.7); door = { u0: du, u1: du + 0.92 }; doorAt(B, F, du, found, { r, frame }); }
      for (let f = 0; f < floors; f++) {
        const vF = found + f * fh;
        const bl = balc.filter((q) => q.side === side && q.floor === f);
        for (const q of bl) balcony(B, F, q.a, q.b, vF, q.depth ?? 1.0, q.rail || 'alu', { r, wallM, wallT: wt, frame, laundry: 0.4, ac: q.ac });
        let u = 0.5 + r() * 0.5, guard = 0;
        while (u < F.L - 0.6 && guard++ < 40) {
          const onBal = bl.find((q) => u + 0.3 > q.a && u < q.b);
          let w, h, sill, frost = false, grille = false;
          if (onBal) { w = Math.min(1.75, onBal.b - u - 0.25); h = 1.95; sill = 0.08; if (w < 0.7) { u = onBal.b + 0.3; continue; } }
          else {
            const t = r();
            const big = role === 'front' || role === 'sun';
            if (s.apartment) { w = 1.65; h = role === 'back' ? 1.1 : 1.95; sill = role === 'back' ? 0.95 : 0.08; if (role === 'back' && r() < 0.4) { w = 0.75; h = 0.6; sill = 1.4; frost = true; } }
            else if (t < (big ? 0.18 : 0.45)) { w = 0.6 + 0.15 * Math.floor(r() * 2); h = 0.55 + r() * 0.25; sill = 1.45; frost = r() < 0.6; grille = f === 0 && r() < 0.7; }
            else if (big && f === 0 && t > 0.72) { w = 1.65; h = 1.95; sill = 0.08; }
            else { w = r() < 0.5 ? 1.2 : 1.65; h = 1.1; sill = 0.9; }
          }
          if (u + w > F.L - 0.45) { if (w > 0.9) { u += 0.3; continue; } break; }
          if (door && f === 0 && u < door.u1 + 0.35 && u + w > door.u0 - 0.45) { u = door.u1 + 0.5; continue; }
          if (onBal || r() < (role === 'back' ? 0.62 : 0.85)) {
            const closed = !onBal && !frost && r() < 0.12;
            windowAt(B, F, u, vF + sill, w, h, { ...opts, frost, grille, closed, shutterBox: !s.apartment && !frost && h < 1.9 && r() < 0.35 });
          }
          u += w + (s.apartment ? 0.9 + r() * 0.4 : 0.55 + r() * 1.4);
        }
      }
      // weathering
      decalRow(B, F, -0.03, F.L + 0.03, -0.05, found + 0.5 + r() * 0.4, 0.04, side === 'n' ? [DEC.moss, DEC.grime] : [DEC.grime, DEC.grime, DEC.moss], 0.75, r, 2.6);
      if (s.roof === 'flat') decalRow(B, F, 0, F.L, H + 0.7 - 2.6 - r() * 1.2, H + 0.7, 0.012, [DEC.streaks, DEC.streaks2, DEC.streaks], 0.65, r, 2.2);
      else if (detail && s.roof !== 'none') decalRow(B, F, 0, F.L, H - 0.55, H, 0.01, [DEC.soot], 0.35, r, 3.0);
      // AC units + downpipes
      if (detail && (role === 'side' || role === 'back') && r() < (s.ac ?? 0.7)) acUnit(B, F, 1.0 + r() * Math.max(0.1, F.L - 2.0), 0.0, 0.05, r);
      if (s.roof !== 'flat' && s.roof !== 'none' && (side === 's' || side === 'n') !== (s.ridge === 'z')) {
        const o = s.over ?? 0.5;
        const hp = H - (s.pitch ?? 0.45) * o - 0.12, gc = s.gutter || C(1.1, 1.05, 0.95);
        for (const uu of [0.16, F.L - 0.16]) if (r() < 0.75) {
          B.add(fbox(F, uu, hp / 2, 0.07, 0.065, hp, 0.065), M('plastic-gray'), gc, false);
          B.add(fbox(F, uu, hp - 0.05, (o + 0.1) / 2, 0.065, 0.065, o), M('plastic-gray'), gc, false);
        }
      }
    }
    let top;
    if (s.roof === 'flat') top = flatRoof(B, s, y0 + H, r, wallM, wt);
    else if (s.roof === 'none') top = y0 + H;
    else {
      top = roof(B, s, y0 + H, r);
      if (s.antenna && r() < s.antenna) {
        const cx = (x0 + x1) / 2 + (r() - 0.5) * (x1 - x0) * 0.4, cz = (z0 + z1) / 2;
        antenna(B, s.ridge === 'z' ? (x0 + x1) / 2 : cx, top + 0.05, s.ridge === 'z' ? (z0 + z1) / 2 + (r() - 0.5) * (z1 - z0) * 0.4 : cz, r);
      }
    }
    return { top, H };
  }

  return { building, facade, fbox, fquad, fquadSide, P, decal, decalRow, windowAt, doorAt, acUnit, balcony, beam, antenna };
}
