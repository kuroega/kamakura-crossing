// ─────────────────────────────────────────────────────────────────────────────
//  Canonical layout of 鎌倉高校前1号踏切 (Kamakura-Kōkō-mae Crossing No.1)
//  Every module MUST place things using these numbers / functions so that the
//  pieces built by different people line up.
//
//  Units: metres.  +Y up.
//  +X = east  (along the Enoden track toward Shichirigahama / Kamakura)
//  −X = west  (toward Kamakura-Kōkō-mae station (≈170 m) / Koshigoe / Enoshima)
//  +Z = south (toward Route 134, the beach and Sagami Bay)
//  −Z = north (up the slope toward Kamakura High School)
//  Origin: centre of the level crossing. y = 0 is the rail-top / crossing surface
//  (≈ 10 m above mean sea level in reality).
//
//  Looking down the slope (camera facing +Z): east (+X) is on the LEFT,
//  west (−X) is on the RIGHT. The sun and Enoshima are ahead-right.
// ─────────────────────────────────────────────────────────────────────────────

export const SEA_LEVEL = -10.0;           // mean sea level (y)
export const EYE_HEIGHT = 1.56;           // camera height above ground when walking

// ── Enoden single track (along X) ───────────────────────────────────────────
export const TRACK = {
  z: 0,                    // track centreline
  gauge: 1.067,            // rail gauge (inner faces)
  railTopY: 0.0,           // top of rail
  railHeight: 0.14,        // 40 kg N rail
  sleeperTopY: -0.155,     // top of sleepers == top of ballast bed
  sleeperLength: 2.0, sleeperWidth: 0.22, sleeperDepth: 0.16, sleeperSpacing: 0.6,
  ballastTopHalfWidth: 1.35,   // flat top of ballast: z ∈ [−1.35, 1.35]
  ballastToeHalfWidth: 2.05,   // ballast shoulder meets ground at y = −0.45
  ballastToeY: -0.45,
  xMin: -800, xMax: 800,       // modelled length of the line (detail near the crossing, simplified far away)
  catenaryPoleZ: -2.75,        // catenary poles stand on the NORTH side
  contactWireY: 5.0,           // trolley (contact) wire height above rail top
  messengerWireY: 5.9,         // messenger wire height
  station: { xMin: -222, xMax: -150, platformZ0: -4.6, platformZ1: -1.55, platformY: 0.95 } // platform on NORTH side
};

// ── The level crossing itself ───────────────────────────────────────────────
export const CROSSING = {
  x0: -5.2, x1: 5.2,       // paved crossing width along X (carriageway + sidewalks)
  z0: -2.15, z1: 2.15,     // crossing panels between these z (rail at z = ±gauge/2)
  // Warning devices (警報機 + 遮断機) — Japanese left-hand traffic: device on the
  // LEFT of each approach. NE corner for down-slope (southbound) traffic,
  // SW corner for traffic coming up from Route 134.
  deviceNE: { x: 4.15, z: -3.05, facing: 'north' },   // faces drivers coming down the slope (looks toward −Z)
  deviceSW: { x: -4.15, z: 3.05, facing: 'south' },   // faces drivers coming from Route 134 (looks toward +Z)
  armLength: 7.2,          // barrier arm length (lowered arm spans the carriageway)
  crosswalkZ: [-6.4, -3.4],// zebra crosswalk across the slope road just north of the track
  stopLineZ: -7.0          // stop line for southbound traffic
};

// ── The slope road (坂道), running north (−Z) from the crossing ──────────────
export const SLOPE = {
  carriage: [-3.0, 3.0],         // x range of the carriageway (6.0 m, no centre line)
  westSidewalk: [-4.8, -3.0],    // x range, raised by curbHeight (right side when looking at the sea)
  eastSidewalk: [3.0, 4.9],      // x range, raised by curbHeight (left side when looking at the sea)
  curbHeight: 0.15,
  zStart: -2.15,                 // meets the crossing
  zEnd: -240                     // modelled extent up the hill
};

/** Height (y) of the slope road surface at z (z ≤ CROSSING.z0). ~10 % grade, gentle near the crossing. */
export function slopeY(z) {
  const d = -z;                           // distance north of the track centreline
  if (d <= 2.15) return 0;
  if (d <= 9) return 0.03 * (d - 2.15);
  const y9 = 0.03 * (9 - 2.15);
  if (d <= 20) { const t = d - 9; return y9 + 0.03 * t + 0.07 * t * t / 22; }
  const y20 = y9 + 0.03 * 11 + 0.07 * 121 / 22;
  if (d <= 165) return y20 + 0.10 * (d - 20);
  const y165 = y20 + 0.10 * 145;
  return y165 + 0.07 * (d - 165);
}

// ── Route 134 (国道134号) along X, south of the track ────────────────────────
export const R134 = {
  y: -0.22,                       // carriageway surface
  northStrip: [2.15, 3.4],        // z range: narrow strip/sidewalk between track fence and road (y = R134.y + 0.15)
  carriage: [3.4, 12.0],          // z range: 2 lanes + shoulders
  laneEastboundZ: 5.75,           // north lane centre: traffic heading +X (Japan drives on the left)
  laneWestboundZ: 9.65,           // south lane centre: traffic heading −X
  centerLineZ: 7.7,               // yellow centre line
  southSidewalk: [12.0, 14.6],    // z range, raised 0.15 (sea-side sidewalk)
  parapet: [14.6, 14.9],          // low concrete parapet, top at R134.y + 0.15 + 0.8
  parapetHeight: 0.8,
  xMin: -1100, xMax: 1100
};

// ── Seawall, beach and sea bed ──────────────────────────────────────────────
export const SHORE = {
  seawallTopZ: 14.9,              // top edge (behind the parapet)
  seawallFootZ: 19.2,             // foot of the battered/stepped seawall
  beachTopY: -6.9,                // sand level at the foot of the seawall (≈3.1 m ASL)
  waterlineZ: 40.5,               // mean waterline (where sand meets SEA_LEVEL)
  stairsX: [6.4, 8.6]             // concrete stairs from the sea-side sidewalk down to the beach
};

/** Sand / sea-bed height at z (valid for z ≥ SHORE.seawallFootZ). */
export function beachY(z) {
  const z0 = SHORE.seawallFootZ, z1 = SHORE.waterlineZ;
  if (z <= z0) return SHORE.beachTopY;
  if (z <= z1) { const t = (z - z0) / (z1 - z0); return SHORE.beachTopY + (SEA_LEVEL - SHORE.beachTopY) * (t * (0.85 + 0.15 * t)); }
  // under water: shelving sea bed
  const d = z - z1;
  return SEA_LEVEL - 0.08 * d - 6 * (1 - Math.exp(-d / 180));
}

/**
 * Approximate walkable ground height for (x, z) on public ground
 * (slope road + sidewalks, crossing, Route 134 + sidewalks, beach).
 * Buildings / private plots are not described here.
 */
export function groundY(x, z) {
  if (z < CROSSING.z0) {                         // slope side
    let y = slopeY(z);
    if (x < SLOPE.carriage[0] || x > SLOPE.carriage[1]) y += SLOPE.curbHeight;
    return y;
  }
  if (z <= CROSSING.z1) return 0;                // crossing deck
  if (z < R134.carriage[0]) return R134.y + 0.15;
  if (z <= R134.carriage[1]) return R134.y;
  if (z <= R134.parapet[1]) return R134.y + 0.15;
  if (z < SHORE.seawallFootZ) {                  // seawall face (not walkable except the stairs)
    const t = (z - R134.parapet[1]) / (SHORE.seawallFootZ - R134.parapet[1]);
    return (R134.y + 0.15) * (1 - t) + SHORE.beachTopY * t;
  }
  return beachY(z);
}

// ── Sun / sky (golden hour, mid-December, ~16:05 JST) ────────────────────────
// Real bearing: sun azimuth ≈ 236°, elevation ≈ 6.5°. World +Z ≙ bearing 185°.
// → the sun is ~51° to the RIGHT (−X side) of the down-slope view direction.
export const SUN = { azimuthFromPlusZ: 51, elevation: 6.5 };   // degrees
export function sunDirection(target = { x: 0, y: 0, z: 0 }, az = SUN.azimuthFromPlusZ, el = SUN.elevation) {
  const a = az * Math.PI / 180, e = el * Math.PI / 180;
  target.x = -Math.sin(a) * Math.cos(e);
  target.y = Math.sin(e);
  target.z = Math.cos(a) * Math.cos(e);
  return target; // unit vector pointing FROM the scene TOWARD the sun
}

// ── Distant geography (real bearings/distances converted to world space) ─────
//   bearing b (deg, clockwise from north) → world dir = (−sin(b−185°), 0, cos(b−185°))
export function bearingToWorld(bearingDeg, dist) {
  const a = (bearingDeg - 185) * Math.PI / 180;
  return { x: -Math.sin(a) * dist, z: Math.cos(a) * dist };
}
export const GEO = {
  enoshima: { ...bearingToWorld(246, 2150), height: 60, towerHeight: 60 },   // ≈ (−1880, 1042)
  katasePier: bearingToWorld(263, 1890),          // mainland end of Benten bridge
  koshigoeCape: { ...bearingToWorld(266, 1290), height: 32 }, // 小動岬
  inamuragasaki: { ...bearingToWorld(97, 2490), height: 40 },
  fuji: { bearing: 278, dist: 75000, height: 3776 },
  izu: { bearingFrom: 212, bearingTo: 248, dist: 52000, height: 900 },
  hakone: { bearingFrom: 262, bearingTo: 292, dist: 52000, height: 1200 },
  oshima: { bearing: 190, dist: 75000, height: 758 }
};

// ── Camera presets (viewpoints) ─────────────────────────────────────────────
export const VIEWS = {
  slope:    { pos: [-0.6, null, -46], yaw: 8,   pitch: -4.5, label: '坂の上（定番アングル）' },
  crossing: { pos: [2.6, null, -5.2], yaw: 28,  pitch: -1,   label: '踏切の至近距離' },
  seaside:  { pos: [-3.0, null, 13.3], yaw: 72, pitch: -2,   label: '国道134号 海側歩道' },
  beach:    { pos: [-20.0, null, 33.0], yaw: 58, pitch: 1.5, label: '七里ヶ浜の砂浜（江ノ島方向）' },
  track:    { pos: [-30.0, null, -3.6], yaw: 95, pitch: -2,  label: '線路沿い（駅方向）' }
};
// yaw: degrees, 0 = looking toward +Z (the sea), positive = turning right (toward −X / west).
