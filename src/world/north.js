// ─────────────────────────────────────────────────────────────────────────────
//  world/north — everything static NORTH of the track (z < −2.45):
//  the slope road (worn asphalt, patches, curbs, sidewalks, U-gutter with steel
//  grating, manholes), the NE corner (battered rough-stone retaining wall,
//  beige tile band, terrace villa with round tower and glass balconies, tiled
//  garage), the NW hedge planter + garden, terraced private plots up the hill
//  with houses / apartments / gardens (gaps on the west side let stripes of the
//  low WSW sun cross the road), two side streets, the lane to the station, the
//  Kamakura-Kōkō-mae platform and the wooded, inhabited hills behind.
//  Helpers live in ./north/*.js.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { V, C, Builder, box, boxMM, quad, cyl, cylBetween, grid, paint, paintFn, cell4, fbm, smooth, lerp, clamp, makeKit } from './north/kit.js';
import { makeVegetation } from './north/vegetation.js';
import { makeBuildings } from './north/buildings.js';
import { makeTerrain } from './north/terrain.js';
import { buildStation } from './north/station.js';

const UPV = new THREE.Vector3(0, 1, 0);

export async function build(ctx) {
  const T0 = performance.now();
  const { cfg, geom } = ctx;
  const K = makeKit(ctx);
  const { M, mats, LEAF, DEC } = K;
  const veg = makeVegetation(ctx, K);
  const bld = makeBuildings(ctx, K);
  const B = new Builder(ctx, 'north');
  const root = new THREE.Group(); root.name = 'world/north';
  const pads = [], walk = [], cols = [], occ = [];   // occ: sun occluders for the debug sun-stripe probe
  const R = (z) => cfg.slopeY(z), SW = (z) => cfg.slopeY(z) + 0.15;
  const rnd = geom.rng(2024);
  const box2 = (x0, x1, z0, z1, y0, y1) => ({ type: 'box', min: [Math.min(x0, x1), y0, Math.min(z0, z1)], max: [Math.max(x0, x1), y1, Math.max(z0, z1)] });

  // ── levels of public ground ───────────────────────────────────────────────
  const laneBase = (z) => 0.2 + 0.012 * (-z - 2.45);
  const laneY = (x, z) => (x < -150 ? 0.3 + 0.012 * (-z - 4.65) : lerp(SW(z), laneBase(z), smooth(-4.8, -12, x)));
  const yEast = (x, z) => lerp(R(z), R(-34.25) + 0.06 * Math.max(0, x - 4.9), smooth(3.0, 11, x));
  const yWest = (x, z) => lerp(R(z), R(-95) + 0.05 * Math.max(0, -4.8 - x), smooth(-3.0, -11, x));
  const STRIP_Y = 0.17;

  // ═════════════════════════ plot tables ═══════════════════════════════════
  // slope plots: t = z range [uphill, downhill]; s = distance inward from the sidewalk edge.
  // lvl: metres above the sidewalk at the uphill end ('street' = follows the sidewalk)
  const WEST = [   // stripes of sun on the road need low gaps here (see the debug sun probe, ?ndbg=1)
    { t: [-27, -19.2], lvl: 'street', lot: true, edge: 'none', drive: [-26.8, -19.5], depth: 24, shed: [15, 19.5, -26.2, -22.6] },
    { t: [-40, -27], lvl: 0.25, edge: 'kenchi', fence: 'alu', garage: [-30.3, -27.4], stairs: -31.9, depth: 36,
      b: { s: [3.6, 12.6], t: [-39.6, -33.2], floors: 2, roof: 'gable', ridge: 'x', wall: 'siding', wallTint: C(0.9, 0.92, 0.95), roofMat: 'roof-metal', roofTint: C(0.5, 0.52, 0.56), pitch: 0.42 }, shrubs: 4, trees: [[27, -37, 'broad', 5.0]] },
    { t: [-46.5, -40], lvl: 0.4, edge: 'stone', fence: 'hedge', depth: 36, trees: [[24, -44, 'pine', 4.8], [31, -42, 'broad', 5.2]], shrubs: 4 },
    { t: [-61, -46.5], lvl: 0.15, edge: 'concrete', fence: 'mesh', drive: [-50.2, -47.0], depth: 36,
      b: { s: [5.6, 16.6], t: [-59.8, -51.0], floors: 3, fh: 2.9, roof: 'flat', wall: 'plaster-white', wallTint: C(0.98, 0.97, 0.94), apartment: true, tank: true,
        balconies: [1, 2].map((f) => ({ side: 'e', floor: f, a: 0.6, b: 8.2, depth: 1.1, rail: 'solid', ac: true })) }, shrubs: 3 },
    { t: [-68, -61], lvl: 'street', lot: true, edge: 'none', drive: [-67.6, -61.3], depth: 30 },
    { t: [-82, -68], lvl: 0.5, edge: 'stone', fence: 'alu', stairs: -70.4, depth: 36,
      b: { s: [4.6, 13.6], t: [-81.4, -74.6], floors: 2, roof: 'hip', wall: 'plaster-cream', wallTint: C(1.0, 0.96, 0.88), roofMat: 'roof-tile-dark', pitch: 0.5, band: true }, trees: [[30, -78, 'pine', 5.5]], shrubs: 4 },
    { t: [-92.5, -82], lvl: 0.5, edge: 'block', fence: 'block', depth: 36, trees: [[4.5, -86, 'broad', 3.8], [14, -84, 'broad', 5.5], [28, -88, 'broad', 6]], shrubs: 4 },
    { t: [-112, -97.5], lvl: 0.8, edge: 'kenchi', fence: 'alu', drive: [-101, -97.8], depth: 36,
      b: { s: [3.6, 12.2], t: [-110.6, -102.6], floors: 2, roof: 'gable', ridge: 'z', wall: 'siding', wallTint: C(0.95, 0.88, 0.76), roofMat: 'roof-metal', roofTint: C(0.35, 0.4, 0.5), pitch: 0.4 }, shrubs: 3 },
    { t: [-120, -112], lvl: 0.5, edge: 'stone', fence: 'hedge', depth: 36, trees: [[8, -116, 'broad', 7.2]], shrubs: 4 },
    { t: [-137, -120], lvl: 0.3, edge: 'concrete', fence: 'mesh', drive: [-123.6, -120.4], depth: 36,
      b: { s: [6, 17], t: [-135.6, -124.6], floors: 4, fh: 2.9, roof: 'flat', wall: 'tile-beige', wallTint: C(1.05, 1.0, 0.95), apartment: true, tank: true,
        balconies: [1, 2, 3].map((f) => ({ side: 'e', floor: f, a: 0.6, b: 10.4, depth: 1.1, rail: 'alu', ac: f !== 2 })) } },
    { t: [-144, -137], lvl: 'street', lot: true, edge: 'none', drive: [-143.6, -137.4], depth: 30 },
    { t: [-158, -144], lvl: 0.6, edge: 'block', fence: 'alu', drive: [-147.2, -144.3], depth: 36,
      b: { s: [4.2, 12.6], t: [-157.6, -151], floors: 2, roof: 'shed', ridge: 'x', wall: 'siding', wallTint: C(0.42, 0.43, 0.45), roofMat: 'roof-metal', roofTint: C(0.3), pitch: 0.25 } },
    { t: [-171, -158], lvl: 0.5, edge: 'kenchi', fence: 'alu', stairs: -164.2, depth: 36, trees: [[6, -160.5, 'broad', 4.5]],
      b: { s: [16, 24], t: [-168, -161], floors: 1, roof: 'hip', wall: 'plaster-white', wallTint: C(0.95, 0.93, 0.88), roofMat: 'roof-tile-dark', roofTint: C(0.8, 0.82, 0.9), pitch: 0.45 }, shrubs: 3 },
    { t: [-185, -171], lvl: 0.5, edge: 'stone', fence: 'mesh', depth: 36, trees: [[6, -175, 'broad', 5.5], [12, -181, 'pine', 5]],
      b: { s: [14, 21], t: [-183.5, -176.5], floors: 1, roof: 'hip', wall: 'plaster-cream', roofMat: 'roof-tile-dark', pitch: 0.45 } },
    { t: [-200, -185], lvl: 0.6, edge: 'concrete', fence: 'alu', stairs: -187.2, depth: 36,
      b: { s: [4.2, 12.6], t: [-198.6, -190.6], floors: 2, roof: 'gable', ridge: 'x', wall: 'siding', wallTint: C(0.75, 0.8, 0.85), roofMat: 'roof-tile-dark', pitch: 0.5 } },
    { t: [-215, -200], lvl: 0.4, edge: 'block', fence: 'alu', drive: [-203.6, -200.3], depth: 36,
      b: { s: [4.2, 13.2], t: [-214.6, -207.6], floors: 3, fh: 2.9, roof: 'flat', wall: 'plaster-white', balconies: [{ side: 'e', floor: 1, a: 1.0, b: 6.0, depth: 0.9, rail: 'glass' }] } },
    { t: [-240, -215], lvl: 0.6, edge: 'stone', fence: 'alu', depth: 36,
      b: { s: [4.6, 13.2], t: [-236.2, -226.6], floors: 2, roof: 'gable', ridge: 'x', wall: 'plaster-cream', roofMat: 'roof-tile-dark', pitch: 0.5 }, trees: [[16, -222, 'pine', 6], [26, -218, 'broad', 6]] }
  ];
  const EAST = [
    { t: [-50, -37], lvl: 0.9, edge: 'stone', fence: 'shrubs', stairs: -45.4, rusty: true, depth: 40,
      b: { s: [5.6, 14.6], t: [-48.6, -39.6], floors: 2, roof: 'gable', ridge: 'z', wall: 'plaster-cream', wallTint: C(1.0, 0.95, 0.86), roofMat: 'roof-tile-dark', pitch: 0.5 },
      b2: { s: [22, 31], t: [-49, -40], floors: 2, roof: 'hip', wall: 'siding', roofMat: 'roof-tile-dark' }, palms: [[2.2, -38.6, 7.5]], shrubs: 5 },
    { t: [-62, -50], lvl: 1.8, edge: 'kenchi', fence: 'alu', garage: [-54.6, -51.0], depth: 40,
      b: { s: [4.2, 12.6], t: [-61, -52.5], floors: 2, roof: 'gable', ridge: 'x', wall: 'siding', wallTint: C(1.0, 0.93, 0.8), roofMat: 'roof-metal', roofTint: C(0.3, 0.32, 0.35), pitch: 0.4 },
      b2: { s: [21, 30], t: [-61, -52], floors: 2, roof: 'flat', wall: 'plaster-white' } },
    { t: [-74, -62], lvl: 2.0, edge: 'kenchi', fence: 'hedge', depth: 40, trees: [[5, -66, 'broad', 6.5], [12, -71, 'pine', 6.5], [20, -64, 'broad', 5]] },
    { t: [-90, -74], lvl: 0.6, edge: 'concrete', fence: 'mesh', drive: [-77.6, -74.3], depth: 40,
      b: { s: [5.2, 16.2], t: [-88.6, -78.6], floors: 3, fh: 2.9, roof: 'flat', wall: 'plaster-white', wallTint: C(0.96, 0.95, 0.92), apartment: true, tank: true,
        balconies: [1, 2].map((f) => ({ side: 's', floor: f, a: 0.5, b: 10.5, depth: 1.1, rail: 'alu', ac: true })).concat([1, 2].map((f) => ({ side: 'w', floor: f, a: 0.8, b: 9.2, depth: 1.0, rail: 'solid' }))) } },
    { t: [-102, -90], lvl: 0.5, edge: 'block', fence: 'block', depth: 40,
      b: { s: [4.2, 12.2], t: [-100.6, -92.2], floors: 2, roof: 'hip', wall: 'plaster-white', wallTint: C(0.93, 0.92, 0.9), roofMat: 'roof-tile-dark', pitch: 0.45 },
      b2: { s: [20, 29], t: [-101, -92], floors: 2, roof: 'gable', ridge: 'x', wall: 'siding', roofMat: 'roof-metal' } },
    { t: [-115, -102], lvl: 2.4, edge: 'stone', stairs: -108.2, depth: 40,
      b: { s: [5.2, 13.2], t: [-113.6, -104.6], floors: 2, roof: 'gable', ridge: 'z', wall: 'plaster-cream', roofMat: 'roof-tile-dark', pitch: 0.5 }, shrubs: 4 },
    { t: [-128, -115], lvl: 'street', lot: true, edge: 'none', drive: [-127.6, -115.4], depth: 40,
      b: { s: [14, 22], t: [-127, -119], floors: 2, roof: 'gable', ridge: 'z', wall: 'siding', wallTint: C(0.85, 0.85, 0.82), roofMat: 'roof-metal', roofTint: C(0.55, 0.3, 0.25) } },
    { t: [-142, -128], lvl: 0.8, edge: 'kenchi', fence: 'alu', depth: 40,
      b: { s: [4.2, 12.6], t: [-140.6, -131.2], floors: 2, roof: 'shed', ridge: 'x', wall: 'siding', wallTint: C(0.92), roofMat: 'roof-metal', roofTint: C(0.35), pitch: 0.22 },
      b2: { s: [21, 30], t: [-141, -131], floors: 2, roof: 'hip', wall: 'plaster-cream', roofMat: 'roof-tile-dark' } },
    { t: [-158, -142], lvl: 0.4, edge: 'concrete', fence: 'mesh', drive: [-145.6, -142.4], depth: 40,
      b: { s: [5.2, 16.2], t: [-156.6, -146.6], floors: 3, fh: 2.9, roof: 'flat', wall: 'tile-beige', apartment: true, tank: true,
        balconies: [1, 2].map((f) => ({ side: 's', floor: f, a: 0.6, b: 10.4, depth: 1.1, rail: 'solid' })) } },
    { t: [-172, -158], lvl: 1.2, edge: 'stone', fence: 'hedge', depth: 40,
      b: { s: [5.2, 13.2], t: [-170.6, -162.2], floors: 2, roof: 'gable', ridge: 'x', wall: 'plaster-white', roofMat: 'roof-tile-dark', pitch: 0.48 }, trees: [[17, -161, 'broad', 5]] },
    { t: [-186, -172], lvl: 0.6, edge: 'block', fence: 'alu', depth: 40,
      b: { s: [4.2, 12.6], t: [-184.6, -175.6], floors: 2, roof: 'gable', ridge: 'z', wall: 'siding', wallTint: C(0.8, 0.85, 0.9), roofMat: 'roof-metal', roofTint: C(0.5) },
      b2: { s: [21, 30], t: [-185, -176], floors: 2, roof: 'hip', wall: 'plaster-white', roofMat: 'roof-tile-dark' } },
    { t: [-200, -186], lvl: 1.5, edge: 'kenchi', fence: 'hedge', depth: 40, trees: [[6, -190, 'broad', 6], [14, -196, 'broad', 7], [24, -192, 'pine', 6]] },
    { t: [-216, -200], lvl: 0.7, edge: 'block', fence: 'alu', depth: 40,
      b: { s: [4.2, 12.2], t: [-214.6, -204.6], floors: 2, roof: 'hip', wall: 'plaster-cream', roofMat: 'roof-tile-dark', pitch: 0.45 } },
    { t: [-240, -216], lvl: 1.0, edge: 'stone', fence: 'hedge', depth: 40,
      b: { s: [5.2, 13.6], t: [-236.2, -225.6], floors: 2, roof: 'gable', ridge: 'x', wall: 'siding', roofMat: 'roof-metal', roofTint: C(0.4, 0.45, 0.55) }, trees: [[20, -220, 'broad', 6]] }
  ];
  // lane plots (north side of the lane to the station): t = x range, s = inward (−z)
  const LANE = [
    { t: [-40, -26], f: -6.5, lvl: 0.45, edge: 'block', fence: 'block', drive: [-29.6, -26.6], depth: 18,
      b: { s: [4.2, 12.2], t: [-38.6, -31.0], floors: 2, roof: 'gable', ridge: 'x', wall: 'siding', wallTint: C(0.88, 0.86, 0.8), roofMat: 'roof-tile-dark', pitch: 0.45 }, shrubs: 2 },
    { t: [-62, -40], f: -6.5, lvl: 3.0, edge: 'kenchi', fence: 'mesh', depth: 20, bank: true,
      b: { s: [7.5, 15.5], t: [-61, -47], floors: 2, fh: 2.9, roof: 'flat', wall: 'plaster-white', wallTint: C(0.97), apartment: true,
        balconies: [0, 1].map((f) => ({ side: 's', floor: f, a: 0.6, b: 13.4, depth: 1.2, rail: 'glass' })) } },
    { t: [-77, -62], f: -6.5, lvl: 0.55, edge: 'block', fence: 'alu', drive: [-65.6, -62.4], depth: 18,
      b: { s: [4.2, 12.2], t: [-75.4, -67.2], floors: 2, roof: 'hip', wall: 'plaster-cream', roofMat: 'roof-tile-dark', pitch: 0.48 } },
    { t: [-92, -77], f: -6.5, lvl: 'street', lot: true, edge: 'none', depth: 16, trees: [[12, -86, 'broad', 5.5]] },
    { t: [-108, -92], f: -6.5, lvl: 1.3, edge: 'stone', fence: 'hedge', stairs: -100.2, depth: 18,
      b: { s: [4.6, 12.6], t: [-106.6, -98.6], floors: 2, roof: 'gable', ridge: 'x', wall: 'siding', wallTint: C(0.95), roofMat: 'roof-metal', roofTint: C(0.28, 0.33, 0.4) } },
    { t: [-122, -108], f: -6.5, lvl: 0.5, edge: 'block', fence: 'hedge', depth: 18,
      b: { s: [5, 12], t: [-120.2, -112.2], floors: 1, roof: 'hip', wall: 'plaster-cream', roofMat: 'roof-tile-dark', pitch: 0.5 }, trees: [[4, -109.5, 'pine', 4.5]] },
    { t: [-146, -122], f: -6.5, lvl: 0.55, edge: 'concrete', fence: 'mesh', depth: 18,
      b: { s: [4.2, 13.2], t: [-143.6, -125.6], floors: 2, fh: 2.8, roof: 'flat', wall: 'siding', wallTint: C(0.9, 0.9, 0.92), apartment: true,
        balconies: [{ side: 's', floor: 1, a: 0.6, b: 17.4, depth: 1.0, rail: 'alu', ac: true }] } },
    { t: [-170, -150], f: -8.2, lvl: 0.6, edge: 'block', fence: 'block', depth: 16,
      b: { s: [4.2, 12.2], t: [-166.6, -157.6], floors: 2, roof: 'gable', ridge: 'x', wall: 'plaster-white', roofMat: 'roof-tile-dark', pitch: 0.45 } },
    { t: [-195, -170], f: -8.2, lvl: 0.55, edge: 'stone', fence: 'hedge', depth: 16, trees: [[6, -180, 'broad', 5], [10, -189, 'pine', 5]],
      b: { s: [8, 14], t: [-192, -184], floors: 1, roof: 'gable', ridge: 'x', wall: 'siding', roofMat: 'roof-metal' } },
    { t: [-218, -195], f: -8.2, lvl: 0.7, edge: 'block', fence: 'alu', depth: 16,
      b: { s: [4.2, 12.2], t: [-214.6, -204.6], floors: 2, roof: 'hip', wall: 'siding', wallTint: C(0.85, 0.82, 0.78), roofMat: 'roof-tile-dark' } },
    { t: [-242, -218], f: -8.2, lvl: 0.5, edge: 'concrete', fence: 'mesh', depth: 16,
      b: { s: [4.2, 13.2], t: [-240, -226], floors: 3, fh: 2.9, roof: 'flat', wall: 'plaster-white', apartment: true,
        balconies: [1, 2].map((f) => ({ side: 's', floor: f, a: 0.6, b: 13.4, depth: 1.0, rail: 'alu' })) } }
  ];
  const cutRanges = (list) => list.filter((p) => p.drive || p.garage).map((p) => p.drive || [p.garage[0] - 0.3, p.garage[1] + 0.3]);
  const cutsW = cutRanges(WEST).concat([[-19.1, -16.3]]), cutsE = cutRanges(EAST).concat([[-24.9, -21.1]]);
  const cutAt = (list, z) => { let w = 0; for (const [a, b] of list) { const lo = Math.min(a, b), hi = Math.max(a, b); w = Math.max(w, smooth(lo, lo + 0.6, z) * (1 - smooth(hi - 0.6, hi, z))); } return w; };

  // ═════════════════════════ road ═══════════════════════════════════════════
  const rows = (za, zb, near = 0.8, far = 2.0) => { const a = [za]; let z = za; while (z > zb + 1e-4) { z = Math.max(zb, z - (z > -34 ? near : far)); a.push(z); } return a; };
  const strip = (xs, zs, f, uvk = 1) => grid(zs.length - 1, xs.length - 1, (i, j) => [xs[j], f(xs[j], zs[i]), zs[i], xs[j] / uvk, -zs[i] / uvk], UPV);
  const roadTint = (x, y, z) => { const e = smooth(2.0, 3.0, Math.abs(x)), n = fbm(x / 7, z / 9, 3, 5); return [0.97 - 0.1 * e + 0.06 * n, 0.97 - 0.1 * e + 0.06 * n, 0.96 - 0.1 * e + 0.06 * n]; };
  const asphalt = M('asphalt-old');
  const GUT = [[-7.6, -31.3], [-37.2, -62]];      // east gutter z ranges [downhill, uphill]
  const inGut = (z) => GUT.some(([a, b]) => z <= a && z >= b);
  for (const [za, zb] of [[-2.15, -2.95], [-3.25, -240]]) {
    const zs = rows(za, zb);
    B.add(paintFn(strip([-3, -2.2, -1.2, 0, 1.2, 2.2, 2.6], zs, (x, z) => R(z)), roadTint), asphalt);
  }
  { // east edge strip (outside gutters)
    let segs = [[-2.15, -2.95], [-3.25, -7.6], [-31.3, -37.2], [-62, -240]];
    for (const [za, zb] of segs) B.add(paintFn(strip([2.6, 3.0], rows(za, zb), (x, z) => R(z)), roadTint), asphalt);
  }
  // U-gutter with steel grating along the east edge
  for (const [za, zb] of GUT) {
    const zs = rows(za, zb, 1.0, 2.0);
    B.add(strip([2.6, 2.665], zs, (x, z) => R(z) + 0.002), M('concrete'), C(0.82));
    B.add(strip([2.935, 3.0], zs, (x, z) => R(z) + 0.002), M('concrete'), C(0.82));
    B.add(strip([2.665, 2.935], zs, (x, z) => R(z) - 0.26), M('concrete'), C(0.32), false);
    B.add(grid(zs.length - 1, 1, (i, j) => [2.665, R(zs[i]) - (j ? 0.26 : 0), zs[i], -zs[i], j * 0.26], V(1, 0, 0)), M('concrete'), C(0.4), false);
    B.add(grid(zs.length - 1, 1, (i, j) => [2.935, R(zs[i]) - (j ? 0.26 : 0), zs[i], -zs[i], j * 0.26], V(-1, 0, 0)), M('concrete'), C(0.4), false);
    B.add(grid(zs.length - 1, 1, (i, j) => [2.665 + j * 0.27, R(zs[i]) - 0.004, zs[i], j * 0.27 / 0.25, -zs[i] / 0.25], UPV), mats.grate, C(0.9), false);
  }
  { // transverse grating just before the crossing
    const zs = [-2.95, -3.25];
    B.add(grid(1, 1, (i, j) => [-3 + j * 6, R(zs[i]) - 0.004, zs[i], j * 6 / 0.25, i * 0.3 / 0.25], UPV), mats.grate, C(0.9), false);
    B.add(grid(1, 1, (i, j) => [-3 + j * 6, R(zs[i]) - 0.2, zs[i]], UPV), M('concrete'), C(0.3), false);
    for (const z of [-2.95, -3.25]) B.add(boxMM(-3, R(z) - 0.2, Math.min(z, z + (z < -3 ? 0.04 : -0.04)), 3, R(z) + 0.001, Math.max(z, z + (z < -3 ? 0.04 : -0.04))), M('concrete'), C(0.75), false);
  }
  // curbs (rounded top; lowered at driveways)
  const curbProf = (s) => [[3.0, -0.25], [3.0, 0.11], [3.012, 0.138], [3.035, 0.152], [3.07, 0.159], [3.18, 0.159]].map(([x, y]) => [s * x, y]);
  const sweep = (prof, zs, yf, up) => {
    const cum = [0]; for (let k = 1; k < prof.length; k++) cum.push(cum[k - 1] + Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]));
    return grid(zs.length - 1, prof.length - 1, (i, j) => [prof[j][0], yf(zs[i], prof[j][1]), zs[i], cum[j], -zs[i]], up);
  };
  const curbCol = (x, y, z) => { const rel = y - R(z); const k = 0.55 + 0.45 * smooth(-0.04, 0.13, rel); return [k * 0.92, k * 0.9, k * 0.86]; };
  for (const [s, cuts, segs] of [[-1, cutsW, [[-2.15, -92.5], [-97.5, -240]]], [1, cutsE, [[-2.15, -31.5], [-37, -240]]]]) {
    for (const [za, zb] of segs) {
      const zs = rows(za, zb, 0.5, 1.0);
      B.add(paintFn(sweep(curbProf(s), zs, (z, py) => R(z) + (py > 0 ? py * (1 - 0.72 * cutAt(cuts, z)) : py), V(-s, 1, 0)), curbCol), M('concrete'));
    }
  }
  // sidewalks
  const swY = (cuts, s) => (x, z) => SW(z) - 0.11 * cutAt(cuts, z) * smooth(4.0, 3.18, Math.abs(x));
  const swTint = (x, y, z) => { const n = fbm(x / 3, z / 5, 3, 21); const e = smooth(4.4, 4.85, Math.abs(x)); return [0.95 + 0.07 * n - 0.12 * e, 0.95 + 0.07 * n - 0.12 * e, 0.94 + 0.07 * n - 0.12 * e]; };
  for (const [za, zb] of [[-2.15, -92.5], [-97.5, -240]]) B.add(paintFn(strip([-4.8, -4.0, -3.18], rows(za, zb, 0.6, 2.0), swY(cutsW, -1)), swTint), M('sidewalk'));
  B.add(paintFn(strip([3.18, 4.0, 4.9], rows(-2.15, -31.5, 0.6), swY(cutsE, 1), 0.6), (x, y, z) => { const n = fbm(x / 2, z / 4, 3, 22); const e = smooth(4.4, 4.88, x); return [0.9 + 0.1 * n - 0.15 * e, 0.9 + 0.1 * n - 0.15 * e, 0.88 + 0.1 * n - 0.15 * e]; }), mats.circle);
  B.add(paintFn(strip([3.18, 4.0, 4.9], rows(-37, -240, 0.6, 2.0), swY(cutsE, 1)), swTint), M('sidewalk'));
  // manholes & patches
  const surfDisc = (x, z, r, lift) => { const g = new THREE.CircleGeometry(r, 20); g.rotateX(-Math.PI / 2); g.translate(x, 0, z); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, R(p.getZ(i)) + lift); g.computeVertexNormals(); const uvA = g.attributes.uv; for (let i = 0; i < uvA.count; i++) uvA.setXY(i, (p.getX(i) - x) / (2 * r) + 0.5, (z - p.getZ(i)) / (2 * r) + 0.5); return g; };
  const patch = (x0, x1, za, zb, lift = 0.008) => {
    const zs = rows(za, zb, 0.7, 1.4);
    B.add(paintFn(strip([x0, x1], zs, (x, z) => R(z) + lift), (x, y, z) => { const n = fbm(x / 2, z / 2, 2, 31); return [1.22 + 0.12 * n, 1.22 + 0.12 * n, 1.2 + 0.12 * n]; }), M('asphalt-patch'));
    B.add(grid(zs.length - 1, 1, (i, j) => [x0, R(zs[i]) + (j ? lift : -0.01), zs[i]], V(-1, 0, 0)), M('asphalt-patch'), C(1.1), false);
    B.add(grid(zs.length - 1, 1, (i, j) => [x1, R(zs[i]) + (j ? lift : -0.01), zs[i]], V(1, 0, 0)), M('asphalt-patch'), C(1.1), false);
  };
  for (const [x, z] of [[-1.0, -12.4], [0.9, -26], [-0.6, -52], [0.7, -84], [-0.9, -118], [0.4, -150], [-0.5, -186], [0.8, -222]]) {
    patch(x - 0.65, x + 0.65, z + 0.65, z - 0.65, 0.006);
    B.add(surfDisc(x, z, 0.32, 0.011), mats.manhole, C(0.9), false);
  }
  patch(-2.3, 2.45, -8.7, -11.3);           // repair patch above the stop line
  patch(-1.65, -0.95, -14, -80);             // utility trench
  patch(-3.0, 3.0, -40.3, -41.4);
  patch(-3.0, 0.4, -95.6, -96.8);
  patch(-3.0, 3.0, -149.6, -150.5);
  patch(0.6, 1.3, -100, -168);
  // road decals: tyre grime, oil, cracks, sealant, beach sand near the crossing
  const roadDecal = (x0, x1, za, zb, cellI, op, gloss = false, lift = 0.012) => {
    const n = Math.max(1, Math.ceil((za - zb) / 1.5)), rc = cell4(cellI, 2 / 512);
    for (let k = 0; k < n; k++) {
      const z0 = za - (za - zb) * k / n, z1 = za - (za - zb) * (k + 1) / n, v0 = lerp(rc[1], rc[3], k / n), v1 = lerp(rc[1], rc[3], (k + 1) / n);
      B.add(quad(V(x0, R(z0) + lift, z0), V(x1, R(z0) + lift, z0), V(x1, R(z1) + lift, z1), V(x0, R(z1) + lift, z1), [rc[0], v0, rc[2], v1]), gloss ? mats.decalGloss : mats.decal, C(op), false);
    }
  };
  for (const xc of [-2.25, -0.75, 0.75, 2.25]) for (let z = -4; z > -236; z -= 7 + rnd() * 6) roadDecal(xc - 0.35, xc + 0.35, z, z - 5 - rnd() * 4, DEC.tyre, 0.35 + 0.3 * rnd());
  for (let k = 0; k < 9; k++) { const z = -7.5 - rnd() * 4.5, x = 0.4 + rnd() * 2.2; roadDecal(x - 0.4, x + 0.4, z, z - 0.8, DEC.oil, 0.5 + 0.4 * rnd()); }
  for (let k = 0; k < 26; k++) { const z = -14 - rnd() * 220, x = (rnd() < 0.5 ? -1 : 1) * (1.4 + rnd() * 1.4); roadDecal(x - 0.7, x + 0.7, z, z - 1.4, DEC.crackNet, 0.75); }
  for (let k = 0; k < 12; k++) { const z = -14 - rnd() * 220, x = -2.4 + rnd() * 4.4; roadDecal(x - 0.22, x + 0.22, z, z - 2.2, rnd() < 0.5 ? DEC.sealant : DEC.crack, 0.6, true); }
  for (let k = 0; k < 14; k++) { const z = -2.3 - rnd() * 9, x = -2.8 + rnd() * 5.6; roadDecal(x - 0.8, x + 0.8, z, z - 1.4, DEC.sand, 0.6 + 0.3 * rnd()); }
  for (let k = 0; k < 30; k++) { const z = -4 - rnd() * 230, sgn = rnd() < 0.5 ? -1 : 1, x = sgn * (3.9 + rnd() * 0.5); roadDecal(x - 0.5, x + 0.5, z, z - 1.0, rnd() < 0.5 ? DEC.litter : DEC.dirt, 0.7, false, 0.165); }
  pads.push({ x0: -4.85, x1: 4.95, z0: -240, z1: -2.2, y: (x, z) => R(z), below: 0.45, margin: 1.5 });

  // ── side streets ───────────────────────────────────────────────────────────
  const sideStreet = (xs, z0, z1, yf, surfTag) => {
    const zs = [z0, z0 + 0.35, z1 - 0.35, z1];
    const g = grid(xs.length - 1, 3, (i, j) => [xs[i], yf(xs[i], zs[j]), zs[j], xs[i], -zs[j]], UPV);
    B.add(paintFn(g, roadTint), asphalt);
    for (const [za, zb] of [[z0, z0 + 0.35], [z1 - 0.35, z1]]) B.add(grid(xs.length - 1, 1, (i, j) => [xs[i], yf(xs[i], j ? zb : za) + 0.01, j ? zb : za], UPV), M('concrete'), C(0.8));
    const w = grid(xs.length - 1, 1, (i, j) => [xs[i], yf(xs[i], j ? z1 : z0), j ? z1 : z0], UPV); w.userData = { surface: surfTag }; walk.push(w);
  };
  { const xs = [3.0, 4.0, 5.5, 7.5, 10, 13, 17, 22, 28, 35, 45, 55, 70, 90, 110]; sideStreet(xs, -37, -31.5, yEast, 'asphalt');
    pads.push({ x0: 3, x1: 112, z0: -37.2, z1: -31.3, y: yEast, below: 0.3, bank: 0.8 }); cols.push(box2(109, 112, -37.5, -31, -5, 30)); }
  { const xs = [-110, -90, -70, -55, -45, -35, -28, -22, -17, -13, -10, -7.5, -5.5, -4.0, -3.0]; sideStreet(xs, -97.5, -92.5, yWest, 'asphalt');
    pads.push({ x0: -112, x1: -3, z0: -97.7, z1: -92.3, y: yWest, below: 0.3, bank: 0.8 }); cols.push(box2(-112, -109, -98, -92, -5, 30)); }

  // ── lane to the station + NE strip ────────────────────────────────────────
  {
    const xs = [-150, -140, -128, -116, -104, -92, -80, -68, -56, -44, -32, -22, -14, -9, -6.5, -4.8];
    const zs = [-2.45, -3.4, -4.6, -5.6, -6.5];
    const g = grid(xs.length - 1, zs.length - 1, (i, j) => [xs[i], laneY(xs[i], zs[j]), zs[j], xs[i], -zs[j]], UPV);
    B.add(paintFn(g, (x, y, z) => { const n = fbm(x / 6, z / 3, 3, 8); const e = smooth(-5.6, -6.5, z); return [0.95 + 0.08 * n - 0.1 * e, 0.95 + 0.08 * n - 0.1 * e, 0.94 + 0.08 * n - 0.1 * e]; }), M('sidewalk'));
    const w = g.clone(); w.userData = { surface: 'asphalt' }; walk.push(w);
    const xs2 = [-242, -230, -218, -206, -194, -182, -170, -158, -150, -146];
    const zs2 = [-4.65, -6.5, -8.2];
    const g2 = grid(xs2.length - 1, zs2.length - 1, (i, j) => [xs2[i], xs2[i] < -150 ? laneY(xs2[i], zs2[j]) : laneY(-150.1, zs2[j]) + (xs2[i] + 150) * 0.0, zs2[j], xs2[i], -zs2[j]], UPV);
    B.add(paintFn(g2, (x, y, z) => { const n = fbm(x / 6, z / 3, 3, 9); return [0.95 + 0.08 * n, 0.95 + 0.08 * n, 0.94 + 0.08 * n]; }), M('sidewalk'));
    const w2 = g2.clone(); w2.userData = { surface: 'asphalt' }; walk.push(w2);
    pads.push({ x0: -150, x1: -4.8, z0: -6.5, z1: -2.45, y: laneY, below: 0.35 }, { x0: -242, x1: -146, z0: -8.2, z1: -4.65, y: laneY, below: 0.35 });
    for (let k = 0; k < 40; k++) { const x = -6 - rnd() * 140, z = -2.7 - rnd() * 3.6; B.add(quad(V(x - 0.6, laneY(x, z) + 0.012, z + 0.5), V(x + 0.6, laneY(x, z) + 0.012, z + 0.5), V(x + 0.6, laneY(x, z) + 0.012, z - 0.5), V(x - 0.6, laneY(x, z) + 0.012, z - 0.5), cell4([DEC.dirt, DEC.crackNet, DEC.oil, DEC.litter][k % 4], 2 / 512)), mats.decal, C(0.6), false); }
    veg.weedsAlong(-150, -2.55, -6, -2.55, laneY, { n: 160, h: 0.35, seed: 61 });
    // NE strip between the stone wall and the track fence
    const g3 = grid(1, 6, (i, j) => { const x = 4.9 + (45 - 4.9) * j / 6, z = i ? -3.64 : -2.45; return [x, STRIP_Y + 0.012 * (-z - 2.45), z, x, -z]; }, UPV);
    B.add(paintFn(g3, (x, y, z) => { const n = fbm(x / 4, z / 2, 3, 3); return [0.93 + 0.08 * n, 0.93 + 0.08 * n, 0.92 + 0.08 * n]; }), M('sidewalk'));
    const w3 = g3.clone(); w3.userData = { surface: 'asphalt' }; walk.push(w3);
    pads.push({ x0: 4.9, x1: 46, z0: -3.64, z1: -2.45, y: STRIP_Y, below: 0.3 });
    veg.weedsAlong(5.2, -3.55, 45, -3.55, () => STRIP_Y + 0.02, { n: 70, h: 0.3, seed: 63 });
  }

  // ═════════════════════════ walls ══════════════════════════════════════════
  /** displaced rough-stone face along the base line a→b (outward normal n), battered */
  function stoneFace({ ax, az, bx, bz, nx, nz, yBase, yTop, batter = 0.176, seed = 1, relief = 1, cs = 0.42, cornerA = false, cornerB = false, tint = C(1), mat = 'stone-masonry' }) {
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
    const hMax = Math.max(0.3, (typeof yTop === 'function' ? Math.max(yTop(ax, az), yTop(bx, bz)) : yTop) - Math.min(yBase(ax, az), yBase(bx, bz)));
    const nu = Math.max(2, Math.ceil(L / cs)), nv = Math.max(2, Math.ceil(hMax / cs));
    const g = grid(nv, nu, (i, j) => {
      const tj = j / nu, t0 = tj * L, bxx = ax + ux * t0, bzz = az + uz * t0;
      const yb = yBase(bxx, bzz), yt = typeof yTop === 'function' ? yTop(bxx, bzz) : yTop;
      const hv = (yt - yb) * (i / nv), y = yb + hv;
      const tA = cornerA ? batter * hv : 0, tB = cornerB ? batter * hv : 0;
      const t = tA + (L - tA - tB) * tj;
      const fade = smooth(0, 0.8, Math.min(t - tA, L - tB - t)) * smooth(0, 0.4, hv) * smooth(0, 0.3, yt - y);
      const off = relief * fade * 0.06 * fbm(t / 2.4 + seed, y / 1.9, 3, seed) - batter * hv;   // gently bulging face
      return [ax + ux * t + nx * off, y, az + uz * t + nz * off, t, y];
    }, V(nx, 0, nz));
    paintFn(g, (x, y, z) => {
      const t = (x - ax) * ux + (z - az) * uz, hv = y - yBase(x, z);
      const blot = fbm(t / 3.2, y / 2.4, 3, seed + 7);
      const damp = 1 - 0.3 * (1 - smooth(0, 1.2, hv));
      const moss = (1 - smooth(0, 1.0, hv)) * smooth(-0.1, 0.5, fbm(t / 1.5, y / 1.1, 2, seed + 4));
      const runoff = 1 - 0.2 * smooth(0.1, 0.6, fbm(t / 0.8, y / 7, 2, seed + 9));
      const k = (0.96 + 0.14 * blot) * damp * runoff;
      return [k * (1 - 0.16 * moss) * tint.r, k * (1 - 0.03 * moss) * tint.g, k * (1 - 0.3 * moss) * tint.b];
    });
    B.add(g, mat === 'stone-masonry' ? M(mat, { tile: 2.6 }) : M(mat));
    return { L, ux, uz };
  }
  /** plane retaining wall (kenchi block / concrete / block) with columns following the sloped base */
  function planeWall({ ax, az, bx, bz, nx, nz, yBase, yTop, batter = 0, mat = 'concrete-weathered', tint = C(1), step = 1.5, streaks = true }) {
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, nu = Math.max(1, Math.ceil(L / step));
    const g = grid(1, nu, (i, j) => {
      const t = L * j / nu, x = ax + ux * t, z = az + uz * t, yb = yBase(x, z), yt = typeof yTop === 'function' ? yTop(x, z) : yTop;
      const y = i ? yt : yb - 0.05, off = -batter * (y - yb);
      return [x + nx * off, y, z + nz * off, t, y];
    }, V(nx, 0, nz));
    paintFn(g, (x, y, z) => { const n = fbm(x / 3 + z / 3, y / 2, 2, 12); const b = 1 - 0.25 * (1 - smooth(0, 0.8, y - yBase(x, z))); return [(0.92 + 0.08 * n) * b * tint.r, (0.92 + 0.08 * n) * b * tint.g, (0.9 + 0.08 * n) * b * tint.b]; });
    B.add(g, M(mat));
    if (streaks && L > 1) {   // runoff streaks below the coping + damp base
      const nseg = Math.max(1, Math.round(L / 2.2));
      for (let k = 0; k < nseg; k++) {
        const t0 = L * k / nseg - 0.05, t1 = L * (k + 1) / nseg + 0.05, xm = ax + ux * (t0 + t1) / 2, zm = az + uz * (t0 + t1) / 2;
        const yt = typeof yTop === 'function' ? yTop(xm, zm) : yTop, yb = yBase(xm, zm), h = yt - yb;
        if (h < 0.4) continue;
        const pA = (t, y) => { const x = ax + ux * t, z = az + uz * t, off = 0.012 - batter * (y - yBase(x, z)); return V(x + nx * off, y, z + nz * off); };
        const yS = yt - Math.min(h, 0.8 + rnd() * 1.6);
        const cellS = [DEC.streaks, DEC.streaks2, DEC.salt, DEC.streaks][Math.floor(rnd() * 4)];
        const ccw = nx * uz - nz * ux > 0;
        const q = ccw ? quad(pA(t1, yS), pA(t0, yS), pA(t0, yt - 0.02), pA(t1, yt - 0.02), cell4(cellS, 2 / 512)) : quad(pA(t0, yS), pA(t1, yS), pA(t1, yt - 0.02), pA(t0, yt - 0.02), cell4(cellS, 2 / 512));
        B.add(q, mats.decal, C(0.45 + 0.35 * rnd()), false);
        const yG = yb + Math.min(h * 0.6, 0.5 + rnd() * 0.4);
        const q2 = ccw ? quad(pA(t1, yb), pA(t0, yb), pA(t0, yG), pA(t1, yG), cell4(rnd() < 0.5 ? DEC.moss : DEC.grime, 2 / 512)) : quad(pA(t0, yb), pA(t1, yb), pA(t1, yG), pA(t0, yG), cell4(rnd() < 0.5 ? DEC.moss : DEC.grime, 2 / 512));
        B.add(q2, mats.decal, C(0.6 + 0.3 * rnd()), false);
      }
    }
  }
  /** coping cap along a (possibly sloped) top line */
  function coping(ax, az, bx, bz, yTopFn, w, h, offN, nx, nz, mat = 'concrete', tint = C(0.92), stepL = 2.0) {
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, n = Math.max(1, Math.ceil(L / stepL));
    for (let k = 0; k < n; k++) {
      const t0 = L * k / n, t1 = L * (k + 1) / n, xm = ax + ux * (t0 + t1) / 2, zm = az + uz * (t0 + t1) / 2, y = yTopFn(xm, zm);
      const g = box(t1 - t0 + 0.004, h, w); g.rotateY(Math.atan2(-uz, ux)); g.translate(xm + nx * offN, y + h / 2, zm + nz * offN);
      B.add(g, M(mat), tint);
    }
  }

  // ═════════════════════════ NE corner: stone wall + terrace villa ════════
  const TT = 5.2;                         // terrace (garden) level
  const WALL_TOP = 4.45;
  {
    const bt = 0.176;
    const ybW = (x, z) => SW(z), ybS = () => STRIP_Y;
    // west face (along the slope sidewalk), corner at (4.9, −3.64)
    stoneFace({ ax: 4.9, az: -3.64, bx: 4.9, bz: -19, nx: -1, nz: 0, yBase: ybW, yTop: WALL_TOP, seed: 3, cornerA: true });
    stoneFace({ ax: 4.9, az: -27, bx: 4.9, bz: -31.5, nx: -1, nz: 0, yBase: ybW, yTop: WALL_TOP, seed: 5, cornerB: true });
    // south face along the track
    stoneFace({ ax: 45, az: -3.64, bx: 4.9, bz: -3.64, nx: 0, nz: 1, yBase: ybS, yTop: WALL_TOP, seed: 7, cornerB: true });
    // north face along the east side street (concrete)
    planeWall({ ax: 4.9, az: -31.5, bx: 45, bz: -31.5, nx: 0, nz: -1, yBase: (x, z) => yEast(x, -31.5), yTop: TT + 0.35, mat: 'concrete-weathered' });
    // east end face
    stoneFace({ ax: 45, az: -31.5, bx: 45, bz: -3.64, nx: 1, nz: 0, yBase: () => 0.2, yTop: WALL_TOP, seed: 9, batter: 0 });
    // copings (follow the battered top line)
    coping(4.9, -4.3, 4.9, -19, (x, z) => WALL_TOP, 0.42, 0.15, -(bt * (WALL_TOP - SW(-10)) + 0.12), -1, 0);
    coping(4.9, -27, 4.9, -31.5, () => WALL_TOP, 0.42, 0.15, -(bt * (WALL_TOP - SW(-29)) + 0.12), -1, 0);
    coping(5.53, -3.64, 45, -3.64, () => WALL_TOP, 0.42, 0.15, -(bt * (WALL_TOP - STRIP_Y) + 0.12), 0, 1);
    // weep holes (PVC) + streaks
    const weep = (x, y, z, nx, nz) => {
      const g = new THREE.CylinderGeometry(0.045, 0.045, 0.14, 10, 1, true); g.rotateZ(Math.PI / 2); if (nz) g.rotateY(Math.PI / 2); g.translate(x + nx * 0.03, y, z + nz * 0.03);
      B.add(g, M('plastic-gray'), C(1.25, 1.25, 1.2), false);
      const d = new THREE.CircleGeometry(0.04, 10); d.lookAt(V(nx, 0, nz)); d.translate(x + nx * 0.005, y, z + nz * 0.005); B.add(d, mats.dark, C(1), false);
      const top = y - 0.04, bot = y - 0.9 - rnd() * 1.4, hw = 0.16 + rnd() * 0.1;
      const P0 = (yy, s) => V(x + nx * (0.01 + bt * (y - yy)) + nz * s * hw * -1, yy, z + nz * (0.01 + bt * (y - yy)) + nx * s * hw);
      const q = quad(P0(bot, -1), P0(bot, 1), P0(top, 1), P0(top, -1), cell4(rnd() < 0.6 ? DEC.rust : DEC.salt, 2 / 512));
      if (q.attributes.normal.getX(0) * nx + q.attributes.normal.getZ(0) * nz < 0) { const idx = q.index.array; [idx[1], idx[2]] = [idx[2], idx[1]]; [idx[4], idx[5]] = [idx[5], idx[4]]; }
      B.add(q, mats.decal, C(0.55 + 0.3 * rnd()), false);
    };
    for (let z = -5.5; z > -18.5; z -= 2.4) for (const hv of [0.7, 2.5]) { const yb = SW(z), y = yb + hv; if (y < WALL_TOP - 0.5) weep(4.9 + bt * hv, y, z, -1, 0); }
    for (let x = 7.5; x < 44; x += 2.6) for (const hv of [0.7, 2.6]) weep(x, STRIP_Y + hv, -3.64 - bt * hv, 0, 1);
    // tile band (parapet) on top of the stone wall, set back on the coping
    const bandX = 4.9 + bt * (WALL_TOP - SW(-10)) + 0.06, bandZ = -3.64 - bt * (WALL_TOP - STRIP_Y) - 0.06;
    const tileM = M('tile-beige');
    B.add(boxMM(bandX, WALL_TOP + 0.15, bandZ - 0.25, bandX + 0.28, TT + 0.42, -19), tileM, C(1.02, 0.98, 0.92));
    B.add(boxMM(bandX, WALL_TOP + 0.15, bandZ - 0.28, 45, TT + 0.42, bandZ), tileM, C(1.02, 0.98, 0.92));
    B.add(boxMM(bandX - 0.03, TT + 0.42, bandZ - 0.3, bandX + 0.31, TT + 0.5, -19), M('concrete'), C(1.0));
    B.add(boxMM(bandX - 0.03, TT + 0.42, bandZ - 0.31, 45, TT + 0.5, bandZ + 0.03), M('concrete'), C(1.0));
    bld.decalRow(B, bld.facade('w', bandX, bandX + 0.28, -19, bandZ, WALL_TOP + 0.15), 0, -bandZ - 19 - 0.1, 0, 1.1, 0.008, [DEC.streaks, DEC.streaks2], 0.55, rnd);
    bld.decalRow(B, bld.facade('s', bandX, 45, bandZ - 0.28, bandZ, WALL_TOP + 0.15), 0, 45 - bandX, 0, 1.1, 0.008, [DEC.streaks, DEC.streaks2, DEC.rust], 0.55, rnd);
    // terrace surface
    B.add(boxMM(bandX + 0.28, TT - 0.6, -31.4, 44.95, TT, bandZ - 0.28), M('paver'), C(0.95));
    pads.push({ x0: 4.9, x1: 45, z0: -31.5, z1: -3.64, y: WALL_TOP - 0.5, below: 0.4, bank: 0.6 });
    cols.push(box2(4.85, 46, -31.5, -3.66, -2, 12));
    // shrubs spilling over the band + glass railing behind
    for (let z = -4.6; z > -18.6; z -= 1.15 + rnd() * 0.5) veg.shrub({ x: bandX + 0.55 + rnd() * 0.3, y: TT - 0.05, z, r: 0.6 + rnd() * 0.35, h: 1.2 + rnd() * 0.6, tint: C(0.9 + rnd() * 0.2, 1, 0.85), seed: 300 + Math.round(-z * 10), density: 30 });
    for (let x = 6.6; x < 44.5; x += 1.15 + rnd() * 0.5) veg.shrub({ x, y: TT - 0.05, z: bandZ - 0.55 - rnd() * 0.3, r: 0.6 + rnd() * 0.35, h: 1.1 + rnd() * 0.7, tint: C(0.9 + rnd() * 0.2, 1, 0.85), seed: 400 + Math.round(x * 10), density: 30 });
    // ivy hanging over the tile band
    for (let k = 0; k < 16; k++) {
      const onS = k % 2 === 0, t = onS ? 6 + rnd() * 38 : -4.5 - rnd() * 14, len = 0.6 + rnd() * 1.2;
      const x = onS ? t : bandX - 0.04, z = onS ? bandZ + 0.04 : t;
      for (let q = 0; q < 6; q++) veg.shrub({ x: x + (onS ? (rnd() - 0.5) * 0.6 : -0.02), y: TT + 0.35 - len * (q / 6) - 0.25, z: z + (onS ? 0.02 : (rnd() - 0.5) * 0.6), r: 0.22, h: 0.4, core: false, density: 30, size: 0.3, seed: 700 + k * 10 + q, tint: C(0.85, 0.95, 0.8) });
    }
    const glassRail = (ax, az, bx, bz, y0, h = 1.1) => {
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 1.5));
      const gm = M('glass-clear', { side: THREE.DoubleSide });
      B.add(quad(V(ax, y0 + 0.06, az), V(bx, y0 + 0.06, bz), V(bx, y0 + h - 0.04, bz), V(ax, y0 + h - 0.04, az)), gm, C(1), false);
      for (let k = 0; k <= n; k++) { const t = k / n; B.add(boxMM(lerp(ax, bx, t) - 0.03, y0, lerp(az, bz, t) - 0.03, lerp(ax, bx, t) + 0.03, y0 + h, lerp(az, bz, t) + 0.03), mats.alu, C(0.35), false); }
      const g = box(L + 0.04, 0.05, 0.07); g.rotateY(Math.atan2(-(bz - az), bx - ax)); g.translate((ax + bx) / 2, y0 + h, (az + bz) / 2); B.add(g, mats.alu, C(0.35), false);
    };
    glassRail(bandX + 2.1, -4.9, bandX + 2.1, -18.6, TT);
    glassRail(bandX + 2.1, bandZ - 1.55, 44.6, bandZ - 1.55, TT);
    // garage block (tile) with roller shutter, at road level
    const gx0 = 4.9, gx1 = 11.6, gz0 = -27, gz1 = -19, gTop = TT + 2.95;
    B.add(boxMM(gx0, R(-27) - 1, gz0, gx1, gTop, gz1), tileM, C(1.05, 1.0, 0.94));
    B.add(boxMM(gx0 - 0.04, gTop, gz0 - 0.04, gx1 + 0.04, gTop + 0.1, gz1 + 0.04), M('concrete'), C(1.0));
    const fl = SW(-23) + 0.02;
    const Fg = bld.facade('w', gx0, gx1, gz0, gz1, fl);
    const sh = bld.fquad(Fg, 2.45, 0, 5.55, 2.35, 0.03); { const ua = sh.attributes.uv; for (let i = 0; i < 4; i++) ua.setXY(i, ua.getX(i), ua.getY(i) / 0.6); }
    B.add(sh, mats.shutter, C(0.95, 0.94, 0.9));
    B.add(bld.fbox(Fg, 4.0, 2.5, 0.12, 3.3, 0.3, 0.24), mats.alu, C(0.8));
    for (const u of [2.38, 5.62]) B.add(bld.fbox(Fg, u, 1.2, 0.05, 0.08, 2.4, 0.1), mats.alu, C(0.8), false);
    bld.decal(B, Fg, 2.4, 0, 5.6, 0.8, 0.045, DEC.grime, 0.7);
    bld.decalRow(B, Fg, 0, 8, gTop - fl - 2.2, gTop - fl, 0.006, [DEC.streaks, DEC.streaks2], 0.6, rnd);
    bld.decal(B, Fg, 0.4, -0.1, 7.6, 0.6, 0.006, DEC.grime, 0.8);
    glassRail(gx0 + 0.15, gz1 - 0.15, gx0 + 0.15, gz0 + 0.15, gTop + 0.1);
    glassRail(gx0 + 0.15, gz1 - 0.15, gx1 - 0.15, gz1 - 0.15, gTop + 0.1);
    for (let z = -19.6; z > -26.6; z -= 1.3) veg.shrub({ x: gx0 + 0.9, y: gTop + 0.1, z, r: 0.45, h: 0.8, seed: 800 + Math.round(-z * 10), tint: C(0.95, 1, 0.9) });
    // main villa: tiled ground floor + white upper floors with glass balconies
    const vx0 = 12, vx1 = 27, vz0 = -24, vz1 = -8.8;
    bld.building(B, { x0: vx0, x1: vx1, z0: vz0, z1: vz1, y0: TT, floors: 1, fh: 3.2, found: 0.2, wall: 'tile-beige', wallTint: C(1.04, 1.0, 0.93), roof: 'none', front: 'w', doorU: 6.5, lit: 0.2, seed: 901, frame: C(0.3), streak: 0.15 });
    const vy1 = TT + 3.4;
    B.add(boxMM(vx0 - 1.6, vy1 - 0.06, vz0 - 0.2, vx1 + 0.2, vy1 + 0.22, vz1 + 1.7), M('concrete'), C(0.95));
    bld.building(B, { x0: vx0, x1: vx1, z0: vz0, z1: vz1, y0: vy1 + 0.22, floors: 2, fh: 3.1, found: 0.0, wall: 'plaster-white', wallTint: C(1.02, 1.01, 0.98), roof: 'flat', parapet: 0.8, front: 'w', noDoor: true, lit: 0.25, seed: 902, frame: C(0.3), streak: 0.4,
      balconies: [{ side: 's', floor: 1, a: 0.5, b: 14.5, depth: 1.5, rail: 'glass' }, { side: 'w', floor: 1, a: 4.5, b: 14.7, depth: 1.4, rail: 'glass' }] });
    glassRail(vx0 - 1.55, vz1 + 1.6, vx1 + 0.1, vz1 + 1.6, vy1 + 0.22);
    glassRail(vx0 - 1.55, vz1 + 1.6, vx0 - 1.55, vz0 - 0.1, vy1 + 0.22);
    // round tower + brick-clad column
    const tcx = 13.2, tcz = -9.6, tr = 2.7, tTop = TT + 10.9;
    const tw = new THREE.CylinderGeometry(tr, tr, tTop - TT + 0.2, 40, 1, true); tw.translate(tcx, (tTop + TT - 0.2) / 2, tcz);
    B.add(tw, M('plaster-white'), C(1.03, 1.02, 0.99));
    B.add(cyl(tcx, tTop, tcz, tr + 0.12, tr + 0.12, 0.22, 40), M('concrete'), C(1.0));
    for (let f = 0; f < 3; f++) for (const ang of [2.2, 2.75, 3.3, 3.85]) {
      if (f === 0 && ang < 2.6) continue;
      const nx = Math.cos(ang), nz = -Math.sin(ang), ux = -nz * -1, uz = nx * -1;
      const o = V(tcx + nx * tr - (-nz) * 0.35, TT, tcz + nz * tr - nx * 0.35);
      const F = { o, u: V(-nz, 0, nx).multiplyScalar(-1).negate(), n: V(nx, 0, nz) };
      F.u = V(nz, 0, -nx).negate(); F.m = new THREE.Matrix4().makeBasis(F.u, UPV, F.n).setPosition(o); F.L = 0.7;
      bld.windowAt(B, F, 0, 1.0 + f * 3.3, 0.7, 1.6, { r: rnd, frame: C(0.3), detail: 1, lit: 0.3 });
    }
    B.add(boxMM(17.0, TT, -9.5, 18.3, TT + 11.4, -8.2), tileM, C(0.82, 0.62, 0.5));
    B.add(boxMM(16.95, TT + 11.4, -9.55, 18.35, TT + 11.55, -8.15), M('concrete'), C(0.95));
    // second terrace house (east)
    bld.building(B, { x0: 31, x1: 43, z0: -22, z1: -10.5, y0: TT, floors: 2, fh: 3.0, found: 0.25, wall: 'plaster-white', wallTint: C(0.97, 0.97, 0.95), roof: 'flat', parapet: 0.7, front: 's', lit: 0.2, seed: 903,
      balconies: [{ side: 's', floor: 1, a: 0.5, b: 11.5, depth: 1.3, rail: 'glass' }], frame: C(0.32) });
    // garden: palms, trees, lawn
    B.add(boxMM(29.2, TT, -30.5, 44.5, TT + 0.03, -23.5), M('grass'), C(1.0));
    B.add(boxMM(13, TT, -30.8, 27, TT + 0.03, -25), M('grass'), C(0.95));
    veg.palm({ x: 9.4, y: TT, z: -6.9, h: 8.5, seed: 31, lean: [0.6, 0.3] });
    veg.palm({ x: 29.4, y: TT, z: -7.4, h: 10.5, seed: 33, lean: [-0.4, 0.5] });
    veg.palm({ x: 44, y: TT, z: -16, h: 9.2, seed: 35, lean: [0.3, -0.2] });
    veg.tree({ x: 20, y: TT, z: -28.5, h: 5.5, crown: 2.4, seed: 37 });
    veg.tree({ x: 36, y: TT, z: -27, h: 6.2, crown: 2.6, seed: 39, kind: 'pine' });
    for (let k = 0; k < 8; k++) veg.shrub({ x: 12 + rnd() * 30, y: TT, z: -25.5 - rnd() * 5, r: 0.5 + rnd() * 0.4, h: 0.9 + rnd() * 0.5, seed: 950 + k });
    veg.weedsAlong(4.85, -3.9, 4.85, -31, (x, z) => SW(z), { n: 60, h: 0.32, seed: 71 });
    veg.weedsAlong(5.5, -3.58, 44.5, -3.58, () => STRIP_Y, { n: 60, h: 0.3, seed: 73 });
  }

  // ═════════════════════════ NW corner: planter + hedge + garden ════════════
  {
    const lvl = SW(-12) + 0.5;
    stoneFace({ ax: -4.8, az: -16.3, bx: -4.8, bz: -6.5, nx: 1, nz: 0, yBase: (x, z) => SW(z), yTop: lvl, seed: 21, batter: 0.05, relief: 1.6, cornerB: true });
    stoneFace({ ax: -4.8, az: -6.5, bx: -26, bz: -6.5, nx: 0, nz: 1, yBase: (x, z) => laneY(x, -6.5), yTop: lvl, seed: 23, batter: 0.05, relief: 1.6, cornerA: true });
    coping(-4.8, -16.3, -4.8, -6.4, () => lvl, 0.26, 0.06, -0.13, 1, 0, 'concrete', C(0.85));
    coping(-4.7, -6.5, -26, -6.5, () => lvl, 0.26, 0.06, -0.13, 0, 1, 'concrete', C(0.85));
    B.add(boxMM(-26, lvl - 1.2, -16.3, -5.05, lvl, -6.75), M('soil'), C(0.9));
    veg.hedge({ ax: -5.45, az: -7.25, bx: -5.45, bz: -15.9, y0: lvl, h: 1.05, w: 0.95, seed: 41, tint: C(0.95, 1.0, 0.85) });
    veg.hedge({ ax: -6.0, az: -7.25, bx: -21.5, bz: -7.25, y0: lvl, h: 1.0, w: 0.95, seed: 43, tint: C(0.9, 1.0, 0.85) });
    for (const [x, z, r] of [[-5.6, -7.2, 0.95], [-6.8, -7.4, 0.8], [-5.5, -9.0, 0.8], [-8.6, -7.5, 0.7]]) veg.shrub({ x, y: lvl + 0.6, z, r, h: 1.0 + r * 0.6, seed: 45 + Math.round(-z * 7 - x), density: 22, tint: C(0.92, 1.0, 0.82) });
    for (let k = 0; k < 7; k++) veg.shrub({ x: -8 - rnd() * 14, y: lvl, z: -8.5 - rnd() * 7, r: 0.4 + rnd() * 0.5, h: 0.6 + rnd() * 0.8, seed: 47 + k, tint: C(1, 0.95 + rnd() * 0.1, 0.8) });
    veg.tree({ x: -13, y: lvl, z: -10.5, h: 4.2, crown: 1.8, seed: 49, kind: 'pine', lean: 0.6 });
    veg.weedsAlong(-4.75, -6.6, -4.75, -16.2, (x, z) => SW(z), { n: 30, h: 0.25, seed: 51 });
    veg.weedsAlong(-4.9, -6.45, -26, -6.45, laneY, { n: 40, h: 0.25, seed: 53 });
    // gravel parking off the slope (driveway z ∈ [−19.1, −16.3])
    B.add(paintFn(strip([-12.5, -4.8], rows(-16.3, -19.2, 1.4), (x, z) => SW(z) + 0.005), () => [1.0, 0.98, 0.95]), M('gravel'));
    for (const z of [-16.4, -19.1]) B.add(boxMM(-12.5, SW(-17.7) - 0.3, Math.min(z, z + (z > -17 ? 0.15 : -0.15)), -5.0, SW(-17.7) + 0.5, Math.max(z, z + (z > -17 ? 0.15 : -0.15))), M('block-wall'), C(0.9));
    B.add(boxMM(-12.5, SW(-17.7) - 0.3, -19.25, -12.3, SW(-17.7) + 1.5, -16.25), M('block-wall'), C(0.9));
    B.add(boxMM(-11.6, SW(-17.7), -18.3, -11.4, SW(-17.7) + 0.12, -17.0), M('concrete'), C(0.8));    // wheel stopper
    pads.push({ x0: -26, x1: -4.8, z0: -19.2, z1: -6.5, y: Math.min(lvl, SW(-19)), below: 0.4 });
    cols.push(box2(-26, -4.85, -16.3, -6.55, -2, 6), box2(-12.6, -4.85, -19.25, -16.3, -2, 6));
    veg.tree({ x: -20.5, y: lvl, z: -12.5, h: 6.2, crown: 2.8, seed: 57 });
    occ.push({ x0: -26, x1: -4.8, z0: -16.3, z1: -6.5, top: lvl, id: 'NWg' }, { x0: -6.0, x1: -4.8, z0: -16.3, z1: -6.5, top: lvl + 1.05, id: 'NWh' }, { x0: -22, x1: -5, z0: -7.8, z1: -6.6, top: lvl + 1.0, id: 'NWh' }, { x0: -22.4, x1: -18.6, z0: -14.4, z1: -10.6, top: lvl + 5.3, id: 'NWt' });
  }

  // ═════════════════════════ plots ══════════════════════════════════════════
  /**
   * axis 'z': front line x = f along the slope (t = z), inward = dir·x.  axis 'x': front line z = f along the lane (t = x), inward = dir·z.
   * The ground follows the street (+ lvl) so terraces step with the hill; west gaps stay low so the sun can stripe the road.
   */
  function copingAlong(ax, az, bx, bz, yFn, oA, w, h, nx, nz, tint = C(0.88)) {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 2.5));
    const P = (i, o, dy) => { const t = i / n, x0 = lerp(ax, bx, t), z0 = lerp(az, bz, t); return [x0 + nx * o, yFn(x0, z0) + dy, z0 + nz * o]; };
    const m = M('concrete');
    B.add(grid(n, 1, (i, j) => { const [x, y, z] = P(i, oA - j * w, h); return [x, y, z, x, -z]; }, UPV), m, tint);
    B.add(grid(n, 1, (i, j) => { const [x, y, z] = P(i, oA, j ? h : -0.04); return [x, y, z, x + z, y]; }, V(nx, 0, nz)), m, tint);
    B.add(grid(n, 1, (i, j) => { const [x, y, z] = P(i, oA - w, j ? h : -0.02); return [x, y, z, x + z, y]; }, V(-nx, 0, -nz)), m, tint, false);
  }
  function plot(p, axis, f, dir, streetY) {
    const r = geom.rng(p.seed || Math.round(Math.abs(p.t[0] * 13.7 + p.t[1] * 7.1)));
    const [t0, t1] = p.t, depth = p.depth || 30, isZ = axis === 'z';
    const far = isZ && t0 < -120, vd = far ? 0.6 : 1;
    const XZ = (t, s) => (isZ ? [f + dir * s, t] : [t, f + dir * s]);
    const tOf = (x, z) => (isZ ? z : x);
    const stY = (t) => { const [x, z] = XZ(t, 0); return streetY(x, z); };
    const street = p.lvl === 'street', lvl = street ? 0.02 : p.lvl;
    const lvT = (t) => stY(t) + lvl, yAt = (x, z) => lvT(tOf(x, z));
    const lvMax = Math.max(lvT(t0), lvT(t1));
    const nOut = isZ ? [-dir, 0] : [0, -dir];
    const front = isZ ? (dir < 0 ? 'e' : 'w') : (dir < 0 ? 's' : 'n');
    const [ax, az] = XZ(t0, 0), [bx, bz] = XZ(t1, 0), [cx0, cz0] = XZ(t0, depth), [cx1, cz1] = XZ(t1, depth);
    const X0 = Math.min(ax, bx, cx0, cx1), X1 = Math.max(ax, bx, cx0, cx1), Z0 = Math.min(az, bz, cz0, cz1), Z1 = Math.max(az, bz, cz0, cz1);
    const batter = p.edge === 'stone' ? 0.2 : p.edge === 'kenchi' ? 0.3 : 0;
    const inset = street ? 0 : batter * lvl + 0.1;
    const strip2 = (ta, tb, sa, sb) => { const [xa, za] = XZ(ta, sa), [xb, zb] = XZ(tb, sb); return [Math.min(xa, xb), Math.max(xa, xb), Math.min(za, zb), Math.max(za, zb)]; };
    // ground
    const surf = p.surf || ['grass', 'gravel', 'grass', 'soil', 'gravel'][Math.floor(r() * 5)];
    const sMat = street ? (p.lot ? asphalt : M('gravel')) : M(surf);
    const nT = Math.max(2, Math.ceil(Math.abs(t1 - t0) / 2.5));
    const sg = grid(nT, 2, (i, j) => { const t = lerp(t0, t1, i / nT), s = lerp(inset, depth, j / 2), [x, z] = XZ(t, s); return [x, yAt(x, z), z, x, -z]; }, UPV);
    B.add(paintFn(sg, (x, y, z) => { const n = fbm(x / 4, z / 4, 3, 17); return street ? [0.95 + 0.06 * n, 0.95 + 0.06 * n, 0.95 + 0.06 * n] : surf === 'grass' ? [0.85 + 0.2 * n, 0.92 + 0.1 * n, 0.75 + 0.12 * n] : [0.9 + 0.15 * n, 0.92 + 0.12 * n, 0.86 + 0.1 * n]; }), sMat);
    occ.push({ x0: X0, x1: X1, z0: Z0, z1: Z1, top: yAt, id: p.id + 'g' });
    const base = (x, z) => streetY(isZ ? f : x, isZ ? z : f);
    const ccwPair = (pax, paz, pbx, pbz) => ((pbx - pax) * nOut[1] - (pbz - paz) * nOut[0] < 0 ? [pax, paz, pbx, pbz] : [pbx, pbz, pax, paz]);
    if (!street) {
      // front retaining wall (gaps for garage / stairs) + sloped coping
      const segsF = [[Math.min(t0, t1), Math.max(t0, t1)]];
      const gaps = []; if (p.garage) gaps.push(p.garage); if (p.stairs !== undefined) gaps.push([p.stairs - 0.65, p.stairs + 0.65]);
      for (const g of gaps) { const k = segsF.findIndex(([a, b]) => g[0] > a && g[1] < b); if (k >= 0) { const [a, b] = segsF[k]; segsF.splice(k, 1, [a, g[0]], [g[1], b]); } }
      for (const [a, b] of segsF) {
        const [pax, paz] = XZ(a, 0), [pbx, pbz] = XZ(b, 0);
        const [qax, qaz, qbx, qbz] = ccwPair(pax, paz, pbx, pbz);
        if (p.edge === 'stone') stoneFace({ ax: qax, az: qaz, bx: qbx, bz: qbz, nx: nOut[0], nz: nOut[1], yBase: base, yTop: yAt, batter, seed: r() * 1000 | 0, relief: 1.2 });
        else if (p.edge !== 'none') planeWall({ ax: qax, az: qaz, bx: qbx, bz: qbz, nx: nOut[0], nz: nOut[1], yBase: base, yTop: yAt, batter, mat: p.edge === 'concrete' ? 'concrete-weathered' : 'block-wall', tint: p.edge === 'kenchi' ? C(1.0, 0.98, 0.94) : C(1) });
        copingAlong(pax, paz, pbx, pbz, yAt, -batter * lvl + 0.04, 0.3, 0.1, nOut[0], nOut[1]);
        if (isZ) veg.weedsAlong(pax, paz, pbx, pbz, base, { n: Math.round(Math.abs(b - a) * 1.5), h: 0.3, seed: r() * 1000 | 0 });
      }
      // side faces towards the neighbours
      for (const tt of [t0, t1]) {
        const sgn = tt === Math.max(t0, t1) ? 1 : -1;
        const n = isZ ? [0, sgn] : [sgn, 0];
        const [pa, pb] = [XZ(tt, 0), XZ(tt, depth)];
        const [qax, qaz, qbx, qbz] = (pb[0] - pa[0]) * n[1] - (pb[1] - pa[1]) * n[0] < 0 ? [pa[0], pa[1], pb[0], pb[1]] : [pb[0], pb[1], pa[0], pa[1]];
        planeWall({ ax: qax, az: qaz, bx: qbx, bz: qbz, nx: n[0], nz: n[1], yBase: (x, z) => Math.min(yAt(x, z), base(x, z)) - 1.5, yTop: yAt, mat: 'concrete-weathered', tint: C(0.9), step: 6, streaks: false });
      }
      // garage cut into the retaining wall
      if (p.garage) {
        const [ga, gb] = p.garage, lvG = lvT((ga + gb) / 2), yb = Math.min(stY(ga), stY(gb));
        const bb = (ta, tb, sa, sb, y0, y1, m, tint) => { const [x0, x1, z0, z1] = strip2(ta, tb, sa, sb); B.add(boxMM(x0, y0, z0, x1, y1, z1), m, tint); };
        bb(ga, gb, 0, 6, yb - 0.05, yb, M('concrete'), C(0.8));
        bb(ga - 0.1, ga, 0, 6, yb - 0.1, lvG, M('concrete-weathered'), C(0.85));
        bb(gb, gb + 0.1, 0, 6, yb - 0.1, lvG, M('concrete-weathered'), C(0.85));
        bb(ga, gb, 0, 6, lvG - 0.3, lvG, M('concrete'), C(0.85));
        const hS = Math.min(2.3, lvG - yb - 0.32);
        const [qa, qz] = XZ(ga, 0.15), [qb, qz2] = XZ(gb, 0.15);
        const pts = [V(qa, yb, qz), V(qb, yb, qz2), V(qb, yb + hS, qz2), V(qa, yb + hS, qz)];
        let g = quad(...pts); if (g.attributes.normal.getX(0) * nOut[0] + g.attributes.normal.getZ(0) * nOut[1] < 0) g = quad(pts[1], pts[0], pts[3], pts[2]);
        const ua = g.attributes.uv; for (let i = 0; i < 4; i++) ua.setXY(i, ua.getX(i), ua.getY(i) / 0.6);
        B.add(g, mats.shutter, C(0.75 + r() * 0.2));
        if (lvG - yb - hS > 0.35) bb(ga, gb, 0.12, 0.35, yb + hS, lvG - 0.02, M('concrete-weathered'), C(0.8));
      }
      // stairs up to the plot
      if (p.stairs !== undefined) {
        const ts = p.stairs, yb = stY(ts), top = lvT(ts), nSt = Math.max(1, Math.round((top - yb) / 0.18)), rise = (top - yb) / nSt;
        for (let k = 0; k < nSt; k++) {
          const [x0s, x1s, z0s, z1s] = strip2(ts - 0.6, ts + 0.6, k * 0.3, k * 0.3 + 0.32 + (k === nSt - 1 ? inset : 0));
          B.add(boxMM(x0s, yb - 0.3, z0s, x1s, yb + rise * (k + 1), z1s), M('concrete'), C(0.88 - 0.1 * (k % 2)));
        }
        const rm = p.rusty ? M('steel-rusty') : mats.alu;
        for (const side of [-0.65, 0.65]) {
          const [rx0, rz0] = XZ(ts + side, 0.1), [rx1, rz1] = XZ(ts + side, nSt * 0.3 + 0.2);
          B.add(cylBetween(V(rx0, yb + 0.9, rz0), V(rx1, top + 0.9, rz1), 0.024, 0.024, 6), rm, C(0.9), false);
          B.add(cyl(rx0, yb, rz0, 0.024, 0.024, 0.9, 6), rm, C(0.9), false);
          B.add(cyl(rx1, top, rz1, 0.024, 0.024, 0.9, 6), rm, C(0.9), false);
        }
      }
      // fence on top of the front
      const fs = [[Math.min(t0, t1) + 0.2, Math.max(t0, t1) - 0.2]];
      for (const g of [p.garage, p.stairs !== undefined ? [p.stairs - 0.7, p.stairs + 0.7] : null].filter(Boolean)) { const k = fs.findIndex(([a, b]) => g[0] > a && g[1] < b); if (k >= 0) { const [a, b] = fs[k]; fs.splice(k, 1, [a, g[0]], [g[1], b]); } }
      const sF = inset + 0.25;
      for (const [a, b] of fs) {
        if (b - a < 0.4) continue;
        const nSeg = Math.max(1, Math.ceil((b - a) / (p.fence === 'block' ? 2.0 : 3.0)));
        for (let k = 0; k < nSeg; k++) {
          const ta = lerp(a, b, k / nSeg), tb = lerp(a, b, (k + 1) / nSeg), [fx0, fz0] = XZ(ta, sF), [fx1, fz1] = XZ(tb, sF);
          const ya = lvT(ta), yb2 = lvT(tb), ym = lvT((ta + tb) / 2);
          if (p.fence === 'hedge') veg.hedge({ ax: fx0, az: fz0, bx: fx1, bz: fz1, y0: ym - 0.05, h: 0.95 + 0.25 * r(), w: 0.75, seed: r() * 1000 | 0, tint: C(0.9 + 0.15 * r(), 1, 0.85), density: 24 * vd });
          else if (p.fence === 'shrubs') { const L = Math.abs(tb - ta); for (let q = 0; q < L / 1.3; q++) { const tq = lerp(ta, tb, (q + 0.5) / (L / 1.3)), [x, z] = XZ(tq, inset + 0.6); veg.shrub({ x, y: lvT(tq), z, r: 0.6 + r() * 0.4, h: 1.0 + r() * 0.7, seed: r() * 1000 | 0, tint: C(0.9 + 0.2 * r(), 1, 0.85), density: 20 * vd }); } }
          else if (p.fence === 'block') {
            const [x0, x1, z0, z1] = strip2(ta, tb, sF - 0.08, sF + 0.08);
            B.add(boxMM(x0, ym - 0.1, z0, x1, ym + 1.2, z1), M('block-wall'), C(0.95));
            B.add(boxMM(x0 - 0.02, ym + 1.2, z0 - 0.02, x1 + 0.02, ym + 1.26, z1 + 0.02), M('concrete'), C(0.85));
          } else if (p.fence === 'alu' || p.fence === 'mesh') {
            const L = Math.hypot(fx1 - fx0, fz1 - fz0), h = p.fence === 'alu' ? 1.0 : 1.2;
            B.add(quad(V(fx0, ya + 0.05, fz0), V(fx1, yb2 + 0.05, fz1), V(fx1, yb2 + h, fz1), V(fx0, ya + h, fz0), p.fence === 'alu' ? [0, 0, L / 0.11, 1] : [0, 0, L / 0.06, h / 0.06]), p.fence === 'alu' ? mats.rail : mats.mesh, p.fence === 'alu' ? C(r() < 0.5 ? 0.9 : 0.45) : C(0.8), false);
            B.add(cyl(fx0, ya, fz0, 0.025, 0.025, h + 0.05, 6), mats.alu, C(0.6), false);
            if (k === nSeg - 1) B.add(cyl(fx1, yb2, fz1, 0.025, 0.025, h + 0.05, 6), mats.alu, C(0.6), false);
            B.add(cylBetween(V(fx0, ya + h, fz0), V(fx1, yb2 + h, fz1), 0.025, 0.025, 6), mats.alu, C(0.6), false);
          }
        }
        if (p.fence === 'hedge' || p.fence === 'block' || p.fence === 'shrubs') { const [x0, x1, z0, z1] = strip2(a, b, inset, inset + 1.0); occ.push({ x0, x1, z0, z1, top: (x, z) => yAt(x, z) + 1.25, id: p.id + 'f' }); }
      }
    } else {
      // open parking lot: white lines, wheel stoppers, back block wall
      const nStall = Math.floor((Math.abs(t1 - t0) - 0.4) / 2.6), tS = Math.min(t0, t1);
      for (let k = 0; k <= nStall; k++) {
        const tt = tS + 0.2 + k * 2.6, [x0, x1, z0, z1] = strip2(tt - 0.05, tt + 0.05, 1.2, 6.2), y = lvT(tt);
        B.add(boxMM(x0, y - 0.01, z0, x1, y + 0.012, z1), M('paint-white-metal'), C(0.85), false);
        if (k < nStall) { const [wx0, wx1, wz0, wz1] = strip2(tt + 0.7, tt + 1.9, 5.4, 5.6); B.add(boxMM(wx0, lvT(tt + 1.3), wz0, wx1, lvT(tt + 1.3) + 0.12, wz1), M('concrete'), C(0.8)); }
      }
      for (let k = 0; k < 4; k++) { const ta = lerp(t0, t1, k / 4), tb = lerp(t0, t1, (k + 1) / 4), [x0, x1, z0, z1] = strip2(ta, tb, depth - 0.15, depth); const y = lvT((ta + tb) / 2); B.add(boxMM(x0, y - 0.5, z0, x1, y + 1.4, z1), M('block-wall'), C(0.9)); }
      for (let k = 0; k < 8; k++) { const t = lerp(t0, t1, 0.1 + 0.8 * r()), s = 1.5 + r() * 6, [x, z] = XZ(t, s), y = yAt(x, z) + 0.014; B.add(quad(V(x - 0.6, y, z + 0.6), V(x + 0.6, y, z + 0.6), V(x + 0.6, y, z - 0.6), V(x - 0.6, y, z - 0.6), cell4([DEC.oil, DEC.dirt, DEC.crackNet][k % 3], 2 / 512)), mats.decal, C(0.6), false); }
      if (p.shed) { const [s0, s1, ta, tb] = p.shed, [x0, x1, z0, z1] = strip2(ta, tb, s0, s1), y0s = lvT((ta + tb) / 2); B.add(boxMM(x0, y0s - 0.2, z0, x1, y0s + 2.3, z1), M('roof-metal'), C(0.8, 0.85, 0.9)); B.add(boxMM(x0 - 0.1, y0s + 2.3, z0 - 0.1, x1 + 0.1, y0s + 2.38, z1 + 0.1), M('roof-metal'), C(0.6)); }
    }
    // buildings
    const placeB = (bs, det = 1) => {
      const [x0, x1, z0, z1] = strip2(bs.t[0], bs.t[1], bs.s[0], bs.s[1]);
      const spec = { ...bs, x0, x1, z0, z1, y0: lvT((bs.t[0] + bs.t[1]) / 2), front, seed: r() * 1e6 | 0, detail: far ? 0 : det, antenna: bs.roof !== 'flat' ? 0.45 : 0, lit: 0.12 };
      if (spec.balconies) spec.balconies = spec.balconies.map((q) => ({ ...q }));
      const res = bld.building(B, spec);
      occ.push({ x0, x1, z0, z1, top: spec.roof === 'flat' ? res.top : (spec.y0 + res.H + res.top) / 2, id: p.id + 'b' });
      cols.push(box2(x0, x1, z0, z1, spec.y0 - 2, res.top));
      if (det && !far) for (let k = 0; k < 3; k++) { const t = lerp(bs.t[0], bs.t[1], r()), [x, z] = XZ(t, bs.s[0] - 0.7); veg.shrub({ x, y: yAt(x, z), z, r: 0.4 + r() * 0.3, h: 0.7 + r() * 0.5, seed: r() * 1e5 | 0, tint: C(0.9 + 0.2 * r(), 1, 0.85) }); }
    };
    if (p.b) placeB(p.b, 1);
    if (p.b2) placeB(p.b2, 0);
    else if (p.back && depth >= 30) {     // filler house at the back of east plots (no effect on the sun stripes)
      const tb0 = Math.min(t0, t1) + 1.2 + r() * 1.5, tb1 = Math.min(Math.max(t0, t1) - 1.2, tb0 + 8 + r() * 3);
      if (tb1 - tb0 > 6) placeB({ s: [depth - 11.5, depth - 2.5], t: [tb0, tb1], floors: r() < 0.75 ? 2 : 1, roof: ['gable', 'hip', 'gable', 'flat'][Math.floor(r() * 4)], ridge: r() < 0.5 ? 'x' : 'z',
        wall: ['siding', 'plaster-cream', 'plaster-white', 'siding'][Math.floor(r() * 4)], roofMat: r() < 0.6 ? 'roof-tile-dark' : 'roof-metal', pitch: 0.4 + 0.1 * r() }, 0);
    }
    for (const [s, t, kind, h] of p.trees || []) {
      const [x, z] = XZ(t, s); if (far && h < 5.5) continue;
      occ.push({ x0: x - h * 0.3, x1: x + h * 0.3, z0: z - h * 0.3, z1: z + h * 0.3, top: yAt(x, z) + h * 0.85, id: p.id + 't' });
      veg.tree({ x, y: yAt(x, z), z, h, crown: h * 0.42, seed: r() * 1e5 | 0, kind, trunk: 0.1 + h * 0.02 });
    }
    for (const [s, t, h] of p.palms || []) { const [x, z] = XZ(t, s); veg.palm({ x, y: yAt(x, z), z, h, seed: r() * 1e5 | 0 }); }
    for (let k = 0; k < Math.round((p.shrubs || 0) * vd); k++) { const t = lerp(t0, t1, 0.1 + 0.8 * r()), s = inset + 1 + r() * Math.min(6, depth - 2), [x, z] = XZ(t, s); veg.shrub({ x, y: yAt(x, z), z, r: 0.45 + r() * 0.45, h: 0.8 + r() * 0.8, seed: r() * 1e5 | 0, tint: C(0.85 + 0.25 * r(), 1, 0.8) }); }
    pads.push({ x0: X0, x1: X1, z0: Z0, z1: Z1, y: yAt, below: 0.4, bank: 0.7, id: p.id });
    // the plot itself is private: block it from the street (front face) without blocking the sidewalk
    const [fx0, fx1, fz0, fz1] = strip2(t0, t1, 0.02, street ? 0.6 : Math.max(0.6, inset + 0.3));
    cols.push(box2(fx0, fx1, fz0, fz1, Math.min(stY(t0), stY(t1)) - 1, lvMax + 3));
  }
  WEST.forEach((p, i) => { p.id = 'W' + (i + 1); }); EAST.forEach((p, i) => { p.id = 'E' + (i + 1); }); LANE.forEach((p, i) => { p.id = 'L' + (i + 1); });
  for (const p of WEST) plot(p, 'z', -4.8, -1, (x, z) => SW(z));
  for (const p of EAST) plot({ back: true, ...p }, 'z', 4.9, 1, (x, z) => SW(z));
  for (const p of LANE) plot(p, 'x', p.f, -1, (x, z) => laneY(x, z));

  // ═════════════════════════ station ════════════════════════════════════════
  const stn = buildStation(ctx, K, B, laneY);
  for (const g of stn.walk) { g.userData = { surface: 'concrete' }; walk.push(g); }
  cols.push(...stn.cols);
  pads.push({ x0: -242, x1: -148, z0: -4.65, z1: -1.5, y: 0.2, below: 0.6, margin: 0.5 });

  // ═════════════════════════ terrain + backdrop ═════════════════════════════
  const TR = makeTerrain(ctx, K, pads);
  { const yS = TR.natural(-80, -305); pads.push({ x0: -155, x1: -2, z0: -336, z1: -258, y: yS, below: 0.05, bank: 0.5 }); }
  TR.buildMesh(B);
  TR.buildBluffWalls(B);
  TR.school(B, bld);
  const backdrop = TR.scatter();

  veg.flush(B);
  const merged = B.build();
  root.add(merged, backdrop);

  // walkables (invisible helpers)
  const hidden = new THREE.MeshBasicNodeMaterial({ visible: false });
  const addWalk = (g, tag) => { const m = new THREE.Mesh(g, hidden); m.visible = false; m.userData.surface = g.userData?.surface || tag; m.name = 'north-walk'; root.add(m); ctx.addWalkable(m); };
  {
    const zs = rows(-2.15, -240, 2, 4);
    addWalk(grid(zs.length - 1, 1, (i, j) => [j ? 3.0 : -3.0, R(zs[i]), zs[i]], UPV), 'asphalt');
    addWalk(grid(zs.length - 1, 1, (i, j) => [j ? -3.0 : -4.8, SW(zs[i]), zs[i]], UPV), 'concrete');
    addWalk(grid(zs.length - 1, 1, (i, j) => [j ? 4.9 : 3.0, SW(zs[i]), zs[i]], UPV), 'concrete');
  }
  for (const g of walk) addWalk(g, 'asphalt');
  for (const c of cols) ctx.addCollider(c);


  if (ctx.params?.get?.('ndbg') || (typeof location !== 'undefined' && location.search.includes('ndbg'))) {
    const rows = [];
    root.traverse((o) => { if (!o.isMesh || !o.geometry) return; const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
      const pa = g.attributes.position.array; let nan = false; for (let i = 0; i < pa.length; i++) if (!Number.isFinite(pa[i])) { nan = true; break; }
      rows.push([Math.round(n), (o.material?.name || '?') + (o.isInstancedMesh ? ' [inst ' + o.count + ']' : '') + (o.castShadow ? ' cast' : '') + (nan ? ' NaN!' : '')]); });
    const sd = ctx.sunDir; let line = '', nLit = 0; const blk = [];
    for (let z0 = -3; z0 >= -240; z0 -= 1) {
      let lit = true, who = '';
      for (let s = 0.5; s < 600 && lit; s += 0.6) {
        const x = sd.x * s, y = R(z0) + 0.05 + sd.y * s, z = z0 + sd.z * s;
        if (z > -2.45) break;
        if (TR.heightAt(x, z) > y) { lit = false; const pl = pads.find((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1); who = 'g' + (pl?.id || (pl ? 'pad' : 'terrain')) + '@' + x.toFixed(0); break; }
        for (const o of occ) if (x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 && y < (typeof o.top === 'function' ? o.top(x, z) : o.top)) { lit = false; who = o.id + '@' + x.toFixed(0); break; }
      }
      line += lit ? '-' : '#'; if (lit) nLit++;
      if (z0 % 2 === 0) blk.push(z0 + ':' + (lit ? 'LIT' : who));
      if (z0 % 10 === 0) line += '|';
    }
    console.warn('[north] road sun z-3..-240 (| every 10 m, - lit): ' + line + '  lit ' + nLit + '/238');
    console.warn('[north] blockers ' + blk.join(' '));
    rows.sort((a, b) => b[0] - a[0]); console.warn('[north] tris ' + rows.reduce((s, r) => s + r[0], 0) + ' :: ' + rows.slice(0, 40).map((r) => r[1] + '=' + r[0]).join(' | '));
  }
  root.userData.buildMs = Math.round(performance.now() - T0);
  console.log('[north] built in', root.userData.buildMs, 'ms; pieces', B.n);
  return { root, heightAt: TR.heightAt };
}
