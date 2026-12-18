// ─────────────────────────────────────────────────────────────────────────────
//  Far geography in real coordinates (E, N km from the crossing):
//  one global land-height function (Sagami-bay coastline, Izu spine, Hakone
//  caldera + central cones, Ashigara–Tanzawa, Ōiso/Soga hills, Kamakura hills,
//  Miura ridge) sampled by viewer-centred polar meshes; Mt. Fuji and Izu-Ōshima
//  as radial meshes. Everything beyond 16 km is pulled in to 16–24 km with the
//  angular size preserved and the Earth-curvature drop applied (see mesh.js).
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { Geo, polarMesh, farPlace, tauExtra, bearingDir, polySigned, makePoly, clamp, lerp, smooth, mixc, SEA, EYE, CB, SB } from './mesh.js';

// coastline, land on the LEFT (Irōzaki → Izu east coast → Odawara → Shonan → Kamakura → Miura)
const COAST = [
  [-59.7, -78.5], [-55.5, -74.8], [-50.2, -69.6], [-46.8, -65.6], [-45.0, -63.5], [-42.0, -59.6], [-40.2, -56.8], [-38.0, -53.5],
  [-36.2, -50.0], [-35.5, -47.5], [-34.6, -43.5], [-35.6, -40.2], [-36.4, -37.9], [-37.8, -33.5], [-37.6, -30.0], [-38.3, -26.0],
  [-38.6, -22.5], [-38.0, -21.0], [-35.9, -17.9], [-34.4, -16.9], [-32.9, -16.9], [-33.6, -14.8], [-33.4, -12.0], [-32.0, -8.6],
  [-31.16, -6.85], [-29.5, -5.6], [-27.49, -4.11], [-25.0, -2.9], [-22.92, -1.88], [-20.0, -1.0], [-17.49, -0.43], [-15.0, 0.35],
  [-12.97, 0.91], [-10.8, 1.0], [-8.84, 1.01], [-7.0, 1.1], [-5.28, 1.12], [-4.5, 0.85], [-3.9, 0.45], [-3.3, 0.18], [-2.8, -0.05],
  [-2.4, -0.17], [-2.03, -0.29], [-1.78, -0.28], [-1.62, -0.17], [-1.5, -0.06], [-1.1, 0.056], [0.0, -0.04], [1.09, -0.14],
  [1.94, -0.21], [2.29, -0.26], [2.46, -0.42], [2.75, -0.28], [3.0, -0.15], [3.4, 0.05], [3.6, 0.22], [4.1, 0.3], [4.5, 0.28],
  [5.0, 0.12], [5.4, -0.15], [5.75, -0.65], [5.9, -1.05], [6.3, -1.45], [6.6, -1.75], [6.9, -2.6], [7.1, -3.6], [7.45, -4.6],
  [8.0, -6.2], [8.5, -8.0], [9.2, -10.4], [9.7, -12.6], [10.1, -14.6], [10.6, -16.8], [10.9, -18.6], [11.2, -19.6], [12.2, -19.9],
  [13.5, -19.5], [14.5, -18.5], [16.5, -16.0]
].flat();
// ridges: [E, N, crest height m, half-width km]
const IZU = [[-57, -75, 380, 5], [-52.5, -64, 620, 6.5], [-50, -56, 950, 7], [-47.5, -51, 1250, 7], [-45.3, -49.4, 1406, 7.5],
  [-43.3, -49.1, 1299, 6], [-41.6, -46.6, 1197, 6], [-41.4, -41.5, 820, 6], [-40.6, -34.5, 610, 6], [-41.6, -29.5, 690, 6],
  [-43.6, -24.8, 798, 6], [-42.0, -19.2, 770, 5.5], [-41.2, -14.6, 960, 5]];
const IZU_W = [[-54, -48, 1000, 7], [-58, -40, 900, 7], [-59, -30, 820, 7], [-55, -20, 700, 7], [-49, -15, 620, 6]];
const RIM = [[-44.9, -1.7, 1212], [-43.0, -2.6, 1050], [-41.6, -3.4, 1100], [-40.6, -4.2, 1169], [-39.6, -7.0, 924], [-38.7, -8.6, 420],
  [-39.5, -10.5, 834], [-40.8, -12.6, 993], [-41.2, -13.8, 1011], [-42.3, -14.1, 1004], [-45.0, -13.4, 980], [-47.5, -11.5, 1102],
  [-47.6, -8.6, 1050], [-46.6, -6.3, 1156], [-46.0, -3.5, 1000], [-44.9, -1.7, 1212]];
const CONES = [[-43.45, -8.17, 1438, 2.6], [-43.4, -9.1, 1356, 2.2], [-44.2, -7.8, 1409, 1.5], [-42.0, -10.5, 1099, 1.4],
  [-44.9, -1.7, 1212, 1.8], [-40.6, -4.2, 1169, 2.0], [-42.4, 3.3, 870, 2.4], [-24.6, 14.9, 1252, 2.6], [-33.0, 18.3, 1673, 3.0],
  [-36.8, 16.2, 1601, 3.0], [-30.9, 15.9, 1491, 2.4], [-45.3, -49.4, 1406, 3.0], [-41.6, -46.6, 1197, 2.2]];
const ASH = [[-44.9, -1.7, 1100, 3], [-44.6, 2.0, 760, 3], [-42.4, 3.3, 850, 2.6], [-40.5, 6.0, 880, 3], [-38.5, 9.5, 1050, 3.5],
  [-36.8, 16.2, 1550, 4], [-33.0, 18.3, 1620, 4], [-30.8, 16.8, 1500, 3.5], [-30.9, 15.9, 1450, 3.5], [-28.0, 15.0, 1180, 3],
  [-24.6, 14.9, 1200, 3], [-21.0, 14.0, 600, 3], [-17.5, 12.5, 280, 2.5]];
const FOOT = [[-29.6, -1.8, 300, 2.2], [-29.0, 2.0, 320, 2.2], [-25.5, 4.5, 260, 2.0], [-16.9, 1.25, 170, 1.5], [-15.2, 1.6, 150, 1.3]];
const MIURA = [[2.6, 1.4, 90, 0.8], [4.5, 1.6, 130, 1.2], [6.5, 0.6, 160, 1.5], [8.8, -0.8, 208, 1.8], [9.8, -4.5, 190, 2.0],
  [11.3, -7.8, 241, 2.0], [12.5, -11.2, 204, 2.0], [11.8, -15.5, 80, 1.5], [11.5, -19.0, 40, 1.0]];
const HC = [-43.2, -8.0];
const rimPoly = makePoly(RIM.flatMap((p) => [p[0], p[1]]));

const prof = (u) => (u >= 1 ? 0 : Math.pow(1 - u, 1.5) * (1 + 0.5 * u));
function ridgeMax(list, E, N, wMul = 1, hMul = 1) {
  let best = 0;
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1], vx = b[0] - a[0], vy = b[1] - a[1];
    const t = clamp(((E - a[0]) * vx + (N - a[1]) * vy) / (vx * vx + vy * vy), 0, 1);
    const w = (a[3] + (b[3] - a[3]) * t) * wMul, dx = E - a[0] - t * vx, dy = N - a[1] - t * vy;
    if (Math.abs(dx) > w || Math.abs(dy) > w) continue;
    const d = Math.hypot(dx, dy); if (d >= w) continue;
    const v = (a[2] + (b[2] - a[2]) * t) * hMul * prof(d / w);
    if (v > best) best = v;
  }
  return best;
}
function rimH(E, N, w, hMul) {
  let best = 0;
  for (let i = 0; i < RIM.length - 1; i++) {
    const a = RIM[i], b = RIM[i + 1], vx = b[0] - a[0], vy = b[1] - a[1];
    const t = clamp(((E - a[0]) * vx + (N - a[1]) * vy) / (vx * vx + vy * vy), 0, 1);
    const d = Math.hypot(E - a[0] - t * vx, N - a[1] - t * vy);
    if (d >= w) continue;
    const v = (a[2] + (b[2] - a[2]) * t) * hMul * prof(d / w);
    if (v > best) best = v;
  }
  return best;
}

/** global land surface: heights in metres ASL for real (E, N) in km (sea → negative) */
export function makeLand(Nz) {
  function local(E, N) {               // Kamakura / Koshigoe hills, Fujisawa terraces near the viewer
    const d = Math.hypot(E, N); if (d > 9) return 0;
    const kam = smooth(-2.7, -1.1, E) * smooth(0.05, 0.9, N + 0.1 * E);
    const fuj = (1 - smooth(-2.7, -1.1, E)) * smooth(0.7, 2.6, N);
    const h = kam * (42 + 80 * Nz.ridged(E * 1.35 + 1.7, N * 1.35 + 4.2, 4)) + fuj * (20 + 16 * Nz.fbm(E * 0.9, N * 0.9, 3));
    return h * (1 - smooth(6, 9, d));
  }
  function landH(E, N) {
    const s = polySigned(COAST, E, N);
    if (s < -0.03) return Math.max(-60, -4 - 90 * (-s));
    const wx = E + 0.8 * Nz.fbm(E * 0.19 + 3.1, N * 0.19, 3), wy = N + 0.8 * Nz.fbm(E * 0.19, N * 0.19 - 5.3, 3);
    let m = Math.max(ridgeMax(IZU, wx, wy), ridgeMax(IZU_W, wx, wy), ridgeMax(ASH, wx, wy), ridgeMax(FOOT, wx, wy), ridgeMax(MIURA, wx, wy));
    if (Math.abs(wx - HC[0]) < 16 && Math.abs(wy - HC[1]) < 16) {
      m = Math.max(m, rimH(wx, wy, 2.3, 1), rimH(wx, wy, 10, 0.6));
      if (rimPoly.inside(wx, wy)) m = Math.max(m, 690 + 60 * Nz.fbm(E * 0.7, N * 0.7, 2));
    }
    if (m > 0) {
      const R = Nz.ridged(E * 0.42 + 7.3, N * 0.42 - 2.1, 5);
      m *= 0.8 + 0.34 * R;
      m -= m * 0.08 * (1 - Nz.ridged(E * 1.3 - 4, N * 1.3 + 9, 3));     // gullies
    }
    for (const c of CONES) {
      const d = Math.hypot(E - c[0], N - c[1]);
      if (d < c[3]) m = Math.max(m, c[2] * Math.pow(1 - d / c[3], 1.25) * (0.96 + 0.04 * Nz.n2(E * 3, N * 3)) + 0 * d);
    }
    const plain = 4 + 22 * smooth(0.15, 4, s) + 8 * Nz.fbm(E * 0.5, N * 0.5, 3) + local(E, N);
    const h = Math.max(plain, m) * smooth(-0.03, 0.22, s);
    return h - 2 * (1 - smooth(-0.03, 0.05, s));
  }
  const worldY = (x, z) => SEA + landH((x * CB - z * SB) / 1000, (-x * SB - z * CB) / 1000);
  function color(h, ny, x, z) {
    const n = Nz.fbm(x * 0.0011, z * 0.0011, 2);
    if (h < 0.6) return [0.07, 0.064, 0.055, 0.55];
    const forest = mixc([0.028, 0.038, 0.022, 0.95], [0.042, 0.046, 0.027, 0.95], 0.5 + 0.5 * n);
    const town = mixc([0.1, 0.095, 0.088, 0.85], [0.055, 0.062, 0.042, 0.9], 0.5 + 0.5 * Nz.n2(x * 0.004, z * 0.004));
    let c = mixc(town, forest, smooth(28, 95, h + 40 * n));
    c = mixc(c, [0.06, 0.05, 0.037, 0.95], smooth(520, 900, h + 120 * n) * 0.8);
    c = mixc(c, [0.085, 0.073, 0.058, 0.95], smooth(1050, 1450, h + 100 * n));
    return mixc(c, [0.075, 0.068, 0.06, 0.9], smooth(0.82, 0.55, ny) * 0.6);
  }
  return { landH, worldY, color };
}

// ── generic far grid (rings × angles, closed in angle) in real world coordinates ──
function farGrid(g, X, Z, H, NA, NR, color) {
  const idx = new Int32Array(NA * NR), o = {};
  for (let k = 0; k < NR; k++) for (let j = 0; j < NA; j++) {
    const q = k * NA + j, jp = k * NA + (j + 1) % NA, jm = k * NA + (j + NA - 1) % NA;
    const kp = Math.min(NR - 1, k + 1) * NA + j, km = Math.max(0, k - 1) * NA + j;
    const ax = X[jp] - X[jm], ay = H[jp] - H[jm], az = Z[jp] - Z[jm];
    const bx = X[kp] - X[km], by = H[kp] - H[km], bz = Z[kp] - Z[km];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (k === 0) { nx = 0; ny = 1; nz = 0; }
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1;
    farPlace(X[q], Z[q], H[q], o);
    idx[q] = g.v(o.x, o.y, o.z, nx / l, ny / l, nz / l, color(H[q], ny / l, X[q], Z[q], k, j), 0, tauExtra(o));
  }
  const i0 = g.I.length;
  for (let k = 0; k < NR - 1; k++) for (let j = 0; j < NA; j++) {
    const a = idx[k * NA + j], b = idx[k * NA + (j + 1) % NA], c = idx[(k + 1) * NA + (j + 1) % NA], d = idx[(k + 1) * NA + j];
    g.tri(a, b, c); g.tri(a, c, d);
  }
  // orient upward using a triangle near the outer ring (non-degenerate)
  const I = g.I, P = g.P, t = I.length - NA * 6;
  const ux = P[3 * I[t + 1]] - P[3 * I[t]], uz = P[3 * I[t + 1] + 2] - P[3 * I[t] + 2];
  const vx = P[3 * I[t + 2]] - P[3 * I[t]], vz = P[3 * I[t + 2] + 2] - P[3 * I[t] + 2];
  if (uz * vx - ux * vz < 0) for (let i = i0; i < I.length; i += 3) { const s = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = s; }
}

function fuji(g, Nz, F) {
  const [dx, dz] = bearingDir(F.bearing), cx = EYE.x + dx * F.dist, cz = EYE.z + dz * F.dist;
  const P = [[0, F.height - 150], [0.3, F.height - 40], [0.42, F.height - 8], [0.58, F.height - 70], [1.0, 3480], [1.6, 3150], [2.4, 2780],
    [3.5, 2380], [5, 1950], [7, 1520], [9.5, 1100], [12.5, 760], [16, 480], [20, 260], [25, 100], [32, 0], [36, -60]];
  const hp = (r) => { for (let i = 1; i < P.length; i++) if (r <= P[i][0]) { const t = (r - P[i - 1][0]) / (P[i][0] - P[i - 1][0]); return lerp(P[i - 1][1], P[i][1], t); } return -60; };
  const RAD = [0, 0.18, 0.3, 0.38, 0.45, 0.55, 0.7, 0.88, 1.1, 1.38, 1.7, 2.05, 2.45, 2.9, 3.4, 4.0, 4.7, 5.5, 6.4, 7.5, 8.8, 10.3, 12, 14, 16.5, 19.5, 23, 27, 32, 36];
  const NA = 144, NR = RAD.length, X = new Float64Array(NA * NR), Z = new Float64Array(NA * NR), H = new Float64Array(NA * NR), S = new Float32Array(NA * NR);
  const hoei = -Math.PI / 4;                       // SE flank (azimuth 135°) — left shoulder seen from Shonan
  for (let k = 0; k < NR; k++) for (let j = 0; j < NA; j++) {
    const th = j / NA * Math.PI * 2, r = RAD[k], q = k * NA + j;
    let dth = th - hoei; dth = Math.atan2(Math.sin(dth), Math.cos(dth));
    let h = hp(r) * (1 + 0.035 * Math.cos(th - 0.6) * smooth(1, 4, r));
    h += 22 * Nz.fbm(Math.cos(th) * 3, Math.sin(th) * 3 + r * 4, 2) * (1 - smooth(0.5, 1.2, r));
    h += 190 * Math.exp(-(((r - 2.95) / 0.95) ** 2) - (dth / 0.33) ** 2) - 130 * Math.exp(-(((r - 2.3) / 0.42) ** 2) - (dth / 0.2) ** 2);
    const gul = Math.pow(Math.max(0, Math.sin(th * 23 + 2.2 * Nz.fbm(Math.cos(th) * 2, Math.sin(th) * 2, 2))), 3);
    h -= 30 * gul * smooth(0.7, 2.6, r) * (1 - smooth(6, 11, r));
    h += 25 * Nz.fbm(Math.cos(th) * r * 0.6, Math.sin(th) * r * 0.6, 3) * smooth(2, 8, r);
    const e = r * 1000 * Math.cos(th), n = r * 1000 * Math.sin(th);
    X[q] = cx + e * CB - n * SB; Z[q] = cz - e * SB - n * CB; H[q] = h;
    S[q] = 2300 + 230 * Nz.fbm(Math.cos(th) * 1.7 + 5, Math.sin(th) * 1.7, 3) - 420 * gul - 120 * Math.cos(th - Math.PI / 2);
  }
  const rock = [0.034, 0.03, 0.028, 0.9], snow = [0.6, 0.62, 0.66, 0.45], low = [0.024, 0.03, 0.02, 0.95];
  farGrid(g, X, Z, H, NA, NR, (h, ny, x, z, k, j) => {
    const sn = smooth(-25, 35, h - S[k * NA + j]);
    return mixc(mixc(low, rock, smooth(1300, 1900, h)), snow, sn * smooth(0.25, 0.5, ny));
  });
}

function oshima(g, Nz, F) {
  const [dx, dz] = bearingDir(F.bearing), cx = EYE.x + dx * F.dist, cz = EYE.z + dz * F.dist;
  const NA = 72, RR = [0, 0.08, 0.16, 0.26, 0.38, 0.5, 0.62, 0.74, 0.84, 0.92, 0.97, 1.0, 1.04, 1.12], NR = RR.length;
  const X = new Float64Array(NA * NR), Z = new Float64Array(NA * NR), H = new Float64Array(NA * NR);
  for (let k = 0; k < NR; k++) for (let j = 0; j < NA; j++) {
    const th = j / NA * Math.PI * 2, u = RR[k], q = k * NA + j;
    const rr = u * (1 + 0.06 * Nz.fbm(Math.cos(th) * 2, Math.sin(th) * 2, 2));
    const e = 4600 * rr * Math.cos(th), n = 7300 * rr * Math.sin(th);
    let h = u <= 1 ? 620 * Math.pow(1 - u * u, 0.75) : -40 * (u - 1) / 0.12;
    h += 140 * Math.exp(-((e - 300) ** 2 + (n + 400) ** 2) / (1500 * 1500)) - 30 * Math.exp(-((e - 300) ** 2 + (n + 400) ** 2) / (900 * 900));
    h += 18 * Nz.fbm(e * 0.0012, n * 0.0012, 3) * (u < 1 ? 1 : 0);
    X[q] = cx + e * CB - n * SB; Z[q] = cz - e * SB - n * CB; H[q] = h;
  }
  farGrid(g, X, Z, H, NA, NR, (h, ny) => (h < 60 ? [0.05, 0.05, 0.045, 0.9] : mixc([0.035, 0.042, 0.028, 0.95], [0.07, 0.06, 0.05, 0.9], smooth(560, 700, h))));
}

// ── near-region rectangles (handled by coast.js) — polar meshes start where a ray leaves them ──
export const RECTS = [[-3000, -560, -1100, 600], [-1100, -560, 1100, 2], [1100, -560, 3400, 420], [-3000, -3600, 3400, -560]];
function exitDist(b) {
  const [dx, dz] = bearingDir(b); let last = 0;
  for (let d = 10; d < 7000; d += 10) {
    const x = EYE.x + dx * d, z = EYE.z + dz * d;
    for (const r of RECTS) if (x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) { last = d; break; }
  }
  return last;
}
function geomRows(segs) {          // [[d0, d1, n], …] → distances
  const out = [];
  for (const [d0, d1, n] of segs) for (let k = 0; k < n; k++) out.push(d0 * Math.pow(d1 / d0, k / n));
  out.push(segs[segs.length - 1][1]);
  return out;
}

export function buildRanges(ctx, M, Nz, land) {
  const { cfg } = ctx;
  const group = new THREE.Group(); group.name = 'distant:ranges';
  const g = new Geo();
  const h = (x, z) => land.landH((x * CB - z * SB) / 1000, (-x * SB - z * CB) / 1000);
  const col = (hh, ny, x, z) => land.color(hh, ny, x, z);
  // west: Shonan coast → Ōiso → Hakone/Ashigara → Tanzawa, Izu spine to the SW
  polarMesh(g, {
    b0: 203, b1: 328, nb: 420, K: 90,
    rows: (b) => { const d0 = Math.max(2700, exitDist(b)); return geomRows([[d0, 16000, 26], [16000, 58000, 56], [58000, 100000, 8]]); },
    h, color: col, skipBelow: -20
  });
  // east: Kamakura → Zushi/Hayama → Miura ridge
  polarMesh(g, {
    b0: 56, b1: 166, nb: 330, K: 44,
    rows: (b) => { const d0 = Math.max(3000, exitDist(b)); return geomRows([[d0, 26000, 44]]); },
    h, color: col, skipBelow: -20
  });
  const nTer = g.tris;
  // northern hill field (Kamakura / Fujisawa hills behind the coastal towns), 50 m grid
  {
    const o = {}, x0 = -3000, z0 = -3600, st = 50, nx = 129, nz = 62, idx = new Int32Array(nx * nz);
    const Hs = new Float64Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) Hs[j * nx + i] = h(x0 + i * st, Math.min(-560, z0 + j * st));
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * st, z = Math.min(-560, z0 + j * st), q = j * nx + i;
      const gx = (Hs[j * nx + Math.min(nx - 1, i + 1)] - Hs[j * nx + Math.max(0, i - 1)]) / (2 * st);
      const gz = (Hs[Math.min(nz - 1, j + 1) * nx + i] - Hs[Math.max(0, j - 1) * nx + i]) / (2 * st);
      const l = Math.hypot(gx, 1, gz);
      farPlace(x, z, Hs[q], o);
      idx[q] = g.v(o.x, o.y, o.z, -gx / l, 1 / l, -gz / l, col(Hs[q], 1 / l, x, z), 0, tauExtra(o));
    }
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = idx[j * nx + i], b = idx[j * nx + i + 1], c = idx[(j + 1) * nx + i + 1], d = idx[(j + 1) * nx + i];
      g.tri(a, d, c); g.tri(a, c, b);
    }
  }
  const nNorth = g.tris - nTer;
  const gF = new Geo();
  fuji(gF, Nz, cfg.GEO.fuji);
  oshima(gF, Nz, cfg.GEO.oshima);
  for (const m of [g.toMesh(M.far, 'ranges:terrain', false), gF.toMesh(M.far, 'ranges:fuji-oshima', false)]) if (m) { m.frustumCulled = false; group.add(m); }

  // calm water where the sea module does not reach (north of z = 26): Shonan bay W of Kugenuma, Yuigahama bay
  const sea = new Geo();
  const quad = (x0, z0, x1, z1) => sea.face([[x0, SEA - 0.05, z0], [x1, SEA - 0.05, z0], [x1, SEA - 0.05, z1], [x0, SEA - 0.05, z1]], [0, 0, 0, 0.2], 0, [0, 1, 0]);
  quad(-11800, -950, -3150, 26); quad(2560, -820, 5800, 26);
  const seaMesh = sea.toMesh(M.sea, 'ranges:bay-water', false);
  if (seaMesh) group.add(seaMesh);
  return { group, tris: g.tris + gF.tris + sea.tris, info: { terrain: nTer, north: nNorth, fujiOshima: gF.tris } };
}
