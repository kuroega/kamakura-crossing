// ─────────────────────────────────────────────────────────────────────────────
//  Everything on poles and in the air around 鎌倉高校前1号踏切
//   • Enoden simple catenary: steel poles (north side, every 32 m), swivel
//     cantilevers with insulators, messenger + zig-zag contact wire, droppers
//     near the crossing, feeder on pole tops, section insulators
//   • Japanese concrete utility poles (slope road both sides, Route 134 north
//     strip, crossing corners) with crossarms, insulators, transformers, LV racks,
//     telecom brackets, step bolts, number plates, ads, guy wires with guards,
//     small street lights — and the wiring between them, incl. the thick black
//     lashed cable bundle sagging over the crossing
//   • Route 134 sea-side street lights (curved arm, LED head)
//  API: build(ctx) → { root, update }
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import {
  positionLocal, normalLocal, cameraPosition, uv, color, float, vec3, mix, smoothstep, fract, length, max,
  mx_fractal_noise_float, mx_noise_float
} from 'three/tsl';
import {
  T, V3, paintMat, bumpNormal, wireMat, wireK, updateWireK, WireBuffer, spanPoint, insulatorGeom, signAtlas, withHeightUV
} from './crossing/shared.js';

export async function build(ctx) {
  const { cfg, geom, mat } = ctx;
  const root = new THREE.Group(); root.name = 'overhead';
  const B = new geom.Batcher({ castShadow: true, receiveShadow: true });
  const rnd = geom.rng(20261216);
  const atlas = signAtlas();
  const WB = new WireBuffer(), WS = new WireBuffer(), WC = new WireBuffer(), WT = new WireBuffer();

  // ── materials ────────────────────────────────────────────────────────────
  const H = uv().y;
  const concPole = (() => {
    const m = new THREE.MeshStandardNodeMaterial(); m.name = 'utility-pole';
    const P = positionLocal;
    const big = mx_fractal_noise_float(P.mul(vec3(1.6, 0.22, 1.6)), 3, 2.0, 0.5, 1.0);
    const streak = mx_fractal_noise_float(P.mul(vec3(26.0, 0.3, 26.0)), 2, 2.0, 0.5, 1.0);
    const fine = mx_noise_float(P.mul(38.0));
    let c = color(0x8b877e).mul(float(1.0).add(big.mul(0.1)).add(fine.mul(0.04)));
    c = c.mul(float(1.0).sub(smoothstep(0.0, 0.7, streak).mul(0.34)));
    c = mix(c, c.mul(0.7), smoothstep(0.35, 0.9, mx_noise_float(P.mul(vec3(3.0, 0.08, 3.0)))).mul(0.6));
    c = mix(c, c.mul(0.46).add(vec3(0.03, 0.032, 0.02)), smoothstep(1.3, 0.0, H).mul(0.7));
    c = mix(c, vec3(0.13, 0.16, 0.09), smoothstep(0.6, 0.0, H).mul(smoothstep(-0.1, 0.6, big)).mul(0.45));
    m.colorNode = c;
    m.roughnessNode = float(0.88).sub(streak.mul(0.04));
    return m;
  })();
  const catSteel = paintMat({ base: 0x51483f, H, grime: 0.5, grimeH: 0.9, salt: 0.14, saltScale: 1.7, rust: 0.32, rustScale: 3.2, rustLow: 0.9, roughness: 0.62, metalness: 0.2, mottle: 0.14, name: 'cat-pole' });
  const galv = paintMat({ base: 0x737674, metalness: 0.5, roughness: 0.58, salt: 0.28, saltScale: 5.0, rust: 0.24, rustScale: 9.0, name: 'galv-weathered' });
  const insul = mat('insulator');
  const trMat = paintMat({ base: 0x8b9398, roughness: 0.48, salt: 0.1, rust: 0.2, rustScale: 5, name: 'transformer' });
  const blackHW = paintMat({ base: 0x1b1b1a, roughness: 0.62, salt: 0.15, name: 'hw-black' });
  const lightPoleM = paintMat({ base: 0x7d807e, H, grime: 0.45, grimeH: 0.7, metalness: 0.35, roughness: 0.48, salt: 0.18, rust: 0.2, rustLow: 0.7, name: 'light-pole' });
  const headM = mat('plastic-gray');
  const glassM = new THREE.MeshStandardNodeMaterial({ color: 0xc9d0d4, roughness: 0.22, metalness: 0.0 }); glassM.name = 'led-glass';
  const stripes = mat('stripes-yb', { period: 0.36 });
  const concrete = mat('concrete');
  const wBlack = wireMat({ c: 0x151515, roughness: 0.55, name: 'wire-black' });
  const wSteel = wireMat({ c: 0x57534d, roughness: 0.45, metalness: 0.6, name: 'wire-steel' });
  const wCopper = wireMat({ c: 0x4b3527, roughness: 0.44, metalness: 0.8, name: 'wire-copper' });   // weathered (oxidised) copper
  const wThick = (() => {         // lashed cable bundle: helical lashing wire relief
    const m = new THREE.MeshStandardNodeMaterial(); m.name = 'cable-bundle';
    const q = uv();
    const ph = fract(q.x.div(0.075).add(q.y));
    const ridge = smoothstep(0.0, 0.22, ph).mul(smoothstep(1.0, 0.55, ph));
    const lump = mx_noise_float(vec3(q.x.mul(1.3), 0, 0)).mul(0.5).add(0.5);
    m.colorNode = mix(color(0x0a0a0a), color(0x2b2a27), ridge.mul(0.75)).mul(float(0.85).add(lump.mul(0.3)));
    m.roughnessNode = mix(float(0.78), float(0.42), ridge);
    m.normalNode = bumpNormal(ridge, 0.006);
    const d = length(cameraPosition.sub(positionLocal));
    m.positionNode = positionLocal.add(normalLocal.mul(max(d.mul(wireK).sub(0.035), 0.0)));
    m.castShadowPositionNode = positionLocal;
    return m;
  })();

  // ── geometry helpers ─────────────────────────────────────────────────────
  const box = (w, h, d) => geom.boxGeometryMeters(w, h, d);
  const insG = insulatorGeom();
  const insSimple = new THREE.CylinderGeometry(0.045, 0.06, 0.13, 6).translate(0, 0.065, 0);
  const cyl = (a, b, r, seg = 6) => geom.cylinderBetween(a, b, r, r, seg);
  const isNear = (x, z) => Math.abs(x) < 230 && z > -250;

  // ── concrete utility pole ────────────────────────────────────────────────
  // local frame: origin = foot, +X along the line, +Z = road side. Returns attachment points (world).
  function utilityPole({ x, z, g = null, Hh = 12.5, ang = 0, kit = {}, plate = 0 }) {
    g = g ?? cfg.groundY(x, z);
    const near = isNear(x, z);
    const ta = rnd() * Math.PI * 2, tm = (0.15 + rnd() * 0.5) * Math.PI / 180;
    const M = new THREE.Matrix4().compose(V3(x, g, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(ta) * tm, ang, Math.cos(ta) * tm, 'YXZ')), V3(1, 1, 1));
    const add = (geo, m, local, opts) => B.add(geo, m, local ? M.clone().multiply(local) : M, opts);
    const P = (lx, ly, lz) => V3(lx, ly, lz).applyMatrix4(M);
    const rb = 0.19, rt = 0.095;
    const rad = (y) => rb + (rt - rb) * (y + 0.4) / (Hh + 0.4);
    const out = { x, z, g, M, P, rad, Hh };
    add(withHeightUV(new THREE.CylinderGeometry(rt, rb, Hh + 0.4, near ? 14 : 8, 1).translate(0, (Hh + 0.4) / 2 - 0.4, 0)), concPole);
    add(new THREE.CylinderGeometry(rt + 0.01, rt + 0.012, 0.06, near ? 12 : 6), blackHW, T(0, Hh + 0.02, 0), { castShadow: false });

    const crossarm = (y, side, ang2, zs, key) => {
      const r = rad(y), ax = side * (r + 0.045);
      const L = new THREE.Matrix4().makeRotationY(ang2 || 0);
      const loc = (lx, ly, lz) => V3(lx, ly, lz).applyMatrix4(L);
      const armC = loc(ax, y, 0);
      add(box(0.08, 0.08, 1.95), galv, T(armC.x, y, armC.z, 0, ang2 || 0, 0));
      for (const s of [-1, 1]) add(cyl(loc(ax, y - 0.04, s * 0.6), loc(side * (rad(y - 0.62) + 0.01), y - 0.62, 0), 0.012, 4), galv);
      add(new THREE.CylinderGeometry(r + 0.012, r + 0.012, 0.1, 10, 1, true), galv, T(0, y, 0));
      out[key] = zs.map((zz) => {
        const p = loc(ax, y + 0.04, zz);
        add(near ? insG : insSimple, insul, T(p.x, p.y, p.z), { castShadow: false });
        return P(p.x, p.y + 0.125, p.z);
      });
    };
    if (kit.hv) crossarm(Hh - 0.45, 1, 0, [-0.8, -0.25, 0.8], 'hv');
    if (kit.hv2) crossarm(Hh - 1.3, kit.hv2Side ?? -1, kit.hv2Ang || 0, [-0.7, 0.0, 0.7], 'hv2');
    if (kit.tr) {                               // pole-mounted transformers (2 cans)
      const y = Hh - 3.1, r = rad(y), cx = -(r + 0.34);
      add(box(0.08, 0.08, 1.05), galv, T(-(r + 0.05), y + 0.5, 0));
      add(box(0.08, 0.08, 1.05), galv, T(-(r + 0.05), y - 0.3, 0));
      add(new THREE.CylinderGeometry(r + 0.012, r + 0.012, 0.1, 10, 1, true), galv, T(0, y + 0.5, 0));
      out.trTop = [];
      for (const s of [-1, 1]) {
        add(new THREE.CylinderGeometry(0.24, 0.24, 0.78, near ? 16 : 8), trMat, T(cx, y, s * 0.34));
        add(new THREE.CylinderGeometry(0.255, 0.25, 0.05, near ? 16 : 8), trMat, T(cx, y + 0.41, s * 0.34));
        add(box(0.06, 0.6, 0.1), trMat, T(cx + 0.24, y - 0.02, s * 0.34));
        for (const b of [-0.08, 0.08]) {
          add(insG, insul, T(cx + b, y + 0.43, s * 0.34, 0, 0, 0, 0.55), { castShadow: false });
          out.trTop.push(P(cx + b, y + 0.5, s * 0.34));
        }
      }
      for (const s of [-1, 1]) add(box(0.07, 0.2, 0.07), mat('plastic-white'), T(rad(Hh - 1.0) + 0.12, Hh - 1.0, s * 0.45), { castShadow: false });
    }
    if (kit.lv) {                               // low-voltage rack with spool insulators (road side)
      const y0 = Hh - 2.4, r = rad(y0);
      add(box(0.05, 0.85, 0.025), galv, T(0, y0 - 0.25, r + 0.02));
      out.lv = [0, 1, 2].map((i) => {
        const y = y0 - i * 0.26;
        add(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 8), insul, T(0, y, r + 0.09, Math.PI / 2, 0, 0), { castShadow: false });
        return P(0, y, r + 0.1);
      });
    }
    if (kit.tel) {                              // telecom: bracket on the back face, 2 cables
      const y = kit.telY ?? 7.4, r = rad(y);
      add(box(0.05, 0.05, 0.36), galv, T(0, y, -(r + 0.16)));
      add(cyl(V3(0, y - 0.3, -r), V3(0, y - 0.02, -(r + 0.3)), 0.01, 4), galv);
      out.tel = [P(0, y - 0.04, -(r + 0.3)), P(0, y - 0.38, -(r + 0.2))];
      add(box(0.08, 0.1, 0.06), blackHW, T(0, y - 0.38, -(r + 0.16)), { castShadow: false });
    }
    if (kit.thick) {
      const y = kit.thickY ?? 6.3, r = rad(y);
      add(box(0.1, 0.14, 0.12), blackHW, T(0, y + 0.02, -(r + 0.08)));
      add(new THREE.CylinderGeometry(r + 0.01, r + 0.01, 0.05, 10, 1, true), galv, T(0, y + 0.02, 0));
      out.thick = P(0, y, -(r + 0.16));
    }
    if (kit.light) {                            // small LED street light (防犯灯), road side
      const y = 5.4, r = rad(y);
      add(cyl(V3(0, y, r), V3(0, y + 0.28, r + 0.8), 0.022, 6), galv);
      add(box(0.13, 0.06, 0.34), headM, T(0, y + 0.3, r + 0.9, -0.08, 0, 0));
      add(new THREE.PlaneGeometry(0.1, 0.26), glassM, T(0, y + 0.268, r + 0.9, Math.PI / 2 - 0.08, 0, 0), { castShadow: false });
    }
    if (kit.bolts && near) {                    // step bolts (足場ボルト)
      for (let y = 2.5, k = 0; y < Hh - 0.9; y += 0.45, k++) {
        const s = k % 2 ? 1 : -1, r = rad(y);
        const bg = new THREE.CylinderGeometry(0.011, 0.011, 0.2, 4).rotateX(Math.PI / 2);
        add(bg, galv, T(0, y, s * (r + 0.09)), { castShadow: false });
      }
    }
    if (plate !== false) {                      // number plate (road side)
      const r = rad(2.1);
      add(atlas.plane(0.085, 0.34, 'pole' + (plate % 6)), atlas.material, T(0, 2.1, r + 0.004), { castShadow: false });
    }
    if (kit.ad !== undefined) {
      const r = rad(2.9);
      add(atlas.plane(0.28, 0.98, 'ad' + kit.ad), atlas.material, T(0, 2.9, r + 0.008), { castShadow: false });
      for (const by of [2.48, 3.32]) add(new THREE.CylinderGeometry(r + 0.006, r + 0.006, 0.02, 10, 1, true), galv, T(0, by, 0), { castShadow: false });
    }
    if (kit.sleeve) add(new THREE.CylinderGeometry(rad(2) + 0.012, rad(0.3) + 0.012, 1.7, 14, 1, true), stripes, T(0, 1.15, 0), { castShadow: false });
    if (kit.guy !== undefined) {                              // guy wire to the ground + yellow guard
      const a = kit.guy, top = P(0, Hh - 1.6, 0);
      const dir = V3(Math.cos(a), 0, Math.sin(a)).applyMatrix4(new THREE.Matrix4().extractRotation(M));
      const anc = V3(x + dir.x * 4.0, g + 0.02, z + dir.z * 4.0);
      if (kit.guyG !== undefined) anc.y = kit.guyG;
      WS.tube([top, anc], 0.007, 3);
      const d = top.clone().sub(anc).normalize();
      B.add(cyl(anc.clone().addScaledVector(d, -0.05), anc.clone().addScaledVector(d, 1.9), 0.034, 10), stripes, null, { castShadow: true });
      B.add(box(0.3, 0.1, 0.3), concrete, T(anc.x, anc.y - 0.04, anc.z));
      ctx.addCollider({ type: 'cyl', x: anc.x + d.x * 0.5, z: anc.z + d.z * 0.5, r: 0.06, y0: anc.y, y1: anc.y + 1.5 });
    }
    ctx.addCollider({ type: 'cyl', x, z, r: 0.2, y0: g - 0.2, y1: g + Hh });
    return out;
  }

  // steel tube pole (thin, dark) — e.g. the cable support pole at the SW corner
  function steelPole(x, z, Hh, r = 0.085) {
    const g = cfg.groundY(x, z);
    B.add(withHeightUV(new THREE.CylinderGeometry(r * 0.85, r, Hh + 0.3, 12).translate(0, (Hh + 0.3) / 2 - 0.3, 0)), catSteel, T(x, g, z));
    B.add(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.05, 10), blackHW, T(x, g + Hh + 0.02, z));
    ctx.addCollider({ type: 'cyl', x, z, r: r + 0.03, y0: g, y1: g + Hh });
    return g;
  }

  // ── wiring helpers ───────────────────────────────────────────────────────
  const segFor = (L, near) => (near ? Math.max(8, Math.min(18, Math.round(L / 2.2))) : 5);
  function hang(buf, a, b, k, r, near = true, radial = 3) {
    const L = a.distanceTo(b);
    buf.span(a, b, k * L, r, segFor(L, near), radial, buf === WT ? 'around' : 'radius');
  }
  function connectSets(A, Bs, k, r, buf = WB, near = true, sortAxis = null) {
    if (!A || !Bs) return;
    let a = A, b = Bs;
    if (sortAxis) { a = [...A].sort((p, q) => p[sortAxis] - q[sortAxis]); b = [...Bs].sort((p, q) => p[sortAxis] - q[sortAxis]); }
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) hang(buf, a[i], b[i], k * (i === 0 ? 1 : 0.9 + rnd() * 0.25), r, near);
  }
  function closure(a, b, k, t) {               // telecom closure hanging on a cable
    const L = a.distanceTo(b), p = spanPoint(a, b, k * L, t), q = spanPoint(a, b, k * L, t + 0.3 / L);
    const d = q.clone().sub(p).normalize();
    B.add(cyl(p.clone().addScaledVector(d, -0.28).setY(p.y - 0.08), p.clone().addScaledVector(d, 0.28).setY(p.y - 0.08), 0.075, 10), blackHW);
  }

  // ── Enoden catenary ──────────────────────────────────────────────────────
  const zP = cfg.TRACK.catenaryPoleZ, CW = cfg.TRACK.contactWireY, MW = cfg.TRACK.messengerWireY;
  const cats = [];
  for (let k = -25; k <= 24; k++) {
    const x = 6.3 + 32 * k;
    if (x < cfg.TRACK.xMin + 5 || x > cfg.TRACK.xMax - 5) continue;
    const near = Math.abs(x) < 170;
    const stg = (k & 1) ? -0.2 : 0.2;
    const ta = rnd() * 6.28, tm = (0.1 + rnd() * 0.35) * Math.PI / 180;
    const M = new THREE.Matrix4().compose(V3(x, 0, zP), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(ta) * tm, 0, Math.cos(ta) * tm)), V3(1, 1, 1));
    const add = (geo, m, local, opts) => B.add(geo, m, local ? M.clone().multiply(local) : M, opts);
    const L = (lx, ly, lz) => V3(lx, ly, lz);
    const W = (v) => v.clone().applyMatrix4(M);
    add(box(0.62, 0.6, 0.62), concrete, T(0, -0.55, 0));
    add(withHeightUV(new THREE.CylinderGeometry(0.112, 0.135, 8.85, near ? 14 : 8).translate(0, 8.85 / 2 - 0.45, 0), -0.1), catSteel);
    add(new THREE.CylinderGeometry(0.12, 0.12, 0.06, near ? 12 : 6), blackHW, T(0, 8.43, 0));
    const lzT = -zP;                                  // local z of the track centre
    // cantilever: main pipe + stay + messenger hanger
    add(cyl(L(0, 6.42, 0.12), L(0, 6.42, lzT + 0.35), 0.03, 6), galv);
    add(cyl(L(0, 7.72, 0.11), L(0, 6.44, lzT - 0.3), 0.024, 6), galv);
    add(new THREE.CylinderGeometry(0.128, 0.128, 0.12, 10, 1, true), galv, T(0, 6.42, 0));
    add(new THREE.CylinderGeometry(0.124, 0.124, 0.1, 10, 1, true), galv, T(0, 7.72, 0));
    add(cyl(L(0, 6.42, lzT), L(0, 6.13, lzT), 0.012, 4), galv);
    add(near ? insG : insSimple, insul, T(0, 6.12, lzT, Math.PI, 0, 0), { castShadow: false });
    add(box(0.12, 0.05, 0.05), galv, T(0, MW + 0.02, lzT), { castShadow: false });
    // registration (pull-off): lower pipe, drop link, steady arm
    const lze = lzT + stg - 0.55;
    add(cyl(L(0, 5.32, 0.12), L(0, 5.32, lze), 0.022, 6), galv);
    add(cyl(L(0, 6.42, lze), L(0, 5.32, lze), 0.01, 4), galv);
    add(cyl(L(0, 5.3, lze), L(0, CW + 0.02, lzT + stg), 0.012, 4), galv);
    add(box(0.08, 0.04, 0.04), galv, T(0, CW + 0.015, lzT + stg), { castShadow: false });
    if (near) {
      for (const [y, lz] of [[6.42, 0.5], [5.32, 0.5]]) add(insG, insul, T(0, y, lz - 0.07, Math.PI / 2, 0, 0, 1.05), { castShadow: false });
      add(insG, insul, T(0, 7.6, 0.33, Math.PI / 2 - 0.45, 0, 0), { castShadow: false });
      add(cyl(L(0, 7.9, -0.13), L(0, -0.2, -0.14), 0.013, 5), blackHW, null, { castShadow: false });
      add(box(0.17, 0.11, 0.012), galv, T(0, 2.05, 0.138), { castShadow: false });
      add(atlas.plane(0.16, 0.1, 'cat' + ((k + 100) % 4)), atlas.material, T(0, 2.05, 0.145), { castShadow: false });
    }
    // feeder crossarm on top
    add(box(0.06, 0.06, 0.7), galv, T(0, 8.24, -0.12));
    add(near ? insG : insSimple, insul, T(0, 8.27, -0.38), { castShadow: false });
    cats.push({ x, near, msg: W(L(0, MW, lzT)), cw: W(L(0, CW, lzT + stg)).setY(CW), feed: W(L(0, 8.395, -0.38)) });
    ctx.addCollider({ type: 'cyl', x, z: zP, r: 0.15, y0: -0.6, y1: 8.4 });
  }
  const msgSag = 0.32;
  for (let i = 0; i < cats.length - 1; i++) {
    const a = cats[i], b = cats[i + 1], near = a.near || b.near;
    WS.span(a.msg, b.msg, msgSag, 0.0065, near ? 12 : 4, 3);
    WC.tube([a.cw, b.cw], 0.0065, 3);
    WC.span(a.feed, b.feed, 0.45, 0.0095, near ? 10 : 4, 3);
    if (Math.abs((a.x + b.x) / 2) < 150) {
      for (const f of [0.12, 0.31, 0.5, 0.69, 0.88]) {
        const top = spanPoint(a.msg, b.msg, msgSag, f), bot = new THREE.Vector3().lerpVectors(a.cw, b.cw, f);
        bot.y += 0.012; top.y -= 0.006;
        WC.tube([top, bot], 0.0035, 3);
        B.add(box(0.05, 0.025, 0.025), galv, T(bot.x, bot.y, bot.z), { castShadow: false });
      }
    }
  }
  // section insulators in the contact wire near the crossing
  for (const sx of [-18.5, 22.0]) {
    const i = cats.findIndex((c, j) => j < cats.length - 1 && c.x <= sx && cats[j + 1].x > sx);
    if (i < 0) continue;
    const a = cats[i], b = cats[i + 1], t = (sx - a.x) / (b.x - a.x), p = new THREE.Vector3().lerpVectors(a.cw, b.cw, t);
    B.add(box(0.95, 0.045, 0.07), blackHW, T(p.x, p.y + 0.03, p.z));
    for (const s of [-1, 1]) B.add(box(0.75, 0.014, 0.014), galv, T(p.x, p.y - 0.008, p.z + s * 0.045), { castShadow: false });
  }

  // ── Route 134 north-strip pole line (z ≈ 2.95) ──────────────────────────
  const zR = 2.95;
  const r134 = [];
  const xsE = [10.5], xsW = [-7.6];
  for (let x = 10.5 + 35; x <= 600; x += 35) xsE.push(x);
  for (let x = -7.6 - 35; x >= -600; x -= 35) xsW.push(x);
  const xsR = [...xsW.reverse(), ...xsE];
  xsR.forEach((x, i) => {
    const near = Math.abs(x) < 230;
    const corner = x === -7.6 || x === 10.5;
    const kit = { hv: true, lv: near, tel: true, thick: true, bolts: near && Math.abs(x) < 130, tr: near && (i % 3 === 1 || x === 10.5) };
    if (corner) { kit.hv2 = true; kit.hv2Ang = Math.PI / 2; kit.hv2Side = 1; }
    if (x === -7.6) kit.guy = Math.PI;            // guy along the line, westward
    r134.push(utilityPole({ x, z: zR, Hh: corner ? 12.8 : 12 + rnd() * 0.8, ang: 0, kit, plate: i }));
  });
  for (let i = 0; i < r134.length - 1; i++) {
    const a = r134[i], b = r134[i + 1], near = isNear(a.x, 0) || isNear(b.x, 0);
    const crossing = a.x === -7.6 && b.x === 10.5;
    connectSets(a.hv, b.hv, 0.012, 0.0075, WB, near);
    if (a.lv && b.lv) connectSets(a.lv, b.lv, 0.02, 0.0065, WB, near);
    if (near) connectSets(a.tel, b.tel, 0.022, 0.0085, WB, near);
    else hang(WB, a.tel[0], b.tel[0], 0.022, 0.0085, false);
    if (!crossing) hang(WT, a.thick, b.thick, 0.035, 0.036, near, near ? 6 : 4);
    if (near && i % 2 === 0 && a.tel && b.tel) closure(a.tel[0], b.tel[0], 0.022, 0.15);
  }
  const C_SW = r134.find((p) => p.x === -7.6), C_SE = r134.find((p) => p.x === 10.5);

  // thin steel pole at the SW corner carrying the cable bundle
  const stX = -6.35, stZ = 2.7;
  const stG = steelPole(stX, stZ, 8.2);
  const stClamp = V3(stX, stG + 6.25, stZ - 0.12);
  B.add(box(0.12, 0.16, 0.14), blackHW, T(stX, stG + 6.25, stZ - 0.08));
  B.add(box(0.12, 0.16, 0.14), blackHW, T(stX, stG + 7.25, stZ - 0.1));

  // ── slope road pole lines ────────────────────────────────────────────────
  const westZ = [-10.5, -36.5, -70, -103, -137, -171, -205, -237];
  const eastZ = [-24, -57, -90, -124, -158, -192, -226];
  const west = westZ.map((z, i) => utilityPole({
    x: -4.62, z, ang: Math.PI / 2, Hh: i === 0 ? 14 : 12.5 + rnd() * 1.2, plate: i + 2,
    kit: {
      hv: true, hv2: i === 0, tr: i === 0 || i === 3, lv: true, tel: true, thick: true, telY: 7.6, thickY: 6.9,
      light: i % 2 === 1, bolts: true, sleeve: i === 0, ad: i === 1 ? 0 : i === 4 ? 2 : undefined,
      guy: i === 0 ? -Math.PI / 2 : i === westZ.length - 1 ? 0 : undefined
    }
  }));
  const east = eastZ.map((z, i) => utilityPole({
    x: 4.68, z, ang: -Math.PI / 2, Hh: 12 + rnd() * 1.4, plate: i + 4,
    kit: { hv: true, lv: true, tel: true, telY: 7.3, light: i % 2 === 0, bolts: true, sleeve: i === 0, ad: i === 2 ? 1 : undefined, tr: i === 2 }
  }));
  const hub = west[0], E0 = east[0];
  for (const line of [west, east]) for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    connectSets(a.hv, b.hv, 0.012, 0.0075);
    connectSets(a.lv, b.lv, 0.02, 0.0065);
    connectSets(a.tel, b.tel, 0.022, 0.0085);
    if (a.thick && b.thick) hang(WT, a.thick, b.thick, 0.035, 0.034, true, 6);
    if (i === 1) closure(a.tel[0], b.tel[0], 0.022, 0.2);
  }
  // hub → SW corner (crossing over the track, well above the catenary)
  connectSets(hub.hv, C_SW.hv2, 0.01, 0.0075, WB, true, 'x');
  connectSets(hub.lv, C_SW.lv, 0.018, 0.0065, WB, true, 'y');
  connectSets(hub.tel, C_SW.tel, 0.02, 0.0085, WB, true, 'y');
  // E0 → SE corner
  connectSets(E0.hv, C_SE.hv2, 0.01, 0.0075, WB, true, 'x');
  connectSets(E0.tel, C_SE.tel, 0.02, 0.0085, WB, true, 'y');
  // cross-road spans
  connectSets(hub.lv, E0.lv, 0.02, 0.0065, WB, true, 'y');
  hang(WB, west[1].tel[0], east[1].tel[1], 0.025, 0.0075);
  hang(WB, west[2].lv[2], east[2].lv[2], 0.03, 0.006);
  hang(WB, east[0].tel[0], hub.tel[1], 0.03, 0.007);
  // transformer drops
  for (const p of [hub, west[3], C_SE, east[2], ...r134.filter((q) => q.trTop && q !== C_SE)]) {
    if (!p.trTop || !p.hv) continue;
    for (let j = 0; j < 2; j++) {
      const a = p.hv[j], b = p.trTop[j * 2];
      WB.tube([a, V3((a.x + b.x) / 2, Math.max(a.y, b.y) - 0.35, (a.z + b.z) / 2), b], 0.005, 3);
    }
    if (p.lv) WB.tube([p.trTop[1], p.lv[0]], 0.006, 3);
  }
  // service drops to the houses (upper slope)
  for (const [line, sx] of [[west, -1], [east, 1]]) line.forEach((p, i) => {
    if (p.z > -35 || !p.lv) return;
    const n = 1 + (i % 2);
    for (let k = 0; k < n; k++) {
      const hz = p.z + (k ? -1 : 1) * (3 + rnd() * 6), hy = cfg.slopeY(hz) + 4.3 + rnd() * 1.4;
      const end = V3(sx * (8.25 + rnd() * 0.6), hy, hz);
      hang(WB, p.lv[2 - k], end, 0.025, 0.006);
      B.add(box(0.08, 0.08, 0.08), blackHW, T(end.x - sx * 0.03, end.y, end.z), { castShadow: false });
    }
  });

  // ── the thick black cable bundle over the crossing ──────────────────────
  {
    // SE corner pole → sag over the crossing → SW steel pole → bend up → over the track → hub
    const a = C_SE.thick, b = stClamp, L = a.distanceTo(b), sag = 0.95;
    const pts = [];
    for (let i = 0; i <= 28; i++) { const t = i / 28; pts.push(spanPoint(a, b, sag, t, V3())); }
    pts.push(V3(stX + 0.02, stG + 6.55, stZ - 0.22), V3(stX + 0.06, stG + 6.95, stZ - 0.42), V3(stX + 0.1, stG + 7.2, stZ - 0.75));
    const c = pts[pts.length - 1], d = hub.thick, L2 = c.distanceTo(d);
    for (let i = 1; i <= 16; i++) { const t = i / 16; pts.push(spanPoint(c, d, 0.03 * L2, t, V3())); }
    WT.tube(pts, 0.04, 7, 'around');
    // second bundle continuing west along Route 134
    hang(WT, stClamp, C_SW.thick, 0.02, 0.036, true, 6);
    // a thinner companion cable over the crossing (slightly higher, less sag)
    hang(WB, C_SE.tel[1], V3(stX, stG + 7.25, stZ - 0.16), 0.028, 0.011, true, 3);
  }
  // (re-tube the bundle spans with 'around' uvs for the lashing pattern)
  // NOTE: hang() above uses radius-uv; the bundle shader only needs uv.x continuity.

  // ── Route 134 street lights (sea side) ───────────────────────────────────
  {
    const zL = 14.28, gL = cfg.R134.y + 0.15;
    const armCurve = new THREE.CatmullRomCurve3([V3(0, 7.7, 0), V3(0, 8.3, -0.12), V3(0, 8.62, -0.55), V3(0, 8.74, -1.3), V3(0, 8.78, -2.35)]);
    const armG = withHeightUV(new THREE.TubeGeometry(armCurve, 10, 0.045, 7, false));
    const poleG = withHeightUV(new THREE.CylinderGeometry(0.068, 0.095, 7.8, 10).translate(0, 3.9, 0));
    for (let x = -597.5; x <= 600; x += 35) {
      const near = Math.abs(x) < 240;
      const Mx = T(x, gL, zL, 0, (rnd() - 0.5) * 0.02, 0);
      const add = (g, m, local, o) => B.add(g, m, local ? Mx.clone().multiply(local) : Mx, o);
      add(poleG, lightPoleM);
      add(armG, lightPoleM);
      add(box(0.3, 0.09, 0.66), headM, T(0, 8.76, -2.62, 0.05, 0, 0));
      add(new THREE.PlaneGeometry(0.22, 0.5), glassM, T(0, 8.712, -2.62, Math.PI / 2 + 0.05, 0, 0), { castShadow: false });
      if (near) {
        add(box(0.42, 0.1, 0.42), concrete, T(0, 0.0, 0));
        add(box(0.1, 0.32, 0.02), lightPoleM, T(0, 0.9, 0.08), { castShadow: false });
      }
      ctx.addCollider({ type: 'cyl', x, z: zL, r: 0.11, y0: gL, y1: gL + 8 });
    }
  }

  // ── assemble ─────────────────────────────────────────────────────────────
  root.add(B.build('overhead'));
  for (const [buf, m, name] of [[WB, wBlack, 'wires-black'], [WS, wSteel, 'wires-steel'], [WC, wCopper, 'wires-copper'], [WT, wThick, 'cable-bundle']]) {
    if (!buf.n) continue;
    const mesh = new THREE.Mesh(buf.build(), m);
    mesh.name = name; mesh.castShadow = name === 'cable-bundle'; mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  updateWireK(ctx.camera, ctx.renderer);
  return {
    root,
    update() { updateWireK(ctx.camera, ctx.renderer); }
  };
}
