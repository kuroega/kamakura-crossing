// ─────────────────────────────────────────────────────────────────────────────
//  Roadside props around 鎌倉高校前1号踏切:
//   curve mirrors, traffic signs (canvas faces, real Japanese designs), NW-corner
//   manners / warning boards, tourist & residential maps, bus stop, guard pipes,
//   W-beam guardrail, delineator posts, stainless & sea-side bollards with cables,
//   manholes / gratings (flush), vending machine + recycling bins, parked bicycles
//   and scooters (NE corner), traffic cones, leaf / litter drifts in the gutters.
//  Everything static is merged per material (geom.Batcher); leaves are instanced.
//  API: build(ctx) → { root }
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { texture, uv, vec2, float, mod, floor, instanceIndex, varying } from 'three/tsl';
import { weathered, vertexColored, vc, vcPost, setVC, ringCyl, vcolor, groundAt, surfY, SHAPES, shapeGeo, quadGeo, makeCanvas, canvasToTexture, hash3 } from './roadside/common.js';
import { buildSignAtlas, addPost, addPlate, TF, edgeBand } from './roadside/signs.js';
import { buildBoardAtlas, buildVendingMaterial } from './roadside/boards.js';
import { buildIron, addCover, addGrating } from './roadside/iron.js';
import { bicycleParts, scooterParts } from './roadside/bikes.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const flipped = (g) => { const f = g.clone(); const ix = f.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 2]; ix[i + 2] = t; } const n = f.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); return f; };

export async function build(ctx) {
  const { cfg, geom, mat } = ctx;
  const root = new THREE.Group(); root.name = 'roadside';
  const rnd = geom.rng(9134);
  const B = new geom.Batcher({ castShadow: true, receiveShadow: true, keepColor: true });
  const M = {
    galv: weathered('rs-galv', { base: 0xa2a4a0, rough: 0.5, metal: 0.72, rust: 0.95, chalk: 1.0, grime: 0.9 }),
    white: weathered('rs-white', { base: 0xe0ded6, rough: 0.42, rust: 1.05, chalk: 0.5, grime: 1.0 }),
    orange: weathered('rs-orange', { base: 0xd4561c, rough: 0.46, rust: 0.8, chalk: 0.7, chalkCol: 0xe2a07a, grime: 0.9 }),
    black: weathered('rs-black', { base: 0x1c1c1b, rough: 0.5, rust: 0.6, chalk: 0.6, chalkCol: 0x7a7872, grime: 0.6 }),
    mirror: mat('mirror'),
    chrome: mat('chrome', { roughness: 0.24 }),
    rubber: mat('rubber-black'),
    paintVC: vertexColored('rs-paint', { rough: 0.42 }),
    wire: mat('wire'),
    concrete: mat('concrete-weathered')
  };
  const signs = buildSignAtlas(rnd); M.sign = signs.material;
  const boards = buildBoardAtlas(rnd); M.board = boards.material;
  const iron = buildIron(rnd); M.iron = iron.material;
  M.vend = buildVendingMaterial(rnd);
  const SC = signs.cells, BC = boards.cells, IC = iron.cells;
  const add = (g, m, T, o) => { if (!g.attributes.color) vc(g, 0.25, 0.25, 0.3); B.add(g, m, T, o); };
  const yawTo = (nx, nz) => Math.atan2(nx, nz);          // yaw whose local +Z points along (nx, nz)
  const N = Math.PI, S = 0;                               // face north (−Z) / face south (+Z)

  // ═══ curve mirrors (カーブミラー) ═══════════════════════════════════════════
  function curveMirror(x, z, faceYaw, { h = 3.4, dia = 0.8, plate = true } = {}) {
    const gy = groundAt(x, z);
    const pole = ringCyl(0.038, h, { yb: -0.15, radial: 14 });
    vcPost(pole, h, { foot: 0.4, top: 0.12, rust: 0.8, base: 0.12, chalk: 0.8 });
    add(pole, M.orange, TF(x, gy, z));
    add(vc(new THREE.SphereGeometry(0.043, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, h, 0), 0.6, 0.3, 0.6), M.orange, TF(x, gy, z));
    ctx.addCollider({ type: 'cyl', x, z, r: 0.08, y0: gy - 0.1, y1: gy + h });
    const R = dia / 2, nx = Math.sin(faceYaw), nz = Math.cos(faceYaw);
    const T = TF(x + nx * 0.13, gy + h - 0.36, z + nz * 0.13, faceYaw);
    const Rc = 2.2, th = Math.asin(R / Rc);
    const face = new THREE.SphereGeometry(Rc, 44, 7, 0, Math.PI * 2, 0, th).rotateX(Math.PI / 2).translate(0, 0, -Rc * Math.cos(th) + 0.004);
    add(vc(face, 0, 0, 0), M.mirror, T, { castShadow: false });
    add(vc(new THREE.TorusGeometry(R + 0.012, 0.026, 8, 48).scale(1, 1, 1.7), 0.35, 0.3, 0.65), M.orange, T);
    add(vc(new THREE.TorusGeometry(R - 0.004, 0.011, 5, 48).translate(0, 0, 0.012), 0.1, 0.2, 0.3), M.black, T, { castShadow: false });
    const back = new THREE.SphereGeometry(R + 0.03, 36, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 1, 0.2).translate(0, 0, -0.012);
    add(vc(back, 0.4, 0.35, 0.45), M.orange, T);
    const hood = new THREE.CylinderGeometry(R + 0.04, R + 0.04, 0.08, 24, 1, true, Math.PI * 0.7, Math.PI * 0.6).rotateX(Math.PI / 2).translate(0, 0, 0.03);
    add(vc(hood, 0.35, 0.3, 0.25), M.orange, T); add(vc(flipped(hood), 0.35, 0.5, 0.2), M.orange, T);
    add(vc(new THREE.BoxGeometry(0.07, 0.1, 0.09).translate(0, 0, -0.1), 0.7, 0.4, 0.5), M.galv, T);
    add(vc(new THREE.CylinderGeometry(0.046, 0.046, 0.06, 12, 1, true).translate(0, h - 0.36, 0), 0.8, 0.4, 0.5), M.galv, TF(x, gy, z));
    if (plate) {
      const Tp = TF(x + nx * 0.045, gy + 2.15, z + nz * 0.045, faceYaw);
      add(vc(quadGeo(0.12, 0.48, SC.mplate), 0, 0, 0), M.sign, Tp);
      add(vc(quadGeo(0.12, 0.48).rotateY(Math.PI).translate(0, 0, -0.002), 0.5, 0.3, 0.6), M.galv, Tp);
      for (const dy of [-0.16, 0.16]) add(vc(new THREE.CylinderGeometry(0.044, 0.044, 0.025, 12, 1, true).translate(0, 2.15 + dy, 0), 0.8, 0.4, 0.5), M.galv, TF(x, gy, z));
    }
  }
  curveMirror(-4.45, -4.75, yawTo(0.3, -0.95));                    // west sidewalk at the crossing (r16/r25)
  curveMirror(6.25, 3.0, yawTo(-0.5, -0.86), { plate: false });   // junction, Route 134 north strip
  curveMirror(-4.45, -34.3, yawTo(0.97, 0.24));                   // opposite the east side street (z −37…−31.5), facing it

  // ═══ traffic signs ═════════════════════════════════════════════════════════
  const sp = (x, z, h, plates, o = {}) => { const gy = addPost(ctx, B, M, x, z, h, o); for (const p of plates) addPlate(B, M, SC, { ...p, x, z, y: gy + p.y, r: o.r }); return gy; };
  const tri = SHAPES.triDown(), circ = SHAPES.circle(), sq = SHAPES.square(), dia = SHAPES.diamond(), rect3 = SHAPES.rect(1, 1, 0.03);
  sp(4.42, -7.6, 2.85, [{ cell: 'tomare', pts: tri, w: 0.8, h: 0.8, y: 2.42, yaw: N, barW: (fy) => (fy > 0 ? 0.8 : 0.35) }]);
  sp(4.42, -6.0, 2.95, [{ cell: 'oudan', pts: sq, w: 0.6, h: 0.6, y: 2.6, yaw: N, back: 'oudan' }]);
  sp(4.45, -19.8, 2.75, [{ cell: 'chusha', pts: circ, w: 0.6, h: 0.6, y: 2.38, yaw: N }, { cell: 'p820', pts: rect3, w: 0.6, h: 0.2, y: 1.93, yaw: N, bars: false }]);
  sp(4.45, -60, 2.85, [{ cell: 'fumikiri', pts: dia, w: 0.85, h: 0.85, y: 2.42, yaw: N }, { cell: 'p60', pts: rect3, w: 0.6, h: 0.2, y: 1.84, yaw: N, bars: false }]);
  sp(-4.45, -40.5, 2.75, [{ cell: 'limit30', pts: circ, w: 0.6, h: 0.6, y: 2.38, yaw: S }]);
  sp(4.45, -88, 2.75, [{ cell: 'limit30', pts: circ, w: 0.6, h: 0.6, y: 2.38, yaw: N }]);
  // NW corner: railway-side pentagon + 大型等通行止め on an arm, both facing Route 134 (south)
  {
    const gy = sp(-3.4, -2.72, 2.9, [{ cell: 'pent', pts: SHAPES.triUpPent(), w: 0.6, h: 0.72, y: 2.3, yaw: S }]);
    add(vc(geom.cylinderBetween(V3(-3.4, gy + 2.45, -2.72), V3(-3.95, gy + 2.45, -2.72), 0.022, 0.022, 8), 0.6, 0.3, 0.7), M.galv);
    addPlate(B, M, SC, { cell: 'truckNo', pts: circ, w: 0.6, h: 0.6, x: -3.98, z: -2.72, y: gy + 2.45, yaw: S, r: 0.022, bars: false });
    addPlate(B, M, SC, { cell: 'pTruck', pts: rect3, w: 0.45, h: 0.15, x: -3.98, z: -2.72, y: gy + 2.03, yaw: S, r: 0.022, bars: false });
  }
  // route shield + direction board at the junction (faces traffic leaving the crossing)
  {
    const x0 = -6.7, z0 = 3.12, gy = addPost(ctx, B, M, x0, z0, 3.35, { r: 0.038 });
    addPlate(B, M, SC, { cell: 'dir', pts: SHAPES.rect(1, 1, 0.02), w: 1.2, h: 0.6, x: x0, z: z0, y: gy + 2.4, yaw: yawTo(0.25, -0.97), r: 0.038 });
    addPlate(B, M, SC, { cell: 'r134', pts: SHAPES.shield(), w: 0.5, h: 0.5, x: x0, z: z0, y: gy + 3.0, yaw: yawTo(0.25, -0.97), r: 0.038 });
  }
  sp(-16.75, 3.22, 2.4, [{ cell: 'hydrant', pts: SHAPES.rect(1, 1, 0.04), w: 0.33, h: 0.5, y: 2.05, yaw: N }]);

  // bus stop (sea-side sidewalk)
  {
    const x = 4.5, z = 13.62, gy = groundAt(x, z);
    add(vc(new THREE.CylinderGeometry(0.27, 0.3, 0.07, 24).translate(0, 0.035, 0), 0.4, 0.8, 0.3), M.black, TF(x, gy, z));
    addPost(ctx, B, M, x, z, 2.4, { r: 0.03, y0: gy + 0.06, mat: M.white });
    addPlate(B, M, SC, { cell: 'bus', pts: circ, w: 0.46, h: 0.46, x, z, y: gy + 2.2, yaw: N, back: 'bus', bars: false, r: 0.03 });
    const Tt = TF(x, gy + 1.38, z - 0.05, N);
    add(vc(new THREE.BoxGeometry(0.34, 0.47, 0.05), 0.4, 0.4, 0.6), M.white, Tt);
    add(vc(quadGeo(0.3, 0.42, BC.timetable).translate(0, 0, 0.026), 0, 0, 0), M.board, Tt);
  }

  // ═══ boards ════════════════════════════════════════════════════════════════
  function standBoard(cx, cz, yaw, w, h, cell, { y0 = 0.62, postMat = M.black } = {}) {
    const gy = groundAt(cx, cz), ax = Math.cos(yaw), az = -Math.sin(yaw);
    for (const s of [-1, 1]) {
      const px = cx + ax * s * (w / 2 + 0.05), pz = cz + az * s * (w / 2 + 0.05);
      const pg = ringCyl(0.03, y0 + h + 0.1, { yb: -0.15, radial: 10 });
      vcPost(pg, y0 + h + 0.1, { foot: 0.35, rust: 0.7, chalk: 0.5 });
      add(pg, postMat, TF(px, gy, pz));
      ctx.addCollider({ type: 'cyl', x: px, z: pz, r: 0.06, y0: gy - 0.1, y1: gy + y0 + h });
    }
    const T = TF(cx, gy + y0 + h / 2, cz, yaw);
    add(vc(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.045), 0.35, 0.4, 0.6), M.black, T);
    add(vc(quadGeo(w, h, BC[cell]).translate(0, 0, 0.0235), 0, 0, 0), M.board, T);
    add(vc(new THREE.BoxGeometry(w + 0.16, 0.035, 0.14).translate(0, h / 2 + 0.06, 0.02), 0.45, 0.3, 0.6), M.black, T);
    ctx.addCollider({ type: 'obb', center: [cx, gy + y0 + h / 2, cz], half: [w / 2 + 0.1, h / 2 + 0.1, 0.06], rotY: yaw });
  }
  const mapYaw = yawTo(0.985, -0.17);
  standBoard(-4.62, -6.35, mapYaw, 1.2, 0.9, 'tmap');
  standBoard(-4.66, -7.95, mapYaw, 1.0, 0.9, 'rmap');
  // manners boards hung on the relay-cabinet fence (north side, faces the slope)
  {
    const z = -5.705, fy = cfg.slopeY(-4.4) + 0.15;
    const hang = (x, y, w, h, cell) => {
      const T = TF(x, fy + y, z, N);
      add(vc(new THREE.BoxGeometry(w, h, 0.012), 0.45, 0.4, 0.7), M.galv, T);
      add(vc(quadGeo(w, h, BC[cell]).translate(0, 0, 0.0065), 0, 0, 0), M.board, T);
    };
    hang(-5.72, 0.88, 0.8, 0.75, 'manners');
    hang(-5.04, 0.83, 0.42, 0.56, 'noentry');
  }
  // corner post with the tall red board + 「踏切内で立ち止まらないで」 (r24)
  {
    const x = -4.98, z = -2.55, gy = addPost(ctx, B, M, x, z, 2.05, { r: 0.0305 });
    const T1 = TF(x, gy + 1.28, z - 0.04, N);
    add(vc(new THREE.BoxGeometry(0.25, 1.22, 0.01), 0.5, 0.4, 0.7), M.galv, T1);
    add(vc(quadGeo(0.24, 1.2, BC.nothru).translate(0, 0, 0.0055), 0, 0, 0), M.board, T1);
    const xb = -5.0, zb = -3.06, gb = addPost(ctx, B, M, xb, zb, 1.75, { r: 0.0305 });
    const T2 = TF(xb + 0.045, gb + 1.08, zb, Math.PI / 2);
    add(vc(new THREE.BoxGeometry(0.6, 0.62, 0.01), 0.5, 0.4, 0.7), M.galv, T2);
    add(vc(quadGeo(0.58, 0.6, BC.nostop).translate(0, 0, 0.0055), 0, 0, 0), M.board, T2);
  }
  // yellow photo-manners plate on the east sidewalk and "no bicycle parking" on the track fence
  {
    const x = 4.55, z = -4.35, gy = addPost(ctx, B, M, x, z, 1.75);
    const T = TF(x, gy + 1.42, z - 0.04, N);
    add(vc(new THREE.BoxGeometry(0.62, 0.43, 0.01), 0.5, 0.4, 0.7), M.galv, T);
    add(vc(quadGeo(0.6, 0.41, BC.photo).translate(0, 0, 0.0055), 0, 0, 0), M.board, T);
    const T2 = TF(7.7, 0.78, -3.505, N);
    add(vc(new THREE.BoxGeometry(0.43, 0.31, 0.01), 0.6, 0.4, 0.7), M.galv, T2);
    add(vc(quadGeo(0.42, 0.3, BC.nobike).translate(0, 0, 0.0055), 0, 0, 0), M.board, T2);
  }

  // ═══ guard pipes / guardrail / delineators / bollards ═════════════════════
  function guardPipe(x0, z0, x1, z1, { h = 0.8, step = 2.0, m = M.white, rustBoost = 0 } = {}) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / step)), dx = (x1 - x0) / L, dz = (z1 - z0) / L;
    const ys = [0.3, 0.55, h - 0.03];
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, gy = groundAt(x, z);
      const pg = ringCyl(0.0305, h, { yb: -0.1, radial: 10 });
      vcPost(pg, h, { foot: 0.25, rust: 0.9 + rustBoost, base: 0.2 + rustBoost * 0.5, chalk: 0.4 });
      add(pg, m, TF(x, gy, z));
      add(vc(new THREE.SphereGeometry(0.034, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, h, 0), 0.6 + rustBoost, 0.3, 0.4), m, TF(x, gy, z));
    }
    for (let i = 0; i < n; i++) {
      const xa = x0 + (x1 - x0) * i / n, za = z0 + (z1 - z0) * i / n, xb = x0 + (x1 - x0) * (i + 1) / n, zb = z0 + (z1 - z0) * (i + 1) / n;
      const ga = groundAt(xa, za), gb = groundAt(xb, zb);
      for (const yy of ys) {
        const g = geom.cylinderBetween(V3(xa, ga + yy, za), V3(xb, gb + yy, zb), 0.0243, 0.0243, 8);
        vc(g, 0.2 + rustBoost * 1.4, 0.3, 0.35);
        add(g, m, null);
      }
    }
    const gy0 = groundAt((x0 + x1) / 2, (z0 + z1) / 2);
    ctx.addCollider({ type: 'obb', center: [(x0 + x1) / 2, gy0 + h / 2, (z0 + z1) / 2], half: [L / 2, h / 2 + 0.2, 0.06], rotY: -Math.atan2(dz, dx) });
  }
  guardPipe(6.9, 3.1, 46, 3.1);                                    // 134 north strip, east of the junction
  guardPipe(3.3, -38.6, 3.3, -50.2, { rustBoost: 0.25 });          // east sidewalk up the slope (r19, rusty)
  guardPipe(-3.3, -31.4, -3.3, -45.5);                             // west sidewalk
  // W-beam guardrail on the west side further up
  {
    const prof = [[0, -0.175], [0.03, -0.16], [0.058, -0.105], [0.058, -0.06], [0.03, -0.02], [0.03, 0.02], [0.058, 0.06], [0.058, 0.105], [0.03, 0.16], [0, 0.175]];
    const shape = [...prof, ...prof.slice().reverse().map(([a, b]) => [a - 0.004, b])];
    const x = -3.3, za = -70, zb = -90, L = za - zb;
    const beam = geom.extrudeProfile(shape, L);       // along +Z, centred
    setVC(beam, (px, py, pz) => [0.35 + 0.5 * Math.max(0, Math.cos((pz + L / 2) / 4 * Math.PI * 2)) ** 8 + (py < -0.14 ? 0.3 : 0), 0.35 + (py < -0.1 ? 0.3 : 0), 0.5]);
    const zm = (za + zb) / 2, gy = groundAt(x, zm);
    const ny = (cfg.slopeY(za) - cfg.slopeY(zb)) / L;
    const T = new THREE.Matrix4().compose(V3(x + 0.12, gy + 0.6, zm), new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.atan(ny), 0, 0)), V3(1, 1, 1));
    // the profile's +x (bulge) must face the road (+X): rotate profile 0, it already bulges to +x
    add(beam, M.white, T);
    for (let z = za; z >= zb - 0.01; z -= 4) {
      const g = groundAt(x, z);
      add(vcPost(ringCyl(0.057, 0.85, { yb: -0.1, radial: 12, open: false }), 0.85, { foot: 0.25, rust: 0.8 }), M.white, TF(x, g, z));
      add(vc(new THREE.BoxGeometry(0.1, 0.2, 0.12).translate(0.07, 0.6, 0), 0.8, 0.3, 0.4), M.white, TF(x, g, z));
    }
    ctx.addCollider({ type: 'obb', center: [x + 0.05, gy + 0.45, zm], half: [0.1, 0.5, L / 2], rotY: 0 });
  }
  // delineator posts (ポストコーン) along the 134 north strip, west of the junction (r01/r04)
  for (let x = -13.2; x > -62; x -= 2.5) {
    const z = 3.24, gy = groundAt(x, z);
    const T = TF(x, gy, z, rnd() * 6);
    add(vcolor(new THREE.CylinderGeometry(0.11, 0.12, 0.05, 16).translate(0, 0.025, 0), 0x202020), M.paintVC, T);
    const body = new THREE.CylinderGeometry(0.04, 0.042, 0.78, 12, 6, false).translate(0, 0.44, 0);
    add(setVC(body, (px, py) => { const c = new THREE.Color((py > 0.6 && py < 0.66) || (py > 0.72 && py < 0.78) ? 0xe8e6dc : 0xd8501a); return [c.r, c.g, c.b]; }), M.paintVC, T);
    ctx.addCollider({ type: 'cyl', x, z, r: 0.06, y0: gy, y1: gy + 0.82 });
  }
  // stainless bollards at the crossing corners (r10/r15)
  const bollard = (x, z) => {
    const gy = groundAt(x, z), T = TF(x, gy, z);
    add(vc(new THREE.CylinderGeometry(0.057, 0.057, 0.82, 16).translate(0, 0.41, 0), 0.1, 0.4, 0.2), M.chrome, T);
    add(vc(new THREE.SphereGeometry(0.057, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.82, 0), 0.1, 0.2, 0.2), M.chrome, T);
    add(vcolor(new THREE.CylinderGeometry(0.0585, 0.0585, 0.05, 16, 1, true).translate(0, 0.68, 0), 0xe0b020), M.paintVC, T);
    add(vc(new THREE.CylinderGeometry(0.1, 0.11, 0.012, 16).translate(0, 0.006, 0), 0.6, 0.8, 0.3), M.galv, T);
    ctx.addCollider({ type: 'cyl', x, z, r: 0.08, y0: gy, y1: gy + 0.85 });
  };
  for (const [x, z] of [[-4.05, -2.62], [-3.72, -3.95], [3.55, -2.62], [4.62, 2.6]]) bollard(x, z);
  // ═══ street furniture ══════════════════════════════════════════════════════
  // manholes / valves / hydrant cover, flush with the road
  const IM = { iron: M.iron };
  // (slope manholes, the east U-gutter grating and the transverse drain are built by world/north)
  for (const [x, z, cell] of [[-18.5, 6.2, 'mh1'], [13.5, 9.3, 'mh2'], [37, 5.4, 'mh1'], [-42, 9.9, 'mh1'], [-2.15, -21.6, 'mh2']]) addCover(B, IM, IC, { x, z, r: 0.32, cell, yaw: rnd() * 6 });
  addCover(B, IM, IC, { x: -16, z: 2.92, r: 0.3, cell: 'hyd' });
  for (const [x, z] of [[2.35, -19.6], [-2.2, -12.4], [3.95, -12.5]]) addCover(B, IM, IC, { x, z, w: 0.22, d: 0.3, cell: 'valve' });
  // gratings: transverse drain at the foot of the slope (r12–r14), east gutter (r19/r03), west catch basins
  addGrating(B, IM, IC, -2.8, -9.6, -2.8, -10.6, 0.36);
  addGrating(B, IM, IC, -2.8, -26.3, -2.8, -27.3, 0.36);

  // vending machine + recycling bins on the lane toward the station (west of the NW corner)
  {
    const x = -9.0, z = -6.07, gy = Math.min(groundAt(x - 0.5, z), groundAt(x + 0.5, z), groundAt(x, z + 0.36));
    const T = TF(x, gy, z, S);
    add(vc(new THREE.BoxGeometry(1.12, 0.3, 0.84).translate(0, -0.12, 0), 0.2, 0.6, 0.3), M.concrete, T);
    add(vc(new THREE.BoxGeometry(1.0, 1.83, 0.72).translate(0, 0.03 + 0.915, 0), 0.35, 0.45, 0.6), M.white, T);
    add(vc(quadGeo(0.98, 1.8).translate(0, 0.03 + 0.92, 0.3605), 0, 0, 0), M.vend, T);
    add(vc(new THREE.BoxGeometry(1.02, 0.05, 0.12).translate(0, 1.84, 0.37), 0.4, 0.3, 0.5), M.white, T);
    add(vc(new THREE.BoxGeometry(0.06, 0.4, 0.08).translate(0.3, 0.82, 0.39), 0.2, 0.3, 0.3), M.galv, T);
    ctx.addCollider({ type: 'box', min: [x - 0.52, gy - 0.2, z - 0.38], max: [x + 0.52, gy + 1.9, z + 0.4] });
    [['recyc1', 0x2a5ea8], ['recyc2', 0xe07a24]].forEach(([cell, col], i) => {
      const bx = x + 0.78 + i * 0.47, Tb = TF(bx, gy, z + 0.05, S);
      add(vcolor(new THREE.BoxGeometry(0.42, 0.88, 0.38).translate(0, 0.44, 0), 0xe8e6e0), M.paintVC, Tb);
      add(vcolor(new THREE.BoxGeometry(0.44, 0.06, 0.4).translate(0, 0.91, 0), col), M.paintVC, Tb);
      add(vc(quadGeo(0.36, 0.45, BC[cell]).translate(0, 0.56, 0.1905), 0, 0, 0), M.board, Tb);
      ctx.addCollider({ type: 'box', min: [bx - 0.22, gy, z - 0.15], max: [bx + 0.22, gy + 0.95, z + 0.25] });
    });
  }
  // traffic cones near the junction
  for (const [x, z] of [[7.25, 2.78], [7.85, 2.88]]) {
    const gy = groundAt(x, z), T = TF(x, gy, z, rnd() * 6);
    add(vcolor(new THREE.BoxGeometry(0.38, 0.04, 0.38).translate(0, 0.02, 0), 0x1d1d1d), M.paintVC, T);
    const cone = new THREE.CylinderGeometry(0.03, 0.15, 0.66, 16, 8, true).translate(0, 0.37, 0);
    add(setVC(cone, (px, py) => { const c = new THREE.Color((py > 0.44 && py < 0.52) || (py > 0.58 && py < 0.64) ? 0xe6e4dc : 0xd23a1e); return [c.r, c.g, c.b]; }), M.paintVC, T);
    ctx.addCollider({ type: 'cyl', x, z, r: 0.16, y0: gy, y1: gy + 0.7 });
  }
  // parked bicycles & a scooter on the NE strip (between the stone wall and the track), end to end along it (r22)
  {
    const fleet = [['b', 6.15, 0xc9ccd0], ['b', 8.0, 0x7a1f24], ['b', 9.85, 0xe8e6de], ['s', 11.9, 0xf0ede4]];
    for (const [kind, x, col] of fleet) {
      const z = kind === 'b' ? -3.0 + (rnd() - 0.5) * 0.1 : -2.95, gy = groundAt(x, z);
      const yaw = Math.PI + (rnd() - 0.5) * 0.12, lean = kind === 'b' ? 0.07 : 0.1;
      const T = new THREE.Matrix4().compose(V3(x, gy, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, yaw, 0, 'YXZ')), V3(1, 1, 1));
      const parts = kind === 'b' ? bicycleParts(geom, M, { frame: col, rnd }) : scooterParts(geom, M, { body: col, rnd });
      for (const p of parts) add(p.g, p.m, T);
      ctx.addCollider({ type: 'obb', center: [x, gy + 0.55, z], half: [0.92, 0.55, 0.32], rotY: 0 });
    }
  }

  root.add(B.build('roadside'));

  // ═══ leaves & litter drifts (instanced) ═══════════════════════════════════
  {
    const { c, g } = makeCanvas(256, 256);
    g.clearRect(0, 0, 256, 256);
    const leaf = (cx, cy, rx, ry, rot, col) => {
      g.save(); g.translate(cx, cy); g.rotate(rot);
      g.fillStyle = col; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(40,25,10,0.6)'; g.lineWidth = 2; g.beginPath(); g.moveTo(-rx * 1.15, 0); g.lineTo(rx, 0); g.stroke();
      for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(k * rx * 0.3, 0); g.lineTo(k * rx * 0.3 + rx * 0.25, ry * 0.8); g.moveTo(k * rx * 0.3, 0); g.lineTo(k * rx * 0.3 + rx * 0.25, -ry * 0.8); g.stroke(); }
      g.restore();
    };
    leaf(64, 64, 52, 26, 0.3, '#a8865a'); leaf(192, 64, 46, 34, -0.4, '#c9b28a');
    leaf(64, 192, 50, 22, 0.1, '#d9cfb4');
    g.fillStyle = '#efece4'; g.beginPath(); g.moveTo(150, 150); g.lineTo(240, 160); g.lineTo(232, 236); g.lineTo(160, 228); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.moveTo(155, 190); g.lineTo(236, 196); g.stroke();
    const tex = canvasToTexture(c, { srgb: true, anisotropy: 4 });
    const lm = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.85 });
    lm.name = 'rs-leaves';
    const ii = float(instanceIndex);
    const cellUV = varying(vec2(mod(ii, 2), mod(floor(ii.div(2)), 2)).mul(0.5));
    const tc = texture(tex, uv().mul(0.5).add(cellUV));
    lm.colorNode = tc.rgb; lm.opacityNode = tc.a;
    const lg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const spots = [];
    const drift = (x0, z0, sx, sz, n, raised = false) => { for (let i = 0; i < n; i++) spots.push([x0 + (rnd() - 0.5) * sx, z0 + (rnd() - 0.5) * sz * (0.4 + rnd()), raised]); };
    for (const z of [-9.2, -15, -22.6, -31, -39.5, -52]) drift(2.92, z, 0.18, 1.6, 34);
    for (const z of [-12, -20.5, -35, -47.5]) drift(-2.92, z, 0.16, 1.4, 26);
    drift(0, -3.0, 5.6, 0.3, 30); drift(-3.0, -3.0, 0.3, 0.6, 10);
    for (const x of [-20, -9.5, 8, 18.5]) drift(x, 3.5, 1.4, 0.12, 22);
    for (const x of [-14, 2.5, 16]) drift(x, 11.92, 1.4, 0.1, 20);
    for (const x of [-30, -12, 3, 12, 27]) drift(x, 14.45, 2.2, 0.18, 18, true);
    drift(-7.3, -6.36, 1.4, 0.16, 14, true); drift(4.6, -8.5, 0.4, 1.6, 12, true);
    const inst = new THREE.InstancedMesh(lg, lm, spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
    const pal = [0x8a6a42, 0x6e5232, 0xa08050, 0x5d4a33, 0xb09660, 0x7a7048];
    spots.forEach(([x, z, raised], i) => {
      const y = (raised ? groundAt(x, z) : surfY(x, z)) + 0.004 + rnd() * 0.01;
      const s = (i % 4 === 3 ? 0.06 : 0.05 + rnd() * 0.05);
      e.set((rnd() - 0.5) * 0.5, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.5); q.setFromEuler(e);
      m4.compose(V3(x, y, z), q, V3(s, s, s)); inst.setMatrixAt(i, m4);
      col.set(i % 4 === 3 ? 0xd8d4c8 : pal[Math.floor(rnd() * pal.length)]); inst.setColorAt(i, col);
    });
    inst.castShadow = false; inst.receiveShadow = true; inst.name = 'roadside:leaves';
    inst.computeBoundingSphere();
    root.add(inst);
  }

  root.traverse((o) => { if (o.isMesh) { o.matrixAutoUpdate = false; o.updateMatrix(); } });
  return { root };
}
