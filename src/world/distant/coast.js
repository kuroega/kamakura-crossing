// ─────────────────────────────────────────────────────────────────────────────
//  Coast beyond the playable strip (|x| > 1100) and the hill backdrop:
//   WEST  Koshigoe (小動岬 cape, fishing port, town on the hills) → Katase-higashihama
//         beach → Sakai river → Enoshima bridges' landing → Katase-nishihama
//   EAST  Shichirigahama beach under the 30–40 m escarpment, plateau houses,
//         Inamuragasaki (稲村ヶ崎) cape, Sakanoshita
//   HILL  wooded residential hillside behind the track, |x| < 1100 (outside the
//         near-world strip; disable with ?dhill=0)
//  Route 134 (parapet, sidewalk, carriageway) and the seawall continue as swept
//  sections; beach profile matches cfg.beachY at x = ±1100.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { Geo, Raster, addBox, addGable, addCyl, addPrism, rasterMesh, bakeSun, crownMesh, makePoly, polySigned, polyAngle, resample, clamp, lerp, smooth, mixc, SEA } from './mesh.js';

const ROADY = -0.22, STRIP = -0.07;
const rev = (a) => { const o = []; for (let i = a.length - 2; i >= 0; i -= 2) o.push(a[i], a[i + 1]); return o; };
// waterline (SL) and seawall-top / parapet line (RL); all polylines travel WEST (land = positive side)
const W_SL = [-1100, 40.5, -1160, 43, -1215, 55, -1345, 125, -1365, 140, -1400, 150, -1440, 152, -1465, 160, -1490, 190, -1540, 228,
  -1600, 276, -1660, 330, -1710, 385, -1748, 430, -1759, 456, -1795, 470, -1835, 472, -1900, 472, -2000, 466, -2200, 444, -2400, 404,
  -2600, 350, -2780, 290, -3000, 215];
const W_RL = [-1100, 14.9, -1180, 16, -1260, 24, -1330, 42, -1400, 72, -1460, 108, -1520, 150, -1580, 198, -1640, 252, -1695, 310,
  -1745, 400, -1810, 412, -1880, 418, -2000, 410, -2200, 385, -2400, 345, -2600, 290, -2780, 225, -3000, 150];
const E_SL = rev([1100, 40.5, 1350, 41.2, 1650, 42.5, 1950, 45.5, 2180, 52, 2300, 62, 2640, 64, 2760, 40, 2880, -20, 3000, -105,
  3150, -205, 3300, -290, 3420, -360]);
const E_RL = rev([1100, 14.9, 1400, 15.5, 1800, 17, 2100, 18.5, 2250, 14, 2350, -2, 2470, -18, 2580, -16, 2700, -10, 2800, -42,
  2950, -125, 3100, -225, 3260, -310, 3420, -390]);
const KOSHI = makePoly([-1204, 14.5, -1206, 48, -1210, 82, -1218, 118, -1230, 146, -1250, 166, -1274, 176, -1298, 171, -1318, 154,
  -1330, 128, -1338, 100, -1342, 72, -1341, 44, -1300, 32, -1250, 21]);
const INAM = makePoly([2290, 5, 2310, 90, 2345, 140, 2385, 178, 2435, 200, 2490, 206, 2545, 192, 2592, 160, 2622, 115, 2640, 70,
  2652, -12, 2600, -17, 2500, -20, 2400, -11, 2330, -1]);
const KBW = [[[-1328, 150], [-1362, 192], [-1412, 206]], [[-1494, 186], [-1480, 222], [-1452, 236]]];
const riverX = (z) => -1812 + 18 * Math.sin((z - 470) / 230);
const roadDY = (x) => -5.3 * smooth(-1450, -1950, x);
const beachTop = (x) => -6.9 - 0.7 * smooth(-1450, -1950, x);

const C = {
  sand: [0.2, 0.17, 0.135, 0.95], sandWet: [0.085, 0.075, 0.062, 0.45], under: [0.05, 0.045, 0.036, 0.6],
  rock: [0.14, 0.12, 0.095, 0.85], rockDk: [0.07, 0.064, 0.056, 0.8], wetRock: [0.04, 0.038, 0.035, 0.35], foam: [0.5, 0.5, 0.48, 0.7],
  forest: [0.02, 0.028, 0.015, 0.95], forest2: [0.03, 0.035, 0.018, 0.95], forestDk: [0.014, 0.02, 0.012, 0.96],
  town: [0.078, 0.072, 0.066, 0.9], garden: [0.034, 0.043, 0.024, 0.95], scrub: [0.07, 0.068, 0.04, 0.95], grass: [0.075, 0.08, 0.04, 0.95],
  concrete: [0.3, 0.29, 0.27, 0.9], concreteDk: [0.2, 0.195, 0.185, 0.9], asphalt: [0.07, 0.07, 0.068, 0.85], walk: [0.24, 0.23, 0.21, 0.9],
  white: [0.6, 0.59, 0.56, 0.6], red: [0.36, 0.07, 0.04, 0.7], teal: [0.08, 0.2, 0.17, 0.6], tetra: [0.33, 0.32, 0.3, 0.92],
  hull: [0.6, 0.6, 0.58, 0.4], blue: [0.05, 0.12, 0.25, 0.5]
};
const WALLS = [[0.5, 0.48, 0.44, 0.85], [0.44, 0.4, 0.34, 0.85], [0.4, 0.34, 0.27, 0.85], [0.36, 0.35, 0.33, 0.85], [0.27, 0.22, 0.17, 0.85],
  [0.55, 0.53, 0.49, 0.8], [0.22, 0.21, 0.2, 0.85], [0.46, 0.42, 0.35, 0.85], [0.42, 0.43, 0.43, 0.8], [0.33, 0.29, 0.24, 0.85]];
const ROOFS = [[0.05, 0.055, 0.065, 0.6], [0.08, 0.08, 0.085, 0.65], [0.1, 0.07, 0.055, 0.7], [0.045, 0.055, 0.075, 0.55],
  [0.12, 0.115, 0.11, 0.75], [0.15, 0.075, 0.045, 0.7], [0.07, 0.085, 0.09, 0.6], [0.06, 0.06, 0.06, 0.6]];
const GREENS = [[0.034, 0.046, 0.024], [0.028, 0.04, 0.022], [0.042, 0.05, 0.026], [0.024, 0.034, 0.02], [0.05, 0.056, 0.03]];

export function buildCoast(ctx, M, Nz, land) {
  const { cfg, geom } = ctx;
  const R = geom.rng(9157);
  const slopeY = cfg.slopeY;

  // ── shared inland profile north of the coast road (dIn = metres north of the R134 north strip) ──
  function inland(x, z, dIn) {
    const wE = smooth(950, 1450, x), wK = smooth(-1000, -1400, x), wKat = smooth(-1700, -2150, x);
    const pS = slopeY(2.15 - dIn) + 24 * smooth(220, 560, dIn);
    const pK = 1.2 + 5 * smooth(0, 140, dIn) + 34 * smooth(110 + 40 * Nz.n2(x * 0.004, 1.3), 380, dIn);
    const pT = 1.5 + 3 * smooth(0, 700, dIn);
    const dE = dIn + 28 * Nz.fbm(x * 0.006, 0.7, 3);
    const pE = 33 * smooth(10, 80, dE) + 12 * smooth(220, 600, dIn);
    let p = lerp(lerp(lerp(pS, pK, wK), pT, wKat), pE, wE);
    const amp = lerp(lerp(lerp(24, 26, wK), 2.5, wKat), 10, wE) * smooth(50, 320, dIn);
    p += amp * (Nz.fbm(x * 0.0034 + 11.3, z * 0.0034 - 3.7, 4) + 0.25 * Nz.fbm(x * 0.011 - 2, z * 0.011 + 5, 2));
    p += (1.5 + 0.04 * Math.min(p, 60)) * Nz.fbm(x * 0.017, z * 0.017, 3) * smooth(0, 40, dIn);
    return STRIP + Math.max(0, p);
  }
  function seaSide(r, w, dy, top) {                     // south of the parapet line
    if (r > -4.3) return lerp(STRIP + dy - 0.5, top - 0.45, -r / 4.3);
    const a = -r - 4.3;
    if (w > 0) { const t = a / (a + w); return top + (SEA - top) * t * (0.85 + 0.15 * t) - 0.04; }
    const d = -w; return SEA - 0.08 * d - 6 * (1 - Math.exp(-d / 180));
  }
  function capeY(poly, cxz, topASL, northZ, x, z, dir) {
    const s = poly.sdf(x, z, 50); if (s < -40) return -1e9;
    const wig = 5 * Nz.fbm(x * 0.03, z * 0.03, 3);
    const north = dir * (z - northZ) < 0 ? 1 : smooth(45, 0, dir * (z - northZ));   // landward part ramps to road level
    const edge = lerp(0.3 - Math.max(0, -s) * 0.06, 9.4, north);
    if (s < 0) return SEA + edge - (north > 0.5 ? 20 : 0);
    const dome = 1 - 0.3 * smooth(30, 130, Math.hypot(x - cxz[0], z - cxz[1]));
    const rise = smooth(0, lerp(26, 60, north), s + wig);
    return SEA + lerp(edge, topASL * dome + 3 * Nz.fbm(x * 0.02 + 4, z * 0.02, 2), rise);
  }

  // ── ground functions (world y) + aux (dIn ≥ 0 land side, −1 sea side, −2 cape) ──
  let aux = 0;
  const blendFar = (x, z, y, bx) => { const bw = Math.max(bx, smooth(-380, -560, z)); return bw > 0.001 ? lerp(y, land.worldY(x, z), bw) : y; };
  function westGround(x, z) {
    const dy = roadDY(x), r = polySigned(W_RL, x, z);
    let y;
    if (r >= 0) { aux = r - 12.75; y = aux < 0 ? STRIP + dy - 0.45 : inland(x, z, aux) + dy; }
    else {
      aux = -1;
      const w = polySigned(W_SL, x, z);
      if (x < -1342 && x > -1484 && w > -1.5 && r < -4.3) y = SEA + 2.9;                // fishing-port quay
      else y = seaSide(r, w, dy, beachTop(x));
    }
    const rc = Math.abs(x - riverX(z));
    if (rc < 38 && z > -430 && z < 520) { const bed = SEA - 1.8; y = rc < 20 ? bed : Math.min(y, lerp(bed, y, smooth(20, 34, rc))); if (rc < 26) aux = -3; }
    const yc = capeY(KOSHI, [-1275, 105], 25, 40, x, z, 1);
    if (yc > y) { y = yc; aux = -2; }
    return blendFar(x, z, y, smooth(-2780, -3000, x));
  }
  function eastGround(x, z) {
    const r = polySigned(E_RL, x, z);
    let y;
    if (r >= 0) { aux = r - 12.75; y = aux < 0 ? STRIP - 0.45 : inland(x, z, aux); }
    else { aux = -1; y = seaSide(r, polySigned(E_SL, x, z), 0, -6.9); }
    const yc = capeY(INAM, [2480, 95], 40, 20, x, z, 1);
    if (yc > y) {
      y = yc; aux = -2;
      if (INAM.sdf(x, z) > 6) y = Math.max(y, Math.min(y + 30, SEA + 15 * smooth(55, 25, Math.hypot(x - 2345, z - 110))));   // park terrace
    }
    return blendFar(x, z, y, smooth(3150, 3400, x));
  }
  function hillGround(x, z) { aux = 2.15 - z; return blendFar(x, z, inland(x, z, aux), 0); }

  // ── regions: rasters, canopy ──────────────────────────────────────────────
  const regs = [
    { name: 'west', x0: -3000, z0: -560, x1: -1100, z1: 600, cell: 5, step: 2, ground: westGround, keep: null, rl: W_RL },
    { name: 'east', x0: 1100, z0: -560, x1: 3400, z1: 420, cell: 5, step: 2, ground: eastGround, keep: null, rl: E_RL },
    { name: 'hill', x0: -1100, z0: -560.5, x1: 1100, z1: 2.0, cell: 6.25, step: 2, ground: hillGround, rl: null,
      keep: (x, z) => (Math.abs(x) > 240 ? (Math.abs(x) > 805 ? z <= 2.5 : z < -9) : z < -330) }
  ];
  if (ctx.params?.get?.('dhill') === '0') regs.pop();
  for (const g of regs) {
    const T = new Raster(g.x0, g.z0, g.x1, g.z1, g.cell);
    g.A = new Float32Array(T.nx * T.nz);
    T.fill((x, z, i, j) => { const y = g.ground(x, z); g.A[j * T.nx + i] = aux; return y; });
    const G = T.copy(), nx = T.nx;
    for (let j = 1; j < T.nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i, dIn = g.A[k], y = T.h[k];
      if (y < SEA + 1.5 || dIn === -1 || dIn === -3) continue;
      const x = T.x0 + i * T.cell, z = T.z0 + j * T.cell;
      const sl = Math.hypot(T.h[k + 1] - T.h[k - 1], T.h[k + nx] - T.h[k - nx]) / (2 * T.cell);
      const n = Nz.fbm(x * 0.008 + 2, z * 0.008 - 1, 3);
      let f;
      if (dIn === -2) {
        const s = g.name === 'west' ? KOSHI.sdf(x, z) : INAM.sdf(x, z);
        f = smooth(2, 12, s) * (g.name === 'east' ? 1 - 0.85 * smooth(60, 35, Math.hypot(x - 2345, z - 110)) : (1 - 0.8 * smooth(24, 10, Math.hypot(x + 1302, z - 66))) * (1 - 0.7 * smooth(14, 6, Math.hypot(x + 1278, z - 120))));
      } else {
        const base = STRIP + (g.name === 'west' ? roadDY(x) : 0);
        f = Math.max(smooth(0.22, 0.42, sl), smooth(12, 30, y - base + 14 * n)) * smooth(40, 95, dIn) * smooth(-0.6, -0.2, n + 0.4 * smooth(25, 50, y - base));
      }
      if (f > 0.02) G.h[k] += smooth(0, 1, f) * (7.5 + 3 * Nz.fbm(x * 0.06, z * 0.06, 3) + 1.5 * Nz.n2(x * 0.19, z * 0.19));
    }
    g.T = T; g.G = G;
  }

  // ── shared blocker raster for baked sun visibility (terrain + canopy + buildings) ──
  const B = new Raster(-3000, -560, 3400, 600, 6).fill((x, z) => {
    for (const g of regs) if (x >= g.x0 && x <= g.x1 && z >= g.z0 && z <= g.z1) return g.G.sample(x, z);
    return x < 0 ? -1e3 : -1e3;
  });

  const out = { groups: [], tris: 0, buildings: 0, crowns: 0 };
  const sd = ctx.sunDir;
  for (const g of regs) {
    const { T, G, A } = g;
    const gT = new Geo(), gB = new Geo(), gS = new Geo(), crowns = [];
    const auxAt = (x, z) => A[T.idx(x, z)];
    // terrain colours
    rasterMesh(gT, G, {
      step: g.step, skipBelow: SEA - 2.5, keep: g.keep,
      color: (x, z, y, nY) => {
        const can = y - T.sample(x, z), a = auxAt(x, z), v = Nz.fbm(x * 0.021, z * 0.021, 3);
        if (can > 1.5) return v > 0.25 ? C.forest2 : v < -0.3 ? C.forestDk : C.forest;
        if (a === -3) return y < SEA + 0.3 ? C.under : C.concreteDk;
        if (a === -2 || (a === -1 && nY < 0.7)) {
          if (y < SEA + 1.2) return y < SEA + 0.3 && Nz.n2(x * 0.09, z * 0.09) > 0.2 ? C.foam : C.wetRock;
          if (nY < 0.68) return mixc(C.rock, C.rockDk, clamp(0.5 + 0.5 * Math.sin(y * 0.9 + v * 4), 0, 1) * 0.7);
          return g.name === 'east' && Math.hypot(x - 2345, z - 110) < 55 ? C.grass : C.scrub;
        }
        if (a === -1) {
          if (x < -1342 && x > -1484 && y > SEA + 2) return C.concrete;
          if (y < SEA - 0.05) return C.under;
          if (y < SEA + 0.5) return C.sandWet;
          return mixc(C.sand, C.sandWet, smooth(SEA + 1.4, SEA + 0.5, y));
        }
        if (a < 0) return C.asphalt;
        if (nY < 0.72) return mixc(C.scrub, C.rockDk, 0.4);
        return mixc(C.town, C.garden, clamp(0.45 + 0.6 * Nz.n2(x * 0.03, z * 0.03), 0, 1));
      }
    });

    // Route 134 + seawall as swept sections along the parapet line
    if (g.rl) {
      const path = resample(g.rl, 8).filter((p) => p.x >= g.x0 - 1e-6 && p.x <= g.x1 + 1e-6);
      const sec = (p) => {
        const dy = g.name === 'west' ? roadDY(p.x) : 0, top = g.name === 'west' ? beachTop(p.x) : -6.9;
        const s = STRIP + dy, r = ROADY + dy;
        return [[-4.3, top], [0, s], [0, s + 0.8], [0.3, s + 0.8], [0.3, s], [2.9, s], [2.9, r], [11.5, r], [11.5, s], [12.75, s], [12.75, s - 0.7]];
      };
      addSection(gS, path, sec, [C.concreteDk, C.concrete, C.concrete, C.concrete, C.walk, C.concreteDk, C.asphalt, C.concreteDk, C.walk, C.concreteDk]);
    }

    // buildings ---------------------------------------------------------------
    const stampB = (x, z, w, d, rot, top) => B.stampRect(x, z, w, d, rot, top);
    const ground4 = (x, z, w, d, rot) => {
      const c = Math.cos(rot), s = Math.sin(rot); let lo = 1e9, hi = -1e9;
      for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [0, 0]]) {
        const y = T.sample(x + lx * c + lz * s, z - lx * s + lz * c); lo = Math.min(lo, y); hi = Math.max(hi, y);
      }
      return [lo, hi];
    };
    const build = (x, z, w, d, rot, floors, wall, roof, gable, fh = 2.9) => {
      const [lo, hi] = ground4(x, z, w, d, rot);
      if (hi - lo > 6) return false;
      const top = hi + 0.4 + floors * fh;
      if (gable) addGable(gB, x, z, lo - 1, top, top + Math.min(w, d) * 0.32, w, d, rot, wall, roof);
      else addBox(gB, x, z, lo - 1, top, w, d, rot, wall, roof);
      stampB(x, z, w, d, rot, top + (gable ? 1.2 : 0));
      out.buildings++;
      return true;
    };
    const pick = (a) => a[(R() * a.length) | 0];
    const step = g.name === 'hill' ? 21 : 19;
    for (let z = g.z0 + 8; z < g.z1 - 4; z += step) for (let x = g.x0 + 6; x < g.x1 - 4; x += step) {
      const px = x + (R() - 0.5) * step * 0.7, pz = z + (R() - 0.5) * step * 0.7;
      const a = auxAt(px, pz);
      if (a < (g.name === 'hill' ? 12 : 6)) continue;
      if (g.keep && !g.keep(px, pz)) continue;
      const can = G.sample(px, pz) - T.sample(px, pz);
      if (can > 2 && R() > 0.06) continue;
      if (g.name === 'west' && (Math.abs(px - riverX(pz)) < 44 || KOSHI.sdf(px, pz, 30) > -12)) continue;
      if (g.name === 'east' && INAM.sdf(px, pz, 30) > -10) continue;
      const base = STRIP + (g.name === 'west' ? roadDY(px) : 0), hAb = T.sample(px, pz) - base;
      let p = g.name === 'east' ? (a < 40 ? 0.08 : a < 90 ? 0.2 : 0.7) : g.name === 'hill' ? 0.6 : 0.66;
      p *= (1 - 0.55 * smooth(260, 520, a) - 0.3 * smooth(30, 60, hAb)) * smooth(-0.45, 0.15, Nz.fbm(px * 0.012 + 3, pz * 0.012 - 7, 2));
      if (R() > p) continue;
      const ang = g.rl ? -polyAngle(g.rl, px, pz) : -5 * Math.PI / 180;
      const rot = ang + (R() < 0.25 ? Math.PI / 2 : 0) + (R() - 0.5) * 0.3;
      const kat = g.name === 'west' ? smooth(-1500, -1800, px) : 0;
      if (a < 170 && R() < (g.name === 'hill' ? 0.03 : 0.07 + 0.2 * kat)) {
        const fl = 4 + ((R() * (kat > 0.5 ? 9 : g.name === 'hill' ? 2 : 4)) | 0);
        build(px, pz, 22 + R() * 22, 11 + R() * 4, ang + (R() - 0.5) * 0.1, fl, pick([[0.5, 0.49, 0.46, 0.8], WALLS[1], WALLS[5], WALLS[7], WALLS[8]]), pick([C.concreteDk, ROOFS[4]]), false, 3.0);
      } else {
        const sc = 0.8 + R() * 0.45, w = (6.5 + R() * 4) * sc, d = (6 + R() * 3.5) * sc, fl = R() < 0.12 ? 1 : R() < 0.85 ? 2 : 3;
        build(px, pz, w, d, rot, fl, pick(WALLS), pick(ROOFS), R() < 0.72);
      }
    }

    // region specials -----------------------------------------------------------
    if (g.name === 'west') {
      // 小動神社 shrine + white block on the cape
      build(-1278, 120, 10, 7, 0.1, 1.5, C.red, ROOFS[3], true);
      build(-1302, 66, 24, 14, 0.3, 6, C.white, C.concreteDk, false, 3.1);
      // fishing port: quay wall, breakwaters, boats, sheds
      const qPath = resample([-1342, 124, -1365, 140, -1400, 150, -1440, 152, -1465, 160, -1484, 175], 6);
      addSection(gB, qPath, () => [[0, SEA - 3], [0, SEA + 2.9]], [C.concreteDk]);
      for (const bw of KBW) for (let s = 0; s < bw.length - 1; s++) {
        const [a0, a1] = bw[s], [b0, b1] = bw[s + 1], len = Math.hypot(b0 - a0, b1 - a1), rot = -Math.atan2(b1 - a1, b0 - a0), t = SEA + 4 + R() * 0.4;
        addBox(gB, (a0 + b0) / 2, (a1 + b1) / 2, SEA - 8, t, len + 6, 9, rot, C.tetra, C.concrete, 0);
        stampB((a0 + b0) / 2, (a1 + b1) / 2, len, 9, rot, t);
      }
      for (let k = 0; k < 16; k++) {
        const x = -1360 - R() * 100, z = 175 + R() * 95, rot = R() * 3, len = 7 + R() * 6;
        addBox(gB, x, z, SEA - 0.4, SEA + 1.1, len, len * 0.34, rot, R() < 0.7 ? C.hull : C.blue, C.hull, 0);
        addBox(gB, x, z, SEA + 1.1, SEA + 2.6, len * 0.28, len * 0.25, rot, C.hull, C.hull, 0);
      }
      build(-1420, 128, 30, 14, -0.3, 1.3, WALLS[8], C.blue, false);
      build(-1460, 150, 18, 10, -0.6, 1.2, WALLS[3], ROOFS[1], false);
      // Odakyu Katase-Enoshima station (dragon-palace style) and Ryūkō-ji five-storey pagoda
      build(-1785, 372, 24, 16, 0.0, 2.2, C.red, C.teal, true, 3.5);
      {
        const px = -1600, pz = -255, [lo] = ground4(px, pz, 8, 8, 0); let y = lo;
        for (let k = 0; k < 5; k++) { const s = 7.2 - k * 0.7; addBox(gB, px, pz, y - 0.5, y + 3.2, s * 0.7, s * 0.7, 0.1, C.wood ?? WALLS[6], null, 0); addBox(gB, px, pz, y + 3.2, y + 3.9, s + 1.4, s + 1.4, 0.1, ROOFS[0], ROOFS[0], 0); y += 3.9; }
        addCyl(gB, px, pz, y, y + 6, 0.35, 0.15, 6, [0.25, 0.2, 0.12, 0.5], false);
        stampB(px, pz, 8, 8, 0.1, y + 4);
      }
    } else if (g.name === 'east') {
      build(1420, -80, 70, 28, -0.05, 5, WALLS[5], C.concreteDk, false, 3.2);     // hotel on the slope
      build(1500, -60, 40, 20, -0.05, 3, WALLS[1], C.concreteDk, false, 3.2);
      for (const [x, z] of [[1240, 5], [1530, 8], [1880, 9], [2050, 11]]) build(x, z - 26, 14, 10, 0, 2, pick(WALLS), pick(ROOFS), false);
    }

    // crowns: forest canopy bumps + scattered garden trees + coastal pines ------------
    const cs = 12;
    for (let z = g.z0 + 3; z < g.z1; z += cs) for (let x = g.x0 + 3; x < g.x1; x += cs) {
      const px = x + (R() - 0.5) * cs * 0.9, pz = z + (R() - 0.5) * cs * 0.9;
      if (g.keep && !g.keep(px, pz)) continue;
      const tg = T.sample(px, pz), can = G.sample(px, pz) - tg, a = auxAt(px, pz);
      if (can > 3) {
        if (R() > (g.name === 'hill' ? 0.62 : 0.42)) continue;
        const r = 3.4 + R() * 2.6, cg = pick(GREENS);
        crowns.push({ x: px, z: pz, y: G.sample(px, pz) - r * 0.42, r, h: r * (0.85 + R() * 0.3), sz: 0.8 + R() * 0.4, rot: R() * 6.3, c: cg });
      } else if (a > 14 && R() < 0.11 && B.sample(px, pz) - tg < 1) {
        const r = 2.2 + R() * 2.2, h = r * (1.3 + R() * 0.6);
        crowns.push({ x: px, z: pz, y: tg + 0.25 * h, r, h, rot: R() * 6.3, c: pick(GREENS) });
      }
    }
    g.parts = { gT, gB, gS, crowns };
  }

  // ── bake sun visibility after all buildings are stamped, then meshes ───────
  for (const g of regs) {
    const { gT, gB, gS, crowns } = g.parts;
    bakeSun(gT, B, sd); bakeSun(gB, B, sd); bakeSun(gS, B, sd);
    const hl = Math.hypot(sd.x, sd.z), ux = sd.x / hl, uz = sd.z / hl, tanE = sd.y / hl;
    for (const c of crowns) {
      let m = 1e9, t = 3;
      while (t < 700) { const mm = (c.y + c.h + t * tanE - B.sample(c.x + ux * t, c.z + uz * t)) / t; if (mm < m) m = mm; if (m < -0.025) break; t += Math.max(3, t * 0.035); }
      c.sv = smooth(-0.012, 0.012, m);
    }
    const grp = new THREE.Group(); grp.name = `distant:${g.name}`;
    for (const m of [gT.toMesh(M.terrain, `${g.name}:terrain`), gS.toMesh(M.terrain, `${g.name}:road`), gB.toMesh(M.building, `${g.name}:built`),
      crownMesh(M.crowns, crowns, `${g.name}:trees`)]) if (m) grp.add(m);
    out.groups.push(grp);
    out.tris += gT.tris + gB.tris + gS.tris + crowns.length * 12;
    out.crowns += crowns.length;
  }
  // Sakai river water north of the sea surface module's edge (z < 26)
  const river = new Geo();
  for (let z = -430; z < 26; z += 15) {
    const z2 = Math.min(26, z + 15), xa = riverX(z), xb = riverX(z2);
    river.face([[xa - 21, SEA - 0.05, z], [xa + 21, SEA - 0.05, z], [xb + 21, SEA - 0.05, z2], [xb - 21, SEA - 0.05, z2]], [0, 0, 0, 0.2], 0, [0, 1, 0]);
  }
  const rm = river.toMesh(M.sea, 'west:river', false);
  if (rm) out.groups[0].add(rm);
  return out;
}

/** sweep a per-point cross-section [[r, y], …] (r = offset to the left of travel) along a path; cols[i] per segment (null = skip) */
function addSection(g, path, secFn, cols) {
  const secs = path.map(secFn), K = secs[0].length;
  for (let s = 0; s < K - 1; s++) {
    if (!cols[s]) continue;
    const base = g.n;
    for (let i = 0; i < path.length; i++) {
      const p = path[i], [ra, ya] = secs[i][s], [rb, yb] = secs[i][s + 1];
      let cr = -(yb - ya), cy = rb - ra; const l = Math.hypot(cr, cy) || 1; cr /= l; cy /= l;
      const lx = -p.tz, lz = p.tx;
      g.v(p.x + lx * ra, ya, p.z + lz * ra, lx * cr, cy, lz * cr, cols[s]);
      g.v(p.x + lx * rb, yb, p.z + lz * rb, lx * cr, cy, lz * cr, cols[s]);
    }
    for (let i = 0; i < path.length - 1; i++) { const a = base + i * 2; g.tri(a, a + 1, a + 3); g.tri(a, a + 3, a + 2); }
  }
}
