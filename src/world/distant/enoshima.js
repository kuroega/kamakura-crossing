// ─────────────────────────────────────────────────────────────────────────────
//  江の島 Enoshima — built in a local frame (lx = real east, lz = real south,
//  metres from the island centre cfg.GEO.enoshima) inside a group rotated 5° so
//  the layout follows true north. Layout from OSM extents: natural island
//  ≈ 690 × 525 m (60 m plateau, sea cliffs S/W, Yamafutatsu saddle, Chigogafuchi
//  wave-cut platform SW), reclaimed yacht harbour (Shonan Port) on the east,
//  Benten pedestrian bridge + Enoshima-Ohashi road bridge to Katase (NNE),
//  Sea Candle (59.8 m, top ≈ 120 m ASL) near the summit.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { Geo, Raster, addBox, addGable, addCyl, addPrism, rasterMesh, bakeSun, crownMesh, makePoly, clamp, lerp, smooth, mixc, SEA, CB, SB } from './mesh.js';

// natural island outline (real east, north metres from the island centre)
const NAT = [[60, 262], [22, 262], [-20, 256], [-58, 240], [-95, 222], [-128, 214], [-160, 200], [-198, 194], [-232, 184], [-262, 168],
  [-288, 150], [-306, 124], [-318, 98], [-334, 104], [-352, 118], [-390, 132], [-430, 140], [-470, 134], [-505, 122], [-536, 98],
  [-560, 70], [-578, 32], [-590, -10], [-594, -52], [-592, -95], [-588, -132], [-580, -165], [-568, -196], [-555, -222], [-532, -246],
  [-505, -262], [-472, -260], [-440, -252], [-405, -240], [-372, -222], [-348, -200], [-326, -178], [-306, -196], [-284, -214], [-250, -234],
  [-212, -248], [-176, -256], [-140, -254], [-105, -246], [-70, -232], [-36, -216], [-5, -196], [24, -174], [48, -150], [66, -122],
  [80, -90], [90, -50], [96, -10], [99, 35], [100, 80], [99, 122], [96, 160], [91, 196], [84, 230]];
const HARBOR = [[84, 250], [100, 324], [300, 326], [438, 304], [450, 168], [312, 128], [300, -118], [258, -176], [112, -194], [58, -150], [84, -62], [92, 100]];
const BW_SOUTH = [[258, -176], [330, -196], [420, -207], [500, -214], [580, -218], [652, -214]];
const BW_EAST = [[652, -214], [676, -150], [688, -70], [686, 10], [668, 70], [640, 108]];
const BW_NORTH = [[448, 168], [500, 160], [548, 148], [576, 134]];
const CANDLE = [-210, -43];
const BENTEN = [[190, 626], [60, 264]];
const OHASHI = [[210, 622], [96, 320]];

const C = {
  forest: [0.02, 0.028, 0.015, 0.95], forest2: [0.03, 0.036, 0.018, 0.95], forestDk: [0.014, 0.02, 0.012, 0.96],
  rock: [0.17, 0.145, 0.105, 0.86], rockDk: [0.075, 0.068, 0.06, 0.8], wet: [0.042, 0.04, 0.038, 0.35], foam: [0.55, 0.56, 0.55, 0.6],
  scrub: [0.07, 0.072, 0.04, 0.95], town: [0.13, 0.12, 0.11, 0.9], concrete: [0.30, 0.29, 0.27, 0.9], concreteDk: [0.2, 0.195, 0.185, 0.9],
  asphalt: [0.075, 0.075, 0.072, 0.88], white: [0.62, 0.61, 0.58, 0.55], cream: [0.55, 0.5, 0.41, 0.8], red: [0.36, 0.06, 0.035, 0.7],
  copper: [0.07, 0.15, 0.11, 0.6], roofDk: [0.05, 0.052, 0.058, 0.7], wood: [0.12, 0.08, 0.05, 0.85], hull: [0.6, 0.6, 0.58, 0.4],
  navy: [0.03, 0.045, 0.08, 0.4], mast: [0.45, 0.46, 0.47, 0.35], steel: [0.32, 0.33, 0.34, 0.5], tetra: [0.33, 0.32, 0.3, 0.92]
};

export function buildEnoshima(ctx, M, N) {
  const { cfg, geom } = ctx;
  const R = geom.rng(4242);
  const ctr = cfg.GEO.enoshima;
  const group = new THREE.Group();
  group.name = 'distant:enoshima';
  group.position.set(ctr.x, 0, ctr.z);
  group.rotation.y = 5 * Math.PI / 180;
  const sd = ctx.sunDir, sunL = { x: sd.x * CB - sd.z * SB, y: sd.y, z: sd.x * SB + sd.z * CB };

  const nat = makePoly(NAT.flat());
  const terrainH = (e, n) => {                       // metres above sea, ground without canopy
    const wig = N.fbm(e * 0.011 + 3.1, n * 0.011 - 7.7, 3) * 11 + N.fbm(e * 0.05, n * 0.05, 2) * 3;
    const s = nat.sdf(e, n, 120) + wig;
    const ang = Math.atan2(n + 10, e + 220);
    const north = Math.max(0, Math.sin(ang)), east = Math.max(0, Math.cos(ang));
    if (s >= 0) {
      const w = 11 + 46 * Math.pow(north, 1.5) + 30 * east * (1 - 0.4 * north);
      const Gs = (ce, cn, re, rn) => Math.exp(-(((e - ce) / re) ** 2) - (((n - cn) / rn) ** 2));
      let P = 14 + 46 * Gs(-215, -70, 220, 190) + 25 * Gs(-470, -60, 130, 120) - 13 * Gs(-322, -50, 32, 220) + 10 * Gs(-40, -90, 110, 90);
      P += N.fbm(e * 0.008, n * 0.008, 3) * 4;
      P = Math.min(P, 3 + 0.15 * Math.hypot(e - 60, n - 255) + 3 * N.fbm(e * 0.02, n * 0.02, 2));   // NE town slope up from the bridge landing
      const t = clamp(s / w, 0, 1);
      return P * (1 - Math.pow(1 - t, 2.6)) + N.fbm(e * 0.04, n * 0.04, 3) * 2.5 * t;
    }
    const sw = smooth(0.25, 0.85, -Math.sin(ang)) * smooth(-0.2, 0.5, -Math.cos(ang)) + smooth(0.6, 0.95, -Math.cos(ang)) * 0.6;
    const platW = 48 * Math.min(1, sw);
    if (-s < platW) return 0.3 + N.fbm(e * 0.08, n * 0.08, 2) * 0.7 - (-s / platW) * 0.9;
    return Math.max(-16, -(-s - platW) * (0.2 + 0.25 * (1 - north)) - 0.6);
  };
  const clear = (e, n) => smooth(26, 42, Math.hypot(e - CANDLE[0], n - CANDLE[1])) * smooth(55, 120, Math.hypot(e - 25, n - 215))
    * (1 - 0.75 * Math.exp(-(((e + 62) / 38) ** 2 + ((n - 112) / 32) ** 2))) * (1 - 0.7 * Math.exp(-(((e + 140) / 30) ** 2 + ((n - 52) / 26) ** 2)));

  // ── rasters (local lx = e, lz = −n), world y ───────────────────────────────
  const T = new Raster(-660, -380, 720, 400, 3.5).fill((x, z) => SEA + terrainH(x, -z));
  const G = T.copy();
  for (let j = 1; j < T.nz - 1; j++) for (let i = 1; i < T.nx - 1; i++) {
    const k = j * T.nx + i, hA = T.h[k] - SEA;
    if (hA < 3) continue;
    const gx = (T.h[k + 1] - T.h[k - 1]) / 7, gz = (T.h[k + T.nx] - T.h[k - T.nx]) / 7, slope = Math.hypot(gx, gz);
    const e = T.x0 + i * T.cell, n = -(T.z0 + j * T.cell);
    const f = smooth(3, 12, hA) * (1 - smooth(0.85, 1.35, slope)) * clear(e, n);
    if (f > 0.01) G.h[k] += f * (8 + 3.5 * N.fbm(e * 0.06, n * 0.06, 3) + 2 * N.n2(e * 0.19, n * 0.19));
  }
  const B = G.copy();
  const L = (e, n) => [e, -n];                         // real (e, n) → local (lx, lz)
  const yAt = (e, n) => T.sample(e, -n);

  // ── terrain mesh ──────────────────────────────────────────────────────────
  const gT = new Geo();
  rasterMesh(gT, G, {
    step: 2, skipBelow: SEA - 3,
    color: (x, z, y, nY) => {
      const e = x, n = -z, hA = y - SEA, base = T.sample(x, z) - SEA, can = hA - base, v = N.fbm(e * 0.021, n * 0.021, 3);
      if (can > 1.5) return v > 0.25 ? C.forest2 : v < -0.3 ? C.forestDk : C.forest;
      if (hA < 1.4 && hA > -1.8) {
        const ang = Math.atan2(n + 10, e + 220), exposed = smooth(0.1, 0.7, -Math.sin(ang)) + smooth(0.5, 0.9, -Math.cos(ang));
        return hA < 0.25 && exposed > 0.5 && N.n2(e * 0.09, n * 0.09) > 0.1 ? C.foam : hA < 0.6 ? C.wet : C.rockDk;
      }
      if (nY < 0.62) return mixc(C.rock, C.rockDk, clamp(0.5 + 0.5 * Math.sin(hA * 0.9 + v * 4), 0, 1) * 0.7);
      if (Math.hypot(e - 25, n - 215) < 120 || Math.hypot(e - CANDLE[0], n - CANDLE[1]) < 34) return C.town;
      return C.scrub;
    }
  });

  // ── buildings & structures (one Geo, building material) ───────────────────
  const gB = new Geo(), gG = new Geo();
  const footY = (e, n, w, d) => Math.min(yAt(e - w / 2, n - d / 2), yAt(e + w / 2, n - d / 2), yAt(e - w / 2, n + d / 2), yAt(e + w / 2, n + d / 2), yAt(e, n));
  const walls = [C.white, C.cream, [0.42, 0.36, 0.27, 0.85], C.wood, [0.5, 0.48, 0.45, 0.8]];
  const house = (e, n, w, d, rotDeg, floors, wall, roof, gable = true) => {
    const [x, z] = L(e, n), y0 = footY(e, n, w, d) - 1.2, rot = rotDeg * Math.PI / 180, top = y0 + 1.2 + floors * 3.1;
    if (gable) addGable(gB, x, z, y0, top, top + Math.min(w, d) * 0.3, w, d, rot, wall, roof);
    else addBox(gB, x, z, y0, top, w, d, rot, wall, roof || C.concreteDk);
    B.stampRect(x, z, w, d, rot, top + (gable ? 1.5 : 0));
  };
  // Benzaiten Nakamise approach street (shops, 2–3 floors) from the bridge landing up to Hetsunomiya
  const street = [[58, 252], [35, 228], [14, 205], [-6, 182], [-26, 160], [-44, 138]];
  for (let s = 0; s < street.length - 1; s++) {
    const [a0, a1] = street[s], [b0, b1] = street[s + 1], len = Math.hypot(b0 - a0, b1 - a1), ang = Math.atan2(b1 - a1, b0 - a0);
    const px = -Math.sin(ang), pz = Math.cos(ang);
    for (let t = 4; t < len; t += 10.5) for (const side of [-1, 1]) {
      if (R() < 0.12) continue;
      const e = a0 + (b0 - a0) * t / len + px * side * 9, n = a1 + (b1 - a1) * t / len + pz * side * 9;
      house(e, n, 9.5, 8.5, -ang * 180 / Math.PI, 2 + (R() < 0.4 ? 1 : 0), walls[(R() * walls.length) | 0], R() < 0.6 ? C.roofDk : [0.1, 0.065, 0.045, 0.7], R() < 0.65);
    }
  }
  // inns / houses on the north slope and the residential lanes
  for (let k = 0; k < 26; k++) {
    const e = -60 - R() * 280, n = 150 + R() * 70 - Math.max(0, -e - 250) * 0.4;
    if (nat.sdf(e, n) < 12) continue;
    house(e, n, 8 + R() * 6, 7 + R() * 5, -20 + R() * 40, 2 + (R() < 0.3 ? 1 : 0), walls[(R() * walls.length) | 0], R() < 0.7 ? C.roofDk : C.copper, R() < 0.7);
  }
  for (const [e, n] of [[-505, -178], [-522, -150], [-488, -196], [-470, -160]]) house(e, n, 9, 8, 30 * R(), 2, C.cream, C.roofDk, true);
  // shrines (vermillion walls, copper / dark roofs) and the Zuishinmon gate
  house(-62, 110, 18, 13, 10, 2, C.red, C.copper, true);
  house(-140, 52, 13, 10, 25, 2, C.red, C.roofDk, true);
  house(-455, -70, 10, 8, 0, 1.5, C.wood, C.roofDk, true);
  house(-30, 156, 9, 5, 40, 2.5, C.red, C.copper, true);
  // Samuel Cocking Garden: conservatory + cafés around the Sea Candle
  { const [x, z] = L(-176, -76); const y0 = yAt(-176, -76) - 1; addBox(gG, x, z, y0, y0 + 7, 22, 12, 0.3, C.white, null, 0); addBox(gB, x, z, y0 + 7, y0 + 7.5, 22.5, 12.5, 0.3, C.white, C.white, 0); }
  house(-243, -14, 14, 10, 15, 1.5, C.white, C.concreteDk, false);
  house(-185, -16, 10, 8, -10, 1.2, C.cream, C.roofDk, false);

  // ── Sea Candle (observation lighthouse) ───────────────────────────────────
  {
    const [cx, cz] = L(CANDLE[0], CANDLE[1]), y0 = yAt(CANDLE[0], CANDLE[1]) - 0.6;
    addBox(gB, cx, cz, y0 - 1, y0 + 2.2, 17, 17, 0.2, C.concrete, C.concrete, 0);
    addCyl(gB, cx, cz, y0, y0 + 47.2, 2.3, 2.0, 12, C.white, false);
    const nM = 12, beam = (p0, p1, w) => {
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2], l = Math.hypot(dx, dy, dz);
      const g = new THREE.BoxGeometry(w, l, w); g.translate(0, l / 2, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize());
      g.applyQuaternion(q); g.translate(p0[0], p0[1], p0[2]);
      const P = g.attributes.position, Nn = g.attributes.normal, I = g.index.array, base = gB.n;
      for (let i = 0; i < P.count; i++) gB.v(P.getX(i), P.getY(i), P.getZ(i), Nn.getX(i), Nn.getY(i), Nn.getZ(i), C.white);
      for (let i = 0; i < I.length; i += 3) gB.tri(base + I[i], base + I[i + 1], base + I[i + 2]);
    };
    for (let k = 0; k < nM; k++) {
      const a0 = k / nM * Math.PI * 2, a1 = a0 + 1.85;
      beam([cx + Math.cos(a0) * 6.6, y0 + 1.5, cz + Math.sin(a0) * 6.6], [cx + Math.cos(a1) * 7.0, y0 + 40.5, cz + Math.sin(a1) * 7.0], 0.55);
    }
    addCyl(gB, cx, cz, y0 + 39.6, y0 + 40.8, 8.7, 8.7, 20, C.white, true);
    addCyl(gG, cx, cz, y0 + 40.8, y0 + 47.0, 8.0, 8.2, 20, C.white, false);
    addCyl(gB, cx, cz, y0 + 47.0, y0 + 48.3, 8.8, 8.8, 20, C.white, true);
    addCyl(gB, cx, cz, y0 + 48.3, y0 + 49.5, 8.2, 8.2, 20, C.steel, false);
    addCyl(gB, cx, cz, y0 + 48.3, y0 + 53.2, 3.1, 2.8, 12, C.white, true);
    addCyl(gG, cx, cz, y0 + 53.2, y0 + 56.1, 2.2, 2.2, 10, C.white, false);
    addCyl(gB, cx, cz, y0 + 56.1, y0 + 58.4, 2.7, 0.35, 10, C.white, false);
    addCyl(gB, cx, cz, y0 + 58.4, y0 + 59.8, 0.25, 0.08, 6, C.steel, false);
    B.stamp(cx - 9, cz - 9, cx + 9, cz + 9, (x, z) => Math.hypot(x - cx, z - cz) < 8.5, y0 + 49);
  }

  // ── reclaimed yacht harbour (Shonan Port) ─────────────────────────────────
  const top = SEA + 3.6;
  addPrism(gB, HARBOR.map(([e, n]) => L(e, n)), SEA - 4, top, C.concrete, C.concreteDk);
  B.stampPoly(HARBOR.map(([e, n]) => L(e, n)), top);
  for (const [e, n, w, d] of [[250, 255, 70, 52], [380, 240, 60, 90], [160, 40, 70, 120], [210, -130, 70, 60]]) {
    const [x, z] = L(e, n); addBox(gB, x, z, top - 0.1, top + 0.06, w, d, 0, C.asphalt, C.asphalt, 0, 0);
  }
  const wall = (pts, w, h) => {
    for (let s = 0; s < pts.length - 1; s++) {
      const [a, b] = [L(...pts[s]), L(...pts[s + 1])], len = Math.hypot(b[0] - a[0], b[1] - a[1]), rot = -Math.atan2(b[1] - a[1], b[0] - a[0]);
      const t = SEA + h + (R() - 0.5) * 0.4;
      addBox(gB, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, SEA - 12, t, len + w * 0.6, w, rot, C.tetra, C.concrete, 0);
      B.stampRect((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, len, w, rot, t);
    }
  };
  wall(BW_SOUTH, 13, 4.8); wall(BW_EAST, 12, 5.0); wall(BW_NORTH, 10, 4.2);
  // harbour buildings
  const hb = (e, n, w, d, rotDeg, h, wallC, roof, bm = 1) => {
    const [x, z] = L(e, n), rot = rotDeg * Math.PI / 180; addBox(gB, x, z, top - 0.5, top + h, w, d, rot, wallC, roof, bm); B.stampRect(x, z, w, d, rot, top + h);
  };
  hb(150, 270, 62, 40, 21, 15, C.white, C.concreteDk);                // Enoshima Island Spa
  { const [x, z] = L(150, 270); addBox(gG, x, z, top + 2, top + 12, 62.4, 40.4, 21 * Math.PI / 180, C.white, null, 0, 2); }
  hb(205, -30, 48, 24, 0, 13, C.white, C.concreteDk);                 // yacht club house
  hb(232, -18, 8, 8, 0, 25, C.white, C.steel, 0);                     // control tower
  hb(140, -122, 56, 26, 5, 9, [0.4, 0.4, 0.39, 0.8], [0.12, 0.16, 0.2, 0.55], 0);
  hb(240, 62, 40, 30, 0, 8, [0.42, 0.42, 0.4, 0.8], [0.13, 0.15, 0.17, 0.6], 0);
  hb(262, 182, 44, 30, 8, 10, [0.36, 0.36, 0.35, 0.85], C.concreteDk, 0);
  hb(118, 40, 22, 14, 0, 7, C.cream, C.roofDk);
  for (const [e, n, c2] of [[640, 108, C.red], [576, 134, [0.05, 0.25, 0.1, 0.6]]]) {
    const [x, z] = L(e, n); addCyl(gB, x, z, SEA + 4.5, SEA + 15, 1.5, 1.2, 8, C.white, true); addCyl(gB, x, z, SEA + 15, SEA + 17.5, 1.25, 1.0, 8, c2, true);
  }
  // pontoons + moored yachts (masts are the visual cue at 2 km)
  const boat = (x, z, rot, len, onLand) => {
    const yb = onLand ? top + 1.6 : SEA - 0.4, hullC = R() < 0.82 ? C.hull : C.navy;
    addBox(gB, x, z, yb, yb + 1.5, len, len * 0.33, rot, hullC, C.hull, 0);
    if (R() < 0.85) addBox(gB, x - Math.cos(rot) * len * 0.05, z + Math.sin(rot) * len * 0.05, yb + 1.5, yb + 2.4, len * 0.38, len * 0.22, rot, C.hull, C.hull, 0);
    if (R() < 0.9) { const mh = len * (1.25 + R() * 0.45); addBox(gB, x, z, yb + 1.5, yb + 1.5 + mh, 0.24, 0.24, rot, C.mast, null, 0); }
    if (onLand) addBox(gB, x, z, top, yb, len * 0.5, len * 0.2, rot, C.steel, null, 0);
  };
  for (const pe of [338, 388, 438, 488, 538, 588]) {
    const n0 = -186, n1 = pe > 450 ? 140 : 108;
    { const [x, z] = L(pe, (n0 + n1) / 2); addBox(gB, x, z, SEA - 0.5, SEA + 0.9, 2.4, n1 - n0, 0, C.concreteDk, C.concrete, 0); }
    for (let n = n0 + 6; n < n1 - 4; n += 7.4) for (const side of [-1, 1]) {
      if (R() < 0.32) continue;
      const len = 8 + R() * 5, [x, z] = L(pe + side * (1.2 + len * 0.5 + 0.4), n);
      boat(x, z, (R() - 0.5) * 0.06, len, false);
    }
  }
  for (let e = 240; e < 430; e += 9 + R() * 3) for (const n of [205, 232, 258, 284]) if (R() < 0.75) { const [x, z] = L(e, n); boat(x, z, Math.PI / 2 + (R() - 0.5) * 0.1, 8 + R() * 4, true); }

  // ── bridges to Katase ─────────────────────────────────────────────────────
  const bridge = ([A, Bp], width, yEnd, yMid, pierStep, road) => {
    const [ax, az] = L(...A), [bx, bz] = L(...Bp), len = Math.hypot(bx - ax, bz - az), rot = -Math.atan2(bz - az, bx - ax);
    const dirx = (bx - ax) / len, dirz = (bz - az) / len, px = -dirz, pz = dirx, nS = 14;
    const deckY = (t) => yEnd + (yMid - yEnd) * Math.sin(Math.PI * t);
    for (let s = 0; s < nS; s++) {
      const t0 = s / nS, t1 = (s + 1) / nS, tm = (t0 + t1) / 2, x = ax + (bx - ax) * tm, z = az + (bz - az) * tm, y = SEA + deckY(tm);
      addBox(gB, x, z, y - 1.1, y, len / nS + 0.3, width, rot, C.concreteDk, road ? C.asphalt : [0.32, 0.28, 0.24, 0.85], 0);
      for (const sd of [-1, 1]) addBox(gB, x + px * sd * (width / 2 - 0.15), z + pz * sd * (width / 2 - 0.15), y, y + (road ? 0.95 : 1.15), len / nS + 0.3, road ? 0.3 : 0.12, rot, road ? C.concrete : C.white, road ? C.concrete : C.white, 0);
    }
    for (let t = pierStep; t < len - 6; t += pierStep) {
      const x = ax + dirx * t, z = az + dirz * t, y = SEA + deckY(t / len) - 1.1;
      if (road) {
        for (const sd of [-1, 1]) addCyl(gB, x + px * sd * 3.3, z + pz * sd * 3.3, SEA - 12, y - 1.0, 0.9, 0.9, 8, C.concreteDk, false);
        addBox(gB, x, z, y - 1.2, y, 1.6, width - 0.6, rot, C.concreteDk, null, 0);
        if (Math.round(t / pierStep) % 2 === 0) addBox(gB, x + px * (width / 2 - 0.4), z + pz * (width / 2 - 0.4), y + 1.1, y + 8.5, 0.22, 0.22, rot, C.steel, C.steel, 0);
      } else addBox(gB, x, z, SEA - 12, y, 1.2, width - 1, rot, C.concreteDk, null, 0);
    }
  };
  bridge(BENTEN, 6.0, 4.4, 5.0, 20, false);
  bridge(OHASHI, 11.0, 6.2, 9.2, 30, true);

  // ── tree crowns on the island (the bumpy skyline) ─────────────────────────
  const crowns = [];
  const greens = [[0.034, 0.046, 0.024], [0.028, 0.040, 0.022], [0.042, 0.050, 0.026], [0.024, 0.034, 0.020], [0.05, 0.056, 0.03]];
  for (let n = -270; n < 270; n += 7) for (let e = -600; e < 110; e += 7) {
    const ee = e + (R() - 0.5) * 6, nn = n + (R() - 0.5) * 6, [x, z] = L(ee, nn);
    const can = G.sample(x, z) - T.sample(x, z);
    if (can < 3.5 || R() > 0.62) continue;
    const r = 2.8 + R() * 2.4, cliff = nat.sdf(ee, nn) < 26, cg = greens[(R() * greens.length) | 0];
    crowns.push({ x, z, y: G.sample(x, z) - r * (cliff ? 0.25 : 0.4), r, h: r * (cliff ? 0.75 : 0.9 + R() * 0.3), sz: 0.8 + R() * 0.4, rot: R() * 6.28,
      c: cliff ? [cg[0] * 0.8, cg[1] * 0.85, cg[2] * 0.85] : cg });
  }

  // ── sun visibility ────────────────────────────────────────────────────────
  bakeSun(gT, B, sunL); bakeSun(gB, B, sunL); bakeSun(gG, B, sunL);
  const hl = Math.hypot(sunL.x, sunL.z);
  for (const c of crowns) c.sv = clampSv(B, c.x, c.y + c.h, c.z, sunL.x / hl, sunL.z / hl, sunL.y / hl);

  const meshes = [gT.toMesh(M.terrain, 'enoshima:terrain'), gB.toMesh(M.building, 'enoshima:built'), gG.toMesh(M.glass, 'enoshima:glass'),
    crownMesh(M.crowns, crowns, 'enoshima:trees')].filter(Boolean);
  for (const m of meshes) group.add(m);
  return { group, tris: gT.tris + gB.tris + gG.tris + crowns.length * 12 };
}

function clampSv(B, x, y, z, ux, uz, tanE) {
  let m = 1e9, t = 2.5;
  while (t < 700) { const mm = (y + t * tanE - B.sample(x + ux * t, z + uz * t)) / t; if (mm < m) m = mm; if (m < -0.025) break; t += Math.max(2.5, t * 0.035); }
  return smooth(-0.012, 0.012, m);
}
