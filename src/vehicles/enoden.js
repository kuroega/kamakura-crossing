// ─────────────────────────────────────────────────────────────────────────────
//  Enoden-style retro train: two 2-car articulated units coupled (4 cars, 50.7 m)
//  cream / green livery, grey roof with AC units, single-arm pantographs, lit
//  interior with passengers, headlights + SpotLight, tail lights, LED destination.
//
//  export build(ctx) → { root, update(dt,t), getState(), crossingDemand() }
//
//  Car bodies are ONE geometry set (cab at +x) instanced 4× (2 of them rotated
//  180°), so the whole train costs ~10 draw calls.  All car materials are mapped
//  in car-local space (positionGeometry) — safe on the moving train.
//
//  Timetable: endless, alternating eastbound / westbound runs on the single
//  track, each stopping at the station (centre x = −186, dwell 20 s).  Because
//  the line is single-track, runs are spaced so that two opposing trains are
//  never visible at once inside the window |x| < trainwin (default 300 m);
//  outside it trains are hidden (that is where they "pass" each other).
//  URL params: train=east|west (single run), tx=<x> (static train centred at x),
//  headway=<s> (min spawn interval, default 70), trainwin=<m>, dwell=<s>.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { GeoBuilder, emitGrid, roundRect, triangulate2D, addMapped, addLoft, M, cylAB, roundBox, canvasTex, clamp, lerp, smooth, D2R } from './vkit.js';

const {
  positionGeometry, attribute, mix, color, float, vec2, vec3, smoothstep, step, abs, max, exp, fwidth,
  mx_fractal_noise_float, mx_noise_float, texture, uniform, instanceIndex, varying, uv, pow, dot, normalView, positionViewDirection
} = TSL;

// ── car-local dimensions (cab at +x) ─────────────────────────────────────────
const XE = -6.125, XJ = 5.525, XT = 6.125;          // articulation face, cab-front joint, nose tip
const YB = 1.0, YF = 1.10, YWB = 2.06, YWT = 2.92, YST = 3.38, YC = 3.62;
const YWS_T = 2.95;                                 // windshield top
const NEXP = 5;                                     // superellipse exponent of the cab plan shape
const CAR_L = XT - XE, ART_GAP = 0.40, CPL_GAP = 0.90;
const TRAIN_L = 2 * (2 * CAR_L + ART_GAP) + CPL_GAP, HALF_T = TRAIN_L / 2;   // 50.7 m
const C1 = HALF_T - XT, C2 = C1 - CAR_L - ART_GAP;
const CARS = [{ cx: C1, rot: 0 }, { cx: C2, rot: Math.PI }, { cx: -C2, rot: 0 }, { cx: -C1, rot: Math.PI }];
const BOG_CAB = XT - 2.3;                           // cab-end bogie centre (car-local)
const BOGIES = [C1 + BOG_CAB, C1 + XE - ART_GAP / 2, C2 - BOG_CAB, -(C2 - BOG_CAB), -(C1 + XE - ART_GAP / 2), -(C1 + BOG_CAB)];
const WHEEL_R = 0.43, WHEELBASE = 1.8;
const PANTO_X = -2.2;                               // car-local x of the pantograph (cars 1 & 3)

// openings (car-local x, y)
const WINS = [
  { x0: 4.75, x1: 5.28, y0: 2.10, y1: YWT, r: 0.07, sash: false },
  { x0: 3.40, x1: 4.45, y0: YWB, y1: YWT, r: 0.085, sash: true },
  { x0: 0.65, x1: 1.70, y0: YWB, y1: YWT, r: 0.085, sash: true },
  { x0: -0.62, x1: 0.43, y0: YWB, y1: YWT, r: 0.085, sash: true },
  { x0: -1.89, x1: -0.84, y0: YWB, y1: YWT, r: 0.085, sash: true },
  { x0: -3.16, x1: -2.11, y0: YWB, y1: YWT, r: 0.085, sash: true },
  { x0: -5.80, x1: -4.86, y0: YWB, y1: YWT, r: 0.085, sash: true }
];
const DOORS = [[2.00, 3.10], [-4.56, -3.46]];
for (const [a, b] of DOORS) WINS.push({ x0: a + 0.17, x1: b - 0.17, y0: 2.10, y1: 2.86, r: 0.07, sash: false, door: true });

// ── body section ─────────────────────────────────────────────────────────────
function halfW(y) {
  if (y <= YB) return 1.17;
  if (y < 1.9) return 1.17 + 0.055 * Math.sin((y - YB) / 0.9 * Math.PI / 2);
  const t = (Math.min(y, YST) - 1.9) / 1.48; return 1.225 - 0.03 * t * t;
}
const dHalfW = (y) => (halfW(y + 1e-3) - halfW(y - 1e-3)) / 2e-3;
// roof profile, right half: side top → crown  (shoulder r=0.1 then an arc R=4.453)
const ROOF_R = [];
for (let k = 0; k <= 5; k++) { const a = 75 * k / 5 * D2R; ROOF_R.push({ z: 1.095 + 0.1 * Math.cos(a), y: YST + 0.1 * Math.sin(a), nz: Math.cos(a), ny: Math.sin(a) }); }
{ const R = 4.453, yc = YC - R, f0 = Math.asin(1.1209 / R); for (let k = 1; k <= 8; k++) { const f = f0 * (1 - k / 8); ROOF_R.push({ z: R * Math.sin(f), y: yc + R * Math.cos(f), nz: Math.sin(f), ny: Math.cos(f) }); } }
const ROOF_FULL = [...ROOF_R.map((p) => ({ z: -p.z, y: p.y, nz: -p.nz, ny: p.ny })), ...ROOF_R.slice(0, -1).reverse()];
function roofHalfW(y) {
  if (y <= YST) return ROOF_R[0].z;
  for (let i = 0; i < ROOF_R.length - 1; i++) { const a = ROOF_R[i], b = ROOF_R[i + 1]; if (y <= b.y) return lerp(a.z, b.z, (y - a.y) / (b.y - a.y)); }
  return 0;
}
function frontDepth(y) {
  if (y < 1.3) return 0.56 + 0.04 * smooth((y - YB) / 0.3);
  if (y < YWB) return 0.60;
  if (y < YWS_T) return 0.60 - 0.13 * (y - YWB) / (YWS_T - YWB);
  if (y < YST) return 0.47 - 0.07 * (y - YWS_T) / (YST - YWS_T);
  const t = clamp((y - YST) / (YC - YST), 0, 1); return 0.40 * Math.sqrt(Math.max(0, 1 - t * t));
}
function frontPt(th, y, out) {
  const w = y <= YST ? halfW(y) : roofHalfW(y), D = frontDepth(y);
  const s = Math.sin(th), c = Math.cos(th);
  return out.set(XJ + D * Math.pow(Math.max(0, c), 2 / NEXP), y, w * Math.sign(s) * Math.pow(Math.abs(s), 2 / NEXP));
}
const zhToTh = (zh) => Math.sign(zh) * Math.asin(Math.min(1, Math.pow(Math.abs(zh), NEXP / 2)));
const _f0 = new THREE.Vector3(), _f1 = new THREE.Vector3();
function frontFrame(th, y) {
  const p = frontPt(th, y, new THREE.Vector3());
  frontPt(th + 1e-4, y, _f1); frontPt(th - 1e-4, y, _f0); const tu = new THREE.Vector3().subVectors(_f1, _f0).normalize();
  frontPt(th, y + 1e-4, _f1); frontPt(th, y - 1e-4, _f0); const tv = new THREE.Vector3().subVectors(_f1, _f0).normalize();
  const n = new THREE.Vector3().crossVectors(tu, tv).normalize();
  if (n.dot(new THREE.Vector3(p.x - (XJ - 1), 0, p.z)) < 0) n.negate();
  return { p, n, tu, tv };
}
const sideMap = (s, inset = 0) => (x, y) => {
  const w = halfW(y) - inset;
  return { p: new THREE.Vector3(x, y, s * w), n: new THREE.Vector3(0, -dHalfW(y), s).normalize() };
};
const frontHint = (p, out) => out.set(p.x - (XJ - 1.0), (p.y - 2.2) * 0.6, p.z);
const TH_W = zhToTh(0.84);
const THETAS = [-90, -88.5, -86, -82, -77, -71, -64, -56, -48, -TH_W / D2R, -33, -26, -19, -12.5, -6, 0, 6, 12.5, 19, 26, 33, TH_W / D2R, 48, 56, 64, 71, 77, 82, 86, 88.5, 90].map((d) => d * D2R);
const FRONT_YS = [1.0, 1.08, 1.18, 1.3, 1.45, 1.62, 1.8, 1.94, 1.98, YWB, 2.24, 2.42, 2.6, 2.78, YWS_T, 3.03, 3.10, 3.2, 3.29, YST, 3.43, 3.48, 3.52, 3.555, 3.585, 3.605, YC];

// ── colours ──────────────────────────────────────────────────────────────────
const COL = {
  cream: 0xe2d8bb, green: 0x2c684a, gold: 0xa8823c, roof: 0x8f908b, ac: 0xb2b3ae, grime: 0x3d352c,
  rubber: 0x141515, darkSteel: 0x26282a, chrome: 0xd8d8d4, alu: 0xa9aba8, seat: 0x3f6238, wall: 0xc9bfa7,
  ceiling: 0xe9e6dc, floor: 0x5f5a53, lamp: [1.0, 0.92, 0.78]
};

export async function build(ctx) {
  const { cfg, params } = ctx;
  const P = params || new URLSearchParams();
  const t0build = performance.now();
  const root = new THREE.Group(); root.name = 'vehicles/enoden';

  // ───────────────────────────── geometry builders ─────────────────────────
  const shell = new GeoBuilder({});                       // livery paint (car-local TSL colours)
  const glass = new GeoBuilder({});
  const det = new GeoBuilder({ color: 3, pbr: 4 });       // rubber / steel / chrome / underfloor
  const inn = new GeoBuilder({ color: 3, pbr: 4 });       // interior (+ emissive)
  const dec = new GeoBuilder({ uv: 2 });                  // car numbers (atlas)
  const dst = new GeoBuilder({ uv: 2 });                  // destination display
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const box = (b, w, h, d, m) => b.add(new THREE.BoxGeometry(w, h, d), m);

  // side panels with openings
  const XS = new Set([XE, XJ]);
  for (const w of WINS) { XS.add(w.x0); XS.add(w.x1); }
  for (const [a, b] of DOORS) { XS.add(a); XS.add(b); }
  const xs = [...XS].sort((a, b) => a - b);
  const ysSide = [YB, 1.12, 1.3, 1.5, 1.7, 1.86, 1.94, 1.98, YWB, 2.10, 2.5, 2.86, YWT, 3.0, 3.10, 3.2, 3.3, YST];
  const inOpening = (x, y) => WINS.some((w) => x > w.x0 && x < w.x1 && y > w.y0 && y < w.y1);
  for (const s of [-1, 1]) {
    emitGrid((x, y, o) => o.set(x, y, s * halfW(y)), xs, ysSide, (i, j, x, y) => (inOpening(x, y) ? null : shell), (p, o) => o.set(0, 0.1, s));
    // interior lining with the same openings
    const ysIn = [YF, 1.3, 1.5, 1.7, 1.86, 1.98, YWB, 2.10, 2.5, 2.86, YWT, 3.0, 3.06];
    const xsIn = xs.map((x) => Math.max(x, XE + 0.065));
    inn.mat(COL.wall, 0.7, 0, 0, 0.05);
    emitGrid((x, y, o) => o.set(x, y, s * (halfW(y) - 0.055)), xsIn, ysIn, (i, j, x, y) => (inOpening(x, y) ? null : inn), (p, o) => o.set(0, 0, -s));
  }
  // window units: corner fillets (paint), rubber gasket, recessed glass, sash bar, reveals
  for (const s of [-1, 1]) {
    const mo = sideMap(s, 0), mg = sideMap(s, 0.025), mi = sideMap(s, 0.055);
    for (const w of WINS) {
      const rr = roundRect(w.x0, w.x1, w.y0, w.y1, w.r, 5);
      const g = 0.028;
      const ri = roundRect(w.x0 + g, w.x1 - g, w.y0 + g, w.y1 - g, Math.max(0.02, w.r - g), 5);
      // fillets: fan from each rectangle corner to its arc
      const corners = [[w.x1, w.y0], [w.x1, w.y1], [w.x0, w.y1], [w.x0, w.y0]];
      for (let c = 0; c < 4; c++) {
        const C = mo(...corners[c]);
        for (let k = 0; k < 5; k++) { const A = mo(...rr[c * 6 + k]), B = mo(...rr[c * 6 + k + 1]); shell.tri(C.p, A.p, B.p, C.n, A.n, B.n); }
      }
      det.mat(COL.rubber, 0.55, 0, 0, 0.1);
      addMapped(det, triangulate2D(rr, [ri]), mo);
      addLoft(det, ri, ri, mo, mg);                       // gasket reveal down to the glass
      addMapped(glass, triangulate2D(ri), mg);
      if (w.sash) { det.mat(COL.alu, 0.35, 1, 0, 0); const ys = w.y0 + 0.62 * (w.y1 - w.y0); const q = sideMap(s, 0.012); addMapped(det, triangulate2D([[w.x0 + g, ys - 0.016], [w.x1 - g, ys - 0.016], [w.x1 - g, ys + 0.016], [w.x0 + g, ys + 0.016]]), q); }
      // reveal between the outer skin and the lining
      inn.mat(COL.wall, 0.7, 0, 0, 0.03);
      const rect = [[w.x0, w.y0], [w.x1, w.y0], [w.x1, w.y1], [w.x0, w.y1]];
      addLoft(inn, rect, rect, mo, mi);
    }
  }
  // roof (shoulder + arc), extruded from the articulation end to the cab joint
  {
    const xr = [XE, XJ];
    for (let k = 0; k < ROOF_FULL.length - 1; k++) {
      const a = ROOF_FULL[k], b = ROOF_FULL[k + 1];
      shell.quad(V(xr[0], a.y, a.z), V(xr[1], a.y, a.z), V(xr[1], b.y, b.z), V(xr[0], b.y, b.z),
        V(0, a.ny, a.nz), V(0, a.ny, a.nz), V(0, b.ny, b.nz), V(0, b.ny, b.nz));
    }
    // rain gutters
    for (const s of [-1, 1]) shell.add(new THREE.BoxGeometry(XJ - XE, 0.035, 0.03), M((XE + XJ) / 2, YST + 0.005, s * (halfW(YST) + 0.012)));
  }
  // cab front (superellipse plan, raked windshield, domed cap)
  const wsHole = (th, y) => Math.abs(th) < TH_W && y > YWB && y < YWS_T;
  emitGrid((th, y, o) => frontPt(th, y, o), THETAS, FRONT_YS, (i, j, th, y) => (wsHole(th, y) ? null : shell), (p, o) => frontHint(p, o));
  // inner cab lining (keeps the corners opaque from inside)
  {
    const ysIn = FRONT_YS.filter((y) => y >= YF && y <= 3.15).concat([3.15]);
    inn.mat(0x6f6e69, 0.8, 0, 0, 0.04);
    emitGrid((th, y, o) => { const f = frontFrame(th, y); return o.copy(f.p).addScaledVector(f.n, -0.05); }, THETAS, [YF, ...ysIn.filter((y) => y > YF)],
      (i, j, th, y) => (wsHole(th, y) ? null : inn), (p, o) => frontHint(p, o).negate());
  }
  // windshield glass + black pillars / border
  {
    const ths = [];
    for (let k = 0; k <= 12; k++) ths.push(-TH_W + 2 * TH_W * k / 12);
    emitGrid((th, y, o) => { const f = frontFrame(th, y); return o.copy(f.p).addScaledVector(f.n, -0.012); }, ths, [YWB, 2.36, 2.66, YWS_T], () => glass, (p, o) => frontHint(p, o));
    det.mat(0x0c0c0c, 0.45, 0, 0, 0);
    const inset = (th, y, o) => { const f = frontFrame(th, y); return o.copy(f.p).addScaledVector(f.n, -0.005); };
    const strips = [[zhToTh(0.43), zhToTh(0.48)], [-zhToTh(0.48), -zhToTh(0.43)], [zhToTh(0.795), TH_W], [-TH_W, -zhToTh(0.795)]];
    for (const [a, b] of strips) emitGrid(inset, [a, b], [YWB, 2.5, YWS_T], () => det, (p, o) => frontHint(p, o));
    emitGrid(inset, ths, [YWB, YWB + 0.04], () => det, (p, o) => frontHint(p, o));
    emitGrid(inset, ths, [YWS_T - 0.045, YWS_T], () => det, (p, o) => frontHint(p, o));
    // destination display housing + face (inside, top of the centre pane)
    const thD = zhToTh(0.32);
    emitGrid((th, y, o) => { const f = frontFrame(th, y); return o.copy(f.p).addScaledVector(f.n, -0.07); }, [-thD * 1.25, thD * 1.25], [2.70, 2.93], () => det, (p, o) => frontHint(p, o));
    const dspTh = []; for (let k = 0; k <= 6; k++) dspTh.push(-thD + 2 * thD * k / 6);
    emitGrid((th, y, o) => { const f = frontFrame(th, y); return o.copy(f.p).addScaledVector(f.n, -0.062); }, dspTh, [2.745, 2.905], () => dst, (p, o) => frontHint(p, o),
      (th, y) => [1 - (th + thD) / (2 * thD), (y - 2.745) / 0.16]);
    // wipers (parked along the bottom of the centre pane)
    det.mat(0x101010, 0.5, 0.2, 0, 0);
    for (const zc of [-0.08, 0.5]) {
      const f = frontFrame(zhToTh(zc / 1.2), YWB + 0.06);
      const m = new THREE.Matrix4().makeBasis(f.tu, f.tv, f.n).setPosition(f.p.clone().addScaledVector(f.n, 0.012).addScaledVector(f.tu, -0.24));
      det.add(new THREE.BoxGeometry(0.52, 0.018, 0.012), m);
      det.add(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 8).rotateX(Math.PI / 2), new THREE.Matrix4().makeBasis(f.tu, f.tv, f.n).setPosition(f.p.clone().addScaledVector(f.n, 0.012).addScaledVector(f.tu, 0.02)));
    }
  }
  // lower-front furniture: headlight bezels (unlit lenses), number, skirt, anti-climber, horn
  const lampSpots = [];   // car-local {p, n, r, kind} for the lit overlays
  {
    for (const sz of [-1, 1]) {
      const f = frontFrame(zhToTh(sz * 0.585), 1.37);
      const basis = new THREE.Matrix4().makeBasis(f.tu, f.tv, f.n);
      const at = (u, v, d) => f.p.clone().addScaledVector(f.tu, u).addScaledVector(f.tv, v).addScaledVector(f.n, d);
      det.mat(COL.chrome, 0.18, 1, 0, 0);
      det.add(roundBox(0.42, 0.20, 0.05, 0.04), basis.clone().setPosition(at(0, 0, 0.005)));
      det.mat(0x1a1a1a, 0.4, 0, 0, 0);
      det.add(roundBox(0.38, 0.165, 0.02, 0.03), basis.clone().setPosition(at(0, 0, 0.022)));
      // inner = headlamp (towards the centre), outer = tail lamp
      const uH = -sz * 0.07 * Math.sign(f.tu.z || 1) * Math.sign(sz), uT = -uH * 1.9;
      const dirIn = f.tu.z * sz < 0 ? 1 : -1;        // +tu points to smaller |z| when dirIn = 1
      const hu = dirIn * 0.075, tu = -dirIn * 0.115;
      det.mat(0xe8e4d8, 0.08, 0.3, 0, 0);
      det.add(new THREE.CylinderGeometry(0.072, 0.075, 0.03, 20).rotateX(Math.PI / 2), basis.clone().setPosition(at(hu, 0, 0.03)));
      det.mat(0x4a0a06, 0.15, 0, 0, 0);
      det.add(new THREE.CylinderGeometry(0.042, 0.044, 0.03, 16).rotateX(Math.PI / 2), basis.clone().setPosition(at(tu, 0, 0.03)));
      lampSpots.push({ p: at(hu, 0, 0.047), n: f.n.clone(), tu: f.tu.clone(), tv: f.tv.clone(), r: 0.07, kind: 'head' });
      lampSpots.push({ p: at(tu, 0, 0.047), n: f.n.clone(), tu: f.tu.clone(), tv: f.tv.clone(), r: 0.04, kind: 'tail' });
      void uH; void uT;
    }
    // front number plate decal
    {
      const f = frontFrame(0, 1.60), w = 0.40, h = 0.12;
      const c = f.p.clone().addScaledVector(f.n, 0.003);
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => c.clone().addScaledVector(f.tu, a * w / 2).addScaledVector(f.tv, b * h / 2));
      // u increases toward −z (viewer's right when looking at the cab)
      const uvs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [f.tu.z > 0 ? (1 - a) / 2 : (a + 1) / 2, (b + 1) / 2]);
      dec.tri(q[0], q[1], q[2], f.n, f.n, f.n, uvs[0], uvs[1], uvs[2]); dec.tri(q[0], q[2], q[3], f.n, f.n, f.n, uvs[0], uvs[2], uvs[3]);
    }
    // skirt plates (follow the front outline below the body)
    det.mat(0x5d6062, 0.55, 0.3, 0, 0.12);
    const skirtF = (th, y, o) => { frontPt(th, y, o); const D = frontDepth(1.0); o.x = XJ + (o.x - XJ) * (1 - 0.09 / D); return o; };
    for (const sg of [-1, 1]) {
      const a = zhToTh(sg * 0.2), b = zhToTh(sg * 0.93), ths = [];
      for (let k = 0; k <= 6; k++) ths.push(a + (b - a) * k / 6);
      emitGrid(skirtF, ths, [0.42, 0.7, 1.0], () => det, (p, o) => o.set(1, 0, p.z * 0.6));
    }
    det.mat(0x1b1b1b, 0.6, 0.2, 0, 0.1);
    box(det, 0.16, 0.11, 2.0, M(XT - 0.14, 0.96, 0));
    det.add(new THREE.CylinderGeometry(0.05, 0.025, 0.22, 10).rotateZ(Math.PI / 2), M(XT - 0.25, 0.84, 0.42));
  }
  // articulation end wall (paint) + interior end wall + underside plate
  {
    const cont = [];
    for (let y = YB; y < YST - 1e-6; y += 0.4) cont.push([-halfW(y), y]);
    for (const p of ROOF_FULL) cont.push([p.z, p.y]);
    for (let y = YST; y > YB + 1e-6; y -= 0.4) cont.push([halfW(y), y]);
    cont.push([halfW(YB), YB]);
    const gang = roundRect(-0.45, 0.45, 1.12, 2.98, 0.12, 4).reverse();
    addMapped(shell, triangulate2D(cont, [gang]), (z, y) => ({ p: V(XE, y, z), n: V(-1, 0, 0) }));
    // interior end wall
    const contIn = cont.filter(([, y]) => y <= 3.2).map(([z, y]) => [z * 0.95, Math.max(y, YF)]);
    contIn.push([halfW(3.2) * 0.9, 3.22], [-halfW(3.2) * 0.9, 3.22]);
    const ci = [[-1.14, YF], [1.14, YF], [1.14, 3.06], [0.88, 3.22], [-0.88, 3.22], [-1.14, 3.06]];
    inn.mat(COL.wall, 0.7, 0, 0, 0.04);
    addMapped(inn, triangulate2D(ci, [gang]), (z, y) => ({ p: V(XE + 0.065, y, z), n: V(1, 0, 0) }));
    addLoft(inn, gang, gang, (z, y) => ({ p: V(XE, y, z), n: V(0, 0, 0) }), (z, y) => ({ p: V(XE + 0.065, y, z), n: V(0, 0, 0) }), true,
      (a, b) => { const dz = b[0] - a[0], dy = b[1] - a[1]; return V(0, -dz, dy).normalize(); });
    // underside
    const und = [[XE, -halfW(YB)], [XJ, -halfW(YB)]];
    for (const th of THETAS) { const p = frontPt(th, YB, V(0, 0, 0)); und.push([p.x, p.z]); }
    und.push([XE, halfW(YB)]);
    det.mat(0x202122, 0.85, 0, 0, 0.1);
    addMapped(det, triangulate2D(und.filter((p, i, arr) => i === 0 || Math.hypot(p[0] - arr[i - 1][0], p[1] - arr[i - 1][1]) > 1e-4)), (x, z) => ({ p: V(x, YB, z), n: V(0, -1, 0) }));
  }
  // roof equipment: big AC unit, small ventilator, resistor box, conduits, arrester
  {
    const ac = roundBox(2.6, 1.6, 0.36, 0.16, 3).rotateX(-Math.PI / 2);
    shell.add(ac, M(1.3, YC - 0.03, 0));
    shell.add(roundBox(0.95, 1.1, 0.24, 0.12, 3).rotateX(-Math.PI / 2), M(3.95, YC - 0.03, 0));
    shell.add(roundBox(1.4, 1.2, 0.18, 0.06, 2).rotateX(-Math.PI / 2), M(-4.95, YC - 0.03, 0));
    det.mat(0x2a2b2b, 0.7, 0.4, 0, 0.15);
    for (const s of [-1, 1]) {                          // AC side grilles (slats)
      for (let k = 0; k < 7; k++) box(det, 2.1, 0.022, 0.02, M(1.3, YC + 0.09 + k * 0.035, s * 0.805));
      for (let k = 0; k < 4; k++) box(det, 0.7, 0.02, 0.02, M(3.95, YC + 0.06 + k * 0.035, s * 0.555));
    }
    det.mat(0x1d1e1e, 0.6, 0.3, 0, 0.1);
    for (const xx of [0.65, 1.95]) {                     // AC top fans
      det.add(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 20), M(xx, YC + 0.335, 0));
      det.mat(0x6d6f6e, 0.5, 0.6, 0, 0);
      box(det, 0.66, 0.012, 0.03, M(xx, YC + 0.348, 0)); box(det, 0.03, 0.012, 0.66, M(xx, YC + 0.348, 0));
      det.mat(0x1d1e1e, 0.6, 0.3, 0, 0.1);
    }
    det.mat(0x55585a, 0.5, 0.7, 0, 0.1);
    for (const s of [-1, 1]) cylAB(det, V(-3.4, YC + 0.035, s * 0.3), V(-0.05, YC + 0.035, s * 0.3), 0.018, 6);
    cylAB(det, V(-0.05, YC + 0.035, -0.3), V(-0.05, YC + 0.035, 0.3), 0.018, 6);
    det.mat(0x8e8a80, 0.35, 0, 0, 0);
    cylAB(det, V(-0.6, YC - 0.02, 0.55), V(-0.6, YC + 0.22, 0.55), 0.045, 8, 0.03);
    det.mat(0x3a3b3c, 0.6, 0.5, 0, 0.1);                 // roof walkway mats
    box(det, 1.2, 0.012, 0.42, M(-4.0, YC + 0.004, 0));
  }
  // underfloor: side sills, equipment cases, air tanks
  {
    det.mat(0x1f2021, 0.75, 0.2, 0, 0.18);
    for (const s of [-1, 1]) box(det, XJ - XE - 0.3, 0.12, 0.06, M((XE + XJ) / 2 - 0.1, YB - 0.05, s * 1.1));
    const cases = [[-4.75, -3.35, 0.50, -0.95, -0.15, 0x2b2c2d], [-3.1, -1.6, 0.56, 0.2, 1.0, 0x343533], [-1.35, 0.3, 0.46, -1.0, -0.1, 0x262728],
      [0.5, 2.25, 0.62, -0.35, 0.95, 0x2f3030], [-4.6, -3.7, 0.68, 0.35, 0.95, 0x3a3a38], [0.6, 1.6, 0.7, -0.98, -0.5, 0x3d3b37]];
    for (const [x0, x1, y0, z0, z1, c] of cases) {
      det.mat(c, 0.7, 0.25, 0, 0.2);
      det.add(roundBox(x1 - x0, YB - y0, z1 - z0, 0.03, 1), M((x0 + x1) / 2, (YB + y0) / 2, (z0 + z1) / 2));
      det.mat(0x1a1a1a, 0.8, 0.2, 0, 0.1);
      box(det, x1 - x0 - 0.1, 0.03, 0.015, M((x0 + x1) / 2, (YB + y0) / 2, (z1 > 0 ? z1 : z0) + Math.sign(z1 > 0 ? 1 : -1) * 0.008));
    }
    det.mat(0x30302e, 0.55, 0.4, 0, 0.15);
    for (const zz of [-0.55, 0.0]) cylAB(det, V(-1.4 + (zz ? 0 : 1.9), 0.74, zz + 0.62), V(0.4 + (zz ? 0 : 1.9), 0.74, zz + 0.62), 0.15, 12);
  }
  // cab side mirrors
  det.mat(0x151515, 0.45, 0.3, 0, 0);
  for (const s of [-1, 1]) {
    box(det, 0.05, 0.03, 0.09, M(5.33, 2.32, s * (halfW(2.32) + 0.04)));
    det.add(roundBox(0.06, 0.2, 0.13, 0.02), M(5.33, 2.36, s * (halfW(2.36) + 0.10)));
  }

  // door outlines (rubber edges) + side car numbers
  for (const s of [-1, 1]) {
    const mo = sideMap(s, -0.0015);
    det.mat(0x0b0b0b, 0.6, 0, 0, 0);
    for (const [x0, x1] of DOORS) {
      for (const xx of [x0, x1]) for (let k = 0; k < 16; k++) {     // follow the bulging bodyside
        const ya = 1.04 + 1.96 * k / 16, yb = 1.04 + 1.96 * (k + 1) / 16;
        addMapped(det, triangulate2D([[xx - 0.007, ya], [xx + 0.007, ya], [xx + 0.007, yb], [xx - 0.007, yb]]), mo);
      }
      addMapped(det, triangulate2D([[x0, 2.993], [x1, 2.993], [x1, 3.007], [x0, 3.007]]), mo);
      det.mat(0x8f918f, 0.4, 0.8, 0, 0.05);
      addMapped(det, triangulate2D([[x0 + 0.01, 1.035], [x1 - 0.01, 1.035], [x1 - 0.01, 1.085], [x0 + 0.01, 1.085]]), mo);
      det.mat(0x0b0b0b, 0.6, 0, 0, 0);
    }
    const md = sideMap(s, -0.002), xc = 5.0, yc = 1.55, w = 0.42, h = 0.125;
    const q = [[xc - w / 2, yc - h / 2], [xc + w / 2, yc - h / 2], [xc + w / 2, yc + h / 2], [xc - w / 2, yc + h / 2]];
    const uvs = q.map(([x, y]) => [s > 0 ? (x - (xc - w / 2)) / w : 1 - (x - (xc - w / 2)) / w, (y - (yc - h / 2)) / h]);
    const Q = q.map(([x, y]) => md(x, y));
    dec.tri(Q[0].p, Q[1].p, Q[2].p, Q[0].n, Q[1].n, Q[2].n, uvs[0], uvs[1], uvs[2]);
    dec.tri(Q[0].p, Q[2].p, Q[3].p, Q[0].n, Q[2].n, Q[3].n, uvs[0], uvs[2], uvs[3]);
  }

  // ── interior ───────────────────────────────────────────────────────────────
  const rnd = mulberry(1907);
  {
    // floor, ceiling + coves, light strips
    inn.mat(COL.floor, 0.65, 0, 0, 0.15);
    inn.quad(V(XE + 0.065, YF, -1.16), V(XT - 0.3, YF, -1.16), V(XT - 0.3, YF, 1.16), V(XE + 0.065, YF, 1.16), V(0, 1, 0), V(0, 1, 0), V(0, 1, 0), V(0, 1, 0));
    const xa = XE + 0.065, xb = 4.35;
    inn.mat(COL.ceiling, 0.8, 0, 0, 0.03);
    inn.quad(V(xa, 3.22, -0.88), V(xb, 3.22, -0.88), V(xb, 3.22, 0.88), V(xa, 3.22, 0.88), V(0, -1, 0), V(0, -1, 0), V(0, -1, 0), V(0, -1, 0));
    for (const s of [-1, 1]) {
      const nn = V(0, -0.85, -s * 0.52).normalize();
      inn.quad(V(xa, 3.06, s * 1.17), V(xb, 3.06, s * 1.17), V(xb, 3.22, s * 0.88), V(xa, 3.22, s * 0.88), nn, nn, nn, nn);
    }
    inn.mat(COL.lamp, 0.4, 0, 3.6, 0);
    for (const s of [-1, 1]) for (let x = xa + 0.25; x < xb - 1.0; x += 1.45) box(inn, 1.25, 0.03, 0.1, M(x + 0.62, 3.205, s * 0.42));
    // cab ceiling + partition with a dark window
    inn.mat(COL.ceiling, 0.8, 0, 0, 0.03);
    const cc = [[xb, -1.13], [XJ, -1.13]];
    for (const th of THETAS) { const p = frontPt(th, 3.15, V(0, 0, 0)); cc.push([p.x - 0.05, p.z * 0.96]); }
    cc.push([xb, 1.13]);
    addMapped(inn, triangulate2D(cc.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-4)), (x, z) => ({ p: V(x, 3.15, z), n: V(0, -1, 0) }));
    inn.mat(0xbdb6a6, 0.7, 0, 0, 0.04);
    const pw = [[-1.15, YF], [1.15, YF], [1.15, 3.1], [-1.15, 3.1]];
    const pwin = roundRect(-0.95, -0.25, 1.95, 2.85, 0.05, 3).reverse();
    const pdoor = [[0.05, YF], [0.75, YF], [0.75, 2.95], [0.05, 2.95]];
    for (const dir of [-1, 1]) addMapped(inn, triangulate2D(pw, [pwin]), (z, y) => ({ p: V(xb + dir * 0.01, y, z), n: V(-dir, 0, 0) }));
    inn.mat(0x8f8a80, 0.6, 0, 0, 0.04);
    addMapped(inn, triangulate2D(pdoor), (z, y) => ({ p: V(xb - 0.015, y, z), n: V(-1, 0, 0) }));
    inn.mat(0x161a1c, 0.1, 0, 0, 0);
    addMapped(inn, triangulate2D(pwin), (z, y) => ({ p: V(xb, y, z), n: V(-1, 0, 0) }));
    addMapped(inn, triangulate2D(pwin), (z, y) => ({ p: V(xb, y, z), n: V(1, 0, 0) }));
    // driver's desk + seat + controller
    inn.mat(0x3c3e40, 0.6, 0.1, 0, 0.06);
    inn.add(roundBox(0.55, 0.78, 1.7, 0.04), M(5.5, YF + 0.39, 0));
    inn.mat(0x2a2c2e, 0.5, 0.1, 0, 0.04);
    inn.add(new THREE.BoxGeometry(0.45, 0.06, 1.6), M(5.42, YF + 0.82, 0, 0, 0, 0.35));
    inn.mat(0x8a8d90, 0.3, 0.8, 0, 0);
    cylAB(inn, V(5.32, YF + 0.86, -0.45), V(5.26, YF + 1.02, -0.45), 0.015, 6);
    box(inn, 0.05, 0.03, 0.2, M(5.25, YF + 1.03, -0.45));
    inn.mat(0x2d3a44, 0.9, 0, 0, 0.05);
    inn.add(roundBox(0.45, 0.1, 0.45, 0.03), M(4.85, YF + 0.5, -0.5));
    inn.add(roundBox(0.08, 0.6, 0.45, 0.03), M(4.6, YF + 0.85, -0.5));
    cylAB(inn, V(4.85, YF, -0.5), V(4.85, YF + 0.45, -0.5), 0.035, 6);
    // longitudinal benches
    const benches = [[-3.36, 1.90], [XE + 0.12, -4.66], [3.20, 4.28]];
    for (const [x0, x1] of benches) for (const s of [-1, 1]) {
      const L = x1 - x0, xc = (x0 + x1) / 2, wz = halfW(1.5) - 0.06;
      inn.mat(COL.seat, 0.95, 0, 0, 0.12);
      inn.add(roundBox(L, 0.12, 0.47, 0.04), M(xc, 1.46, s * (wz - 0.25)));
      inn.add(roundBox(L, 0.5, 0.09, 0.035), M(xc, 1.79, s * (wz - 0.05), s * -0.12, 0, 0));
      inn.mat(0x4a4b4a, 0.6, 0.3, 0, 0.05);
      box(inn, L - 0.04, 0.29, 0.03, M(xc, YF + 0.15, s * (wz - 0.38)));
      inn.mat(0x9aa0a2, 0.3, 0.9, 0, 0);               // seat-end partitions (stanchion style)
      for (const xe of [x0, x1]) cylAB(inn, V(xe, 1.4, s * (wz - 0.5)), V(xe, 2.15, s * (wz - 0.02)), 0.014, 6);
    }
    // stanchions, grab rails, straps
    inn.mat(0xb7bcbf, 0.22, 1, 0, 0);
    for (const s of [-1, 1]) {
      for (const xx of [1.98, -3.42, 3.15, -4.62, -0.73]) cylAB(inn, V(xx, YF, s * 0.68), V(xx, 3.12, s * 0.68), 0.017, 8);
      cylAB(inn, V(XE + 0.1, 2.95, s * 0.66), V(4.3, 2.95, s * 0.66), 0.014, 6);
    }
    for (const s of [-1, 1]) for (let x = XE + 0.35; x < 4.2; x += 0.34) {
      if (DOORS.some(([a, b]) => x > a - 0.05 && x < b + 0.05)) continue;
      inn.mat(0xd8d6cf, 0.6, 0, 0, 0.02);
      box(inn, 0.024, 0.2, 0.006, M(x, 2.84, s * 0.66));
      inn.add(new THREE.TorusGeometry(0.052, 0.009, 4, 9), M(x, 2.69, s * 0.66));
    }
    // hanging (中吊り) posters & cove frame ads
    const adCols = [0xd94c3d, 0x2f6fb0, 0xf1c232, 0x3c9a5f, 0xe58fb2, 0x8e6bbd, 0xf08a24, 0x2bb0b5, 0xeeeeee];
    for (let x = -5.2; x < 4.0; x += 1.55) {
      if (DOORS.some(([a, b]) => x > a - 0.1 && x < b + 0.1)) continue;
      const c1 = adCols[(rnd() * adCols.length) | 0], c2 = adCols[(rnd() * adCols.length) | 0];
      inn.mat(0xf3f1ea, 0.8, 0, 0.15, 0);
      box(inn, 0.004, 0.5, 0.72, M(x, 2.93, 0));
      inn.mat(c1, 0.8, 0, 0.18, 0); box(inn, 0.006, 0.28, 0.62, M(x, 3.0, 0));
      inn.mat(c2, 0.8, 0, 0.18, 0); box(inn, 0.006, 0.12, 0.3, M(x, 2.78, 0.14));
    }
    for (const s of [-1, 1]) for (const w of WINS) {
      if (w.door || w.x1 > 4.5) continue;
      const c = adCols[(rnd() * adCols.length) | 0];
      const nn = V(0, -0.85, -s * 0.52).normalize();
      const m = new THREE.Matrix4().lookAt(V(0, 0, 0), nn.clone().negate(), V(0, 1, 0)).setPosition((w.x0 + w.x1) / 2, 3.135, s * 1.03);
      inn.mat(0xf2efe6, 0.8, 0, 0.12, 0); inn.add(new THREE.PlaneGeometry(0.62, 0.17), m);
      inn.mat(c, 0.8, 0, 0.14, 0); inn.add(new THREE.PlaneGeometry(0.5, 0.11), m.clone().multiply(M(0, 0, 0.004)));
    }
    // passengers
    const seats = [[-2.9, -1], [-2.2, -1], [-0.5, -1], [0.9, -1], [-1.6, 1], [-0.1, 1], [1.4, 1], [-5.5, 1], [3.7, -1], [-5.2, -1]];
    for (const [x, s] of seats) if (rnd() < 0.8) person(inn, rnd, { x: x + (rnd() - 0.5) * 0.2, z: s * 0.86, seated: true, face: -s });
    for (const [x, z] of [[-1.2, 0.35], [0.5, -0.3], [-4.0, 0.1], [2.55, -0.45]]) if (rnd() < 0.75) person(inn, rnd, { x, z, seated: false, face: rnd() < 0.5 ? 1 : -1 });
  }

  // ── train-level (non-instanced) parts: bogies, couplers, bellows, pantographs ─
  const tsd = new GeoBuilder({ color: 3, pbr: 4 });
  const lit = new GeoBuilder({ color: 3, pbr: 4 });
  for (const bx of BOGIES) bogie(tsd, bx);
  coupler(tsd, HALF_T, 1); coupler(tsd, -HALF_T, -1); coupler(tsd, 0, 0);
  for (const xa of [BOGIES[1], BOGIES[4]]) bellows(tsd, xa);
  for (const k of [0, 2]) pantograph(tsd, CARS[k].cx + PANTO_X);
  for (const k of [1, 3]) {                             // roof box on the non-pantograph cars
    const xx = CARS[k].cx - PANTO_X;
    tsd.mat(0x8b8c88, 0.55, 0.3, 0, 0.1);
    tsd.add(roundBox(1.7, 1.0, 0.22, 0.05, 2).rotateX(-Math.PI / 2), M(xx, YC - 0.03, 0));
    tsd.mat(0x252626, 0.7, 0.3, 0, 0.1);
    for (const s of [-1, 1]) box(tsd, 1.5, 0.1, 0.02, M(xx, YC + 0.08, s * 0.51));
  }
  // lit lamp overlays: headlights on the leading cab (+x), tail lights on the trailing cab (−x)
  for (const sp of lampSpots) {
    const head = sp.kind === 'head';
    const carIdx = head ? 0 : 3;
    const cm = new THREE.Matrix4().makeRotationY(CARS[carIdx].rot).setPosition(CARS[carIdx].cx, 0, 0);
    const basis = new THREE.Matrix4().makeBasis(sp.tu, sp.tv, sp.n).setPosition(sp.p);
    lit.mat(head ? [1.0, 0.9, 0.72] : [1.0, 0.05, 0.02], 1, 0, head ? 42 : 16, 0);
    lit.add(new THREE.CircleGeometry(sp.r * 0.97, 20), cm.clone().multiply(basis));
  }

  // ── wheelset geometry (instanced, rotating) ───────────────────────────────
  const whl = new GeoBuilder({ color: 3, pbr: 4 });
  wheelset(whl);

  // ───────────────────────────── materials ─────────────────────────────────
  const instId = varying(instanceIndex.toFloat(), 'vCarId');
  const matShell = shellMaterial(instId);
  const matDet = vcolMaterial(false);
  const matInn = vcolMaterial(true);
  const matGlass = glassMaterial();
  const matLit = new THREE.MeshBasicNodeMaterial();
  { const c = attribute('color', 'vec3'), p = attribute('pbr', 'vec4'); matLit.colorNode = c.mul(p.z); }
  const numberSet = uniform(0);
  const atlas = numberAtlas();
  const matDec = new THREE.MeshStandardNodeMaterial({ roughness: 0.4, metalness: 0.2 });
  {
    const row = varying(instanceIndex.toFloat().add(numberSet.mul(4)), 'vNumRow');
    const auv = vec2(uv().x, float(7).sub(row).add(uv().y).div(8));
    const tx = texture(atlas, auv);
    matDec.colorNode = tx.rgb; matDec.opacityNode = tx.a; matDec.alphaTest = 0.5;
  }
  const destTex = { east: destTexture('鎌倉', 'KAMAKURA'), west: destTexture('藤沢', 'FUJISAWA') };
  const destNode = texture(destTex.east);
  const matDst = new THREE.MeshBasicNodeMaterial();
  matDst.colorNode = destNode.rgb.mul(3.2);

  // ───────────────────────────── meshes ────────────────────────────────────
  const train = new THREE.Group(); train.name = 'enoden-train';
  root.add(train);
  const mkIM = (b, m, n, cast, recv, name) => {
    const g = b.build();
    const im = new THREE.InstancedMesh(g, m, n);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.castShadow = cast; im.receiveShadow = recv; im.name = name;
    train.add(im); return im;
  };
  const ims = [
    mkIM(shell, matShell, 4, true, true, 'car-shell'),
    mkIM(det, matDet, 4, true, true, 'car-detail'),
    mkIM(inn, matInn, 4, false, true, 'car-interior'),
    mkIM(dec, matDec, 4, false, true, 'car-numbers'),
    mkIM(dst, matDst, 4, false, false, 'car-dest'),
    mkIM(glass, matGlass, 4, false, false, 'car-glass')
  ];
  ims[5].renderOrder = 2;
  const wheelIM = (() => { const g = whl.build(); const im = new THREE.InstancedMesh(g, matDet, 12); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.castShadow = true; im.receiveShadow = true; im.name = 'wheelsets'; train.add(im); return im; })();
  const stat = new THREE.Group(); stat.matrixAutoUpdate = false; train.add(stat);
  { const m = new THREE.Mesh(tsd.build(), matDet); m.castShadow = true; m.receiveShadow = true; m.name = 'train-running-gear'; stat.add(m); }
  { const m = new THREE.Mesh(lit.build(), matLit); m.name = 'train-lamps'; stat.add(m); }
  const spot = new THREE.SpotLight(0xffe0b8, 55, 110, 0.36, 0.6, 1.6);
  spot.castShadow = false; spot.name = 'enoden-headlight';
  // The headlight stays in the scene and is switched by intensity: adding/removing a light (or toggling
  // its .visible) changes every material's lighting key in WebGPURenderer, so all shaders would rebuild
  // (a ~0.4 s hitch each time a train enters or leaves the section).
  const SPOT_ON = spot.intensity;
  root.add(spot, spot.target);

  // ───────────────────────────── timetable ─────────────────────────────────
  const num = (k, d) => (P.has(k) && P.get(k) !== '' && Number.isFinite(Number(P.get(k))) ? Number(P.get(k)) : d);
  const HEADWAY = num('headway', 70), DWELL = num('dwell', 20);
  const forced = P.get('train');
  const txMode = P.has('tx');
  const WIN = num('trainwin', forced || txMode ? 2000 : 300);
  const S_SPAWN = -820, S_END = 820 + TRAIN_L;
  const BRAKE_PEAK = 0.85, ACC_PEAK = 1.15, STOP_CX = (cfg?.TRACK?.station ? (cfg.TRACK.station.xMin + cfg.TRACK.station.xMax) / 2 : -186);
  function makeRun(dir, tStart, idx) {
    const v1 = (dir > 0 ? 30 : 32) / 3.6, v2 = (dir > 0 ? 30 : 32) / 3.6;
    const sStop = dir > 0 ? STOP_CX + HALF_T : -(STOP_CX - HALF_T);
    const Tb = v1 * Math.PI / (2 * BRAKE_PEAK), Ta = v2 * Math.PI / (2 * ACC_PEAK);
    const sB = sStop - v1 * Tb / 2, T1 = (sB - S_SPAWN) / v1;
    const tB = tStart + T1, tS = tB + Tb, tD = tS + DWELL, tA = tD + Ta;
    return { dir, idx, tStart, v1, v2, sStop, Tb, Ta, sB, tB, tS, tD, tA, sA: sStop + v2 * Ta / 2 };
  }
  function runAt(r, t) {
    if (t <= r.tB) return { s: S_SPAWN + r.v1 * (t - r.tStart), v: r.v1, a: 0 };
    if (t <= r.tS) { const u = t - r.tB, w = Math.PI / r.Tb; return { s: r.sB + r.v1 / 2 * (u + Math.sin(w * u) / w), v: r.v1 / 2 * (1 + Math.cos(w * u)), a: -r.v1 / 2 * w * Math.sin(w * u) }; }
    if (t <= r.tD) return { s: r.sStop, v: 0, a: 0 };
    if (t <= r.tA) { const u = t - r.tD, w = Math.PI / r.Ta; return { s: r.sStop + r.v2 / 2 * (u - Math.sin(w * u) / w), v: r.v2 / 2 * (1 - Math.cos(w * u)), a: r.v2 / 2 * w * Math.sin(w * u) }; }
    return { s: r.sA + r.v2 * (t - r.tA), v: r.v2, a: 0 };
  }
  function timeAtS(r, s) {
    if (s <= r.sB) return r.tStart + (s - S_SPAWN) / r.v1;
    if (s >= r.sA) return r.tA + (s - r.sA) / r.v2;
    let lo, hi;
    if (s < r.sStop) { lo = r.tB; hi = r.tS; } else if (s === r.sStop) return r.tS; else { lo = r.tD; hi = r.tA; }
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (runAt(r, m).s < s) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }
  const runs = [];
  const finish = (r) => { r.pIn = timeAtS(r, -WIN); r.pOut = timeAtS(r, WIN + TRAIN_L); r.tEnd = timeAtS(r, S_END); r.tHead0 = timeAtS(r, 0); r.tClear = timeAtS(r, TRAIN_L + 5); r.warnFrom = (r.sStop < 0 && r.tHead0 - 28 < r.tD) ? r.tD - 8 : r.tHead0 - 28; return r; };
  if (forced === 'east' || forced === 'west') {
    const dir = forced === 'east' ? 1 : -1;
    const probe = finish(makeRun(dir, 0, 0));
    const ts = dir > 0 ? 10 - (probe.tS - probe.tStart) : 40 - (probe.tHead0 - probe.tStart);
    runs.push(finish(makeRun(dir, ts, 0)));
    const r = runs[0];
    console.log(`[dev] enoden: single ${forced}bound run — station arrive ${r.tS.toFixed(1)}s, depart ${r.tD.toFixed(1)}s, head at crossing ${r.tHead0.toFixed(1)}s, tail clear ${r.tClear.toFixed(1)}s`);
  }
  function ensureRuns(t) {
    if (forced === 'east' || forced === 'west') return;
    while (!runs.length || runs[runs.length - 1].tStart < t + 300) {
      const k = runs.length, dir = k % 2 === 0 ? 1 : -1;
      let ts;
      if (k === 0) { const p = makeRun(dir, 0, 0); ts = -6 - (p.tS - p.tStart); }
      else {
        const prev = runs[k - 1], probe = finish(makeRun(dir, 0, k));
        ts = Math.max(prev.tStart + HEADWAY, prev.pOut + 2 - probe.pIn);
      }
      runs.push(finish(makeRun(dir, ts, k)));
    }
  }
  ensureRuns(0);

  // ───────────────────────────── per-frame ─────────────────────────────────
  const state = { visible: false, x: 0, headX: 0, tailX: 0, dir: 1, speed: 0, s: 0, run: null };
  let curT = 0;
  const tm = new THREE.Matrix4(), cm = new THREE.Matrix4(), tmp = new THREE.Matrix4(), tmp2 = new THREE.Matrix4();
  const ry = [new THREE.Matrix4().makeRotationY(0), new THREE.Matrix4().makeRotationY(Math.PI)];
  const v3 = new THREE.Vector3();
  let lastDir = 0, lastIdx = -1;
  function place(dir, cx, s, v, a) {
    state.visible = true; state.dir = dir; state.x = cx; state.speed = v; state.s = s;
    state.headX = cx + dir * HALF_T; state.tailX = cx - dir * HALF_T;
    tm.makeRotationY(dir > 0 ? 0 : Math.PI).setPosition(cx, 0, 0);
    const amp = 0.0017 * Math.min(1, v / 6), pitch = clamp(a, -1.6, 1.6) * 0.0011;
    for (let k = 0; k < 4; k++) {
      const roll = amp * (0.6 * Math.sin(0.31 * s + 1.7 * k) + 0.4 * Math.sin(0.83 * s + 0.9 * k));
      const bounce = 0.004 * Math.sin(1.9 * s + k) * Math.min(1, v / 6);
      cm.copy(tm).multiply(tmp.makeTranslation(CARS[k].cx, YB + bounce, 0))
        .multiply(tmp.makeRotationZ(pitch)).multiply(tmp.makeRotationX(roll))
        .multiply(tmp.makeTranslation(0, -YB, 0)).multiply(CARS[k].rot ? ry[1] : ry[0]);
      for (const im of ims) im.setMatrixAt(k, cm);
    }
    const ang = -s / WHEEL_R;
    let w = 0;
    for (const bx of BOGIES) for (const o of [-WHEELBASE / 2, WHEELBASE / 2]) {
      cm.copy(tm).multiply(tmp.makeTranslation(bx + o, WHEEL_R, 0)).multiply(tmp2.makeRotationZ(ang + bx * 3.1 + o));
      wheelIM.setMatrixAt(w++, cm);
    }
    for (const im of [...ims, wheelIM]) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); }
    stat.matrix.copy(tm); stat.matrixWorldNeedsUpdate = true;
    spot.position.set(HALF_T + 0.2, 1.37, 0).applyMatrix4(tm);
    spot.target.position.set(HALF_T + 45, 0.2, 0).applyMatrix4(tm);
    spot.target.updateMatrixWorld();
    if (dir !== lastDir) { destNode.value = dir > 0 ? destTex.east : destTex.west; lastDir = dir; }
  }
  function update(dt, t) {
    curT = t;
    if (txMode) {
      const dir = forced === 'west' ? -1 : 1;
      place(dir, num('tx', 0), 0, 0, 0);
      train.visible = true; spot.intensity = SPOT_ON;
      return;
    }
    ensureRuns(t);
    let r = null;
    for (let i = runs.length - 1; i >= 0; i--) { const q = runs[i]; if (t >= q.pIn && t <= Math.min(q.pOut, q.tEnd)) { r = q; break; } if (q.pOut < t - 400) break; }
    state.run = r;
    if (!r) { state.visible = false; train.visible = false; spot.intensity = 0; return; }
    const k = runAt(r, t);
    if (r.idx !== lastIdx) { numberSet.value = r.idx % 2; lastIdx = r.idx; }
    place(r.dir, r.dir * (k.s - HALF_T), k.s, k.v, k.a);
    train.visible = true; spot.intensity = SPOT_ON;
  }
  function crossingDemand() {
    if (txMode) {
      const warn = state.visible && Math.min(state.headX, state.tailX) < 8 && Math.max(state.headX, state.tailX) > -8;
      return { warn, dir: state.dir };
    }
    const t = curT;
    for (let i = runs.length - 1; i >= 0; i--) {
      const r = runs[i];
      if (t >= r.warnFrom && t <= r.tClear) return { warn: true, dir: r.dir };
      if (r.tClear < t - 200) break;
    }
    return { warn: false, dir: 0 };
  }
  function getState() {
    if (!state.visible) return { trains: [] };
    return { trains: [{ x: state.x, headX: state.headX, tailX: state.tailX, dir: state.dir, speed: state.speed, length: TRAIN_L }] };
  }
  update(0, 0);
  if (!forced && !txMode) {
    const nxt = runs.slice(0, 4).map((r) => `${r.dir > 0 ? 'E' : 'W'}@${r.tHead0.toFixed(0)}s`).join(' ');
    console.log(`[dev] enoden: built in ${Math.round(performance.now() - t0build)} ms; crossing passes ${nxt}`);
  }
  return { root, update, getState, crossingDemand, length: TRAIN_L };

  // ─────────────────────────── helper builders ─────────────────────────────
  function bogie(b, bx) {
    const fr = 0x232526;
    for (const s of [-1, 1]) {
      b.mat(fr, 0.75, 0.3, 0, 0.18);
      b.add(roundBox(1.15, 0.30, 0.15, 0.04), M(bx, 0.64, s * 0.87));
      for (const o of [-1, 1]) {
        b.add(new THREE.BoxGeometry(0.72, 0.17, 0.14), M(bx + o * 0.92, 0.72, s * 0.87));
        b.mat(0x2b2b2a, 0.7, 0.3, 0, 0.2);
        b.add(roundBox(0.3, 0.28, 0.22, 0.03), M(bx + o * 0.9, 0.44, s * 0.87));
        b.mat(0x6e6f6c, 0.45, 0.7, 0, 0.1);
        b.add(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 14).rotateX(Math.PI / 2), M(bx + o * 0.9, 0.43, s * 0.985));
        b.mat(0x1c1c1c, 0.6, 0.4, 0, 0.1);
        for (const dz of [-0.05, 0.05]) b.add(coil(0.07, 0.15, 5), M(bx + o * 0.9 + dz * 2.2, 0.66, s * 0.87));
        b.mat(0x2e2a26, 0.8, 0.3, 0, 0.2);
        b.add(new THREE.BoxGeometry(0.16, 0.22, 0.12), M(bx + o * 0.6, 0.5, s * 0.6));
        b.mat(fr, 0.75, 0.3, 0, 0.18);
      }
      b.mat(0x151515, 0.85, 0, 0, 0.05);
      b.add(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 16), M(bx, 0.88, s * 0.62));
    }
    b.mat(fr, 0.75, 0.3, 0, 0.18);
    b.add(new THREE.BoxGeometry(0.32, 0.2, 1.62), M(bx, 0.62, 0));
    b.mat(0x2a2827, 0.7, 0.3, 0, 0.2);
    b.add(roundBox(0.46, 0.4, 0.2, 0.05), M(bx + 0.9, 0.44, -0.33));
    b.add(new THREE.BoxGeometry(0.5, 0.12, 0.5), M(bx - 0.3, 0.86, 0));
  }
  function coil(r, h, turns) {
    const pts = [];
    for (let i = 0; i <= turns * 8; i++) { const a = i / 8 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, -h / 2 + h * i / (turns * 8), Math.sin(a) * r)); }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 8, 0.014, 4, false);
  }
  function coupler(b, x, end) {
    // end = +1 (front tip at +x), −1 (rear tip at −x), 0 (coupled pair at x=0)
    b.mat(0x1d1e1f, 0.65, 0.4, 0, 0.15);
    const ends = end === 0 ? [1, -1] : [end];
    for (const e of ends) {
      const tip = end === 0 ? e * CPL_GAP / 2 : x;
      const headX = end === 0 ? e * 0.11 : tip + e * 0.32;
      b.add(new THREE.BoxGeometry(Math.abs(headX - (tip - e * 0.7)), 0.11, 0.11), M((headX + tip - e * 0.7) / 2, 0.74, 0));
      b.add(roundBox(0.22, 0.24, 0.26, 0.04), M(headX, 0.74, 0));
      b.mat(0x2c2d2e, 0.6, 0.4, 0, 0.15);
      b.add(new THREE.BoxGeometry(0.2, 0.12, 0.34), M(headX - e * 0.02, 0.9, 0));
      b.mat(0x141414, 0.8, 0, 0, 0.05);
      for (const z of [-0.2, 0.2]) cylAB(b, V(tip - e * 0.05, 0.86, z), V(headX - e * 0.02, 0.62, z * 1.2), 0.022, 6);
      b.mat(0x1d1e1f, 0.65, 0.4, 0, 0.15);
    }
  }
  function bellows(b, xa) {
    const loop = roundRect(-1.08, 1.08, 1.03, 3.34, 0.28, 4);
    const us = loop.map((_, i) => i).concat([0]);
    b.mat(0x1c1d1d, 0.9, 0, 0, 0.12);
    const half = ART_GAP / 2 + 0.03;
    const vs = []; for (let k = 0; k <= 16; k++) vs.push(xa - half + 2 * half * k / 16);
    emitGrid((u, x, o) => {
      const i = Math.floor(u) % loop.length, f = u - Math.floor(u), a = loop[i], c = loop[(i + 1) % loop.length];
      const z = lerp(a[0], c[0], f), y = lerp(a[1], c[1], f);
      const fold = 0.035 * (0.5 + 0.5 * Math.cos((x - xa) / 0.06 * Math.PI * 2));
      const cy = 2.2, k = 1 - fold / Math.max(0.6, Math.hypot(z, (y - cy) * 0.9));
      return o.set(x, cy + (y - cy) * k, z * k);
    }, us, vs, () => b, (p, o) => o.set(0, (p.y - 2.2), p.z));
    // gangway tunnel (inside faces)
    b.mat(0x3a3b3a, 0.85, 0, 0, 0.1);
    const x0 = xa - ART_GAP / 2, x1 = xa + ART_GAP / 2;
    const q = (a, c, d, e, n) => b.quad(a, c, d, e, n, n, n, n);
    q(V(x0, YF, -0.45), V(x1, YF, -0.45), V(x1, YF, 0.45), V(x0, YF, 0.45), V(0, 1, 0));
    q(V(x0, 2.98, -0.45), V(x1, 2.98, -0.45), V(x1, 2.98, 0.45), V(x0, 2.98, 0.45), V(0, -1, 0));
    for (const s of [-1, 1]) q(V(x0, YF, s * 0.45), V(x1, YF, s * 0.45), V(x1, 2.98, s * 0.45), V(x0, 2.98, s * 0.45), V(0, 0, -s));
  }
  function pantograph(b, px) {
    const yTop = cfg?.TRACK?.contactWireY ?? 5.0;
    b.mat(0xcfc9bc, 0.28, 0, 0, 0);
    for (const dx of [-0.45, 0.45]) for (const z of [-0.42, 0.42]) {
      const ins = new THREE.LatheGeometry([0.0, 0.05, 0.075, 0.05, 0.075, 0.05, 0.075, 0.05, 0.0].map((r, i) => new THREE.Vector2(Math.max(r, 0.001), i * 0.0225)), 10);
      b.add(ins, M(px + dx, YC - 0.02, z));
    }
    b.mat(0x8c8f90, 0.42, 0.75, 0, 0.08);
    const yb = YC + 0.18;
    for (const z of [-0.42, 0.42]) cylAB(b, V(px - 0.6, yb, z), V(px + 0.6, yb, z), 0.022, 6);
    for (const dx of [-0.55, 0.55]) cylAB(b, V(px + dx, yb, -0.45), V(px + dx, yb, 0.45), 0.022, 6);
    const P0 = V(px + 0.40, yb + 0.06, 0);
    cylAB(b, V(P0.x, P0.y, -0.42), V(P0.x, P0.y, 0.42), 0.03, 8);
    const H = V(px, yTop - 0.06, 0);
    const L1 = 1.30, L2 = 1.12, d = P0.distanceTo(H);
    const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    const ex = (H.x - P0.x) / d, ey = (H.y - P0.y) / d;
    const bxp = P0.x + a * ex, byp = P0.y + a * ey;
    const K1 = V(bxp - h * ey, byp + h * ex, 0), K2 = V(bxp + h * ey, byp - h * ex, 0);
    const K = K1.x < K2.x ? K1 : K2;
    for (const z of [-0.2, 0.2]) cylAB(b, V(P0.x, P0.y, z), V(K.x, K.y, z * 0.35), 0.035, 8, 0.022);
    cylAB(b, V(P0.x + 0.12, P0.y - 0.05, 0), V(K.x + 0.1, K.y - 0.06, 0), 0.012, 5);           // push rod
    for (const z of [-0.06, 0.06]) cylAB(b, V(K.x, K.y, z), V(H.x, H.y, z * 4), 0.018, 6, 0.014);
    cylAB(b, V(P0.x - 0.2, yb, 0.3), V(P0.x - 0.45, P0.y + 0.18, 0.12), 0.04, 8);                 // spring/damper box
    // pan head: frame + two collector strips with horns
    cylAB(b, V(H.x, H.y, -0.5), V(H.x, H.y, 0.5), 0.016, 6);
    for (const dx of [-0.11, 0.11]) {
      b.mat(0x30302d, 0.5, 0.3, 0, 0.05);
      b.add(new THREE.BoxGeometry(0.045, 0.035, 1.08), M(H.x + dx, yTop - 0.018, 0));
      b.mat(0x8c8f90, 0.42, 0.75, 0, 0.08);
      for (const s of [-1, 1]) {
        cylAB(b, V(H.x + dx, yTop - 0.018, s * 0.54), V(H.x + dx, yTop - 0.06, s * 0.66), 0.012, 5);
        cylAB(b, V(H.x + dx, yTop - 0.06, s * 0.66), V(H.x + dx, yTop - 0.17, s * 0.72), 0.012, 5);
        cylAB(b, V(H.x + dx, yTop - 0.03, s * 0.45), V(H.x, H.y, s * 0.4), 0.01, 4);
      }
    }
  }
  function wheelset(b) {
    const rim = [[0.385, 0.497], [0.455, 0.4955], [0.458, 0.505], [0.447, 0.514], [0.432, 0.5255], [0.430, 0.565], [0.426, 0.6205], [0.405, 0.623], [0.385, 0.62]];
    const web = [[0.385, 0.62], [0.33, 0.60], [0.2, 0.585], [0.125, 0.62], [0.10, 0.655], [0.07, 0.655], [0.07, 0.48], [0.11, 0.48], [0.13, 0.505], [0.3, 0.525], [0.385, 0.497]];
    const lathe = (pts) => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), 18).rotateX(Math.PI / 2);
    for (const s of [1, -1]) {
      const m = new THREE.Matrix4().makeScale(1, 1, s);
      b.mat(0x8c8a86, 0.28, 1, 0, 0.05); b.add(lathe(rim), m);
      b.mat(0x3b3430, 0.8, 0.3, 0, 0.15); b.add(lathe(web), m);
      b.mat(0x15120f, 0.9, 0, 0, 0);
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 8).rotateX(Math.PI / 2), M(Math.cos(a) * 0.25, Math.sin(a) * 0.25, s * 0.601)); }
    }
    b.mat(0x2a2a29, 0.6, 0.6, 0, 0.1);
    b.add(new THREE.CylinderGeometry(0.068, 0.068, 1.5, 10).rotateX(Math.PI / 2), null);
  }
  function person(b, r, { x, z, seated, face }) {
    const pick = (a) => a[(r() * a.length) | 0];
    const skin = pick([0xc99c7e, 0xb58866, 0xd9b294, 0xa77b5c]);
    const hair = pick([0x16120f, 0x241a13, 0x3a2b1f, 0x5b5550]);
    const top = pick([0x1f2a44, 0x3a3a3a, 0xb7a687, 0xd5d2ca, 0x4d5536, 0x6a2430, 0x2c3e5c, 0x161616, 0x8c8f92, 0x9b7a2e]);
    const bot = pick([0x1d2333, 0x2b2b2b, 0x3c4b66, 0x575048, 0x141414]);
    const f = face;
    const part = (col, geo, mx) => { b.mat(col, 0.9, 0, 0, 0.06); b.add(geo, mx); };
    const bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    if (seated) {
      const ys = 1.52;
      part(bot, bx(0.36, 0.15, 0.4), M(x, ys + 0.08, z + f * 0.02));
      part(bot, bx(0.34, 0.13, 0.36), M(x, ys + 0.1, z + f * 0.3));
      for (const dx of [-0.09, 0.09]) { part(bot, bx(0.12, 0.42, 0.12), M(x + dx, YF + 0.26, z + f * 0.47)); part(0x1a1a1a, bx(0.11, 0.07, 0.24), M(x + dx, YF + 0.04, z + f * 0.52)); }
      part(top, bx(0.38, 0.56, 0.24), M(x, ys + 0.42, z - f * 0.04, f * -0.08, 0, 0));
      for (const dx of [-0.22, 0.22]) part(top, bx(0.09, 0.42, 0.1), M(x + dx, ys + 0.38, z + f * 0.05, f * 0.5, 0, 0));
      part(skin, new THREE.SphereGeometry(0.1, 8, 6).scale(0.92, 1.1, 1), M(x, ys + 0.86, z));
      part(hair, new THREE.SphereGeometry(0.106, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.95, 1.05, 1.02), M(x, ys + 0.88, z - f * 0.01));
    } else {
      const h = 1.58 + r() * 0.2, k = h / 1.7;
      for (const dx of [-0.09, 0.09]) { part(bot, bx(0.13, 0.8 * k, 0.14), M(x + dx, YF + 0.4 * k, z)); part(0x1a1a1a, bx(0.12, 0.07, 0.25), M(x + dx, YF + 0.035, z + f * 0.04)); }
      part(top, bx(0.4, 0.6 * k, 0.24), M(x, YF + 1.1 * k, z));
      part(top, bx(0.09, 0.55 * k, 0.1), M(x - 0.22, YF + 1.08 * k, z));
      part(top, bx(0.09, 0.6, 0.1), M(x + 0.2, YF + 1.42 * k + 0.2, z + 0.02, 0, 0, -0.15));
      part(skin, new THREE.SphereGeometry(0.1, 8, 6).scale(0.92, 1.1, 1), M(x, YF + 1.53 * k, z));
      part(hair, new THREE.SphereGeometry(0.106, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.95, 1.05, 1.02), M(x, YF + 1.55 * k, z - f * 0.01));
    }
  }
}

// ───────────────────────────── materials ───────────────────────────────────
function shellMaterial(instId) {
  const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.3, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.14 });
  m.name = 'enoden-livery';
  const p = positionGeometry, y = p.y, x = p.x;
  const aa = fwidth(y).mul(0.8).max(0.0006);
  const above = (e) => smoothstep(float(e).sub(aa), float(e).add(aa), y);
  const seed = vec3(instId.mul(13.7), instId.mul(3.1), instId.mul(7.3));
  const q = p.add(seed);
  const n1 = mx_fractal_noise_float(q.mul(vec3(0.7, 1.9, 0.7)), 3, 2.0, 0.5, 1.0);
  const n2 = mx_noise_float(vec3(q.x.mul(9.0), q.y.mul(0.45), q.z.mul(9.0)));
  let c = mix(color(COL.green), color(COL.gold), above(1.938));
  c = mix(c, color(COL.cream), above(1.962));
  c = mix(c, color(COL.green), above(3.10));
  const behind = step(x, float(XJ + 0.03));
  const roof = above(3.43).mul(behind);
  const acM = above(3.665).mul(behind);
  // sun-faded top band, slightly lighter green
  c = mix(c, c.mul(vec3(1.06, 1.05, 1.0)), above(3.10).mul(0.6));
  const roofC = mix(color(COL.roof), color(0x7d6d5c), smoothstep(0.1, 0.8, n1).mul(0.35));
  c = mix(c, roofC, roof);
  c = mix(c, color(COL.ac).mul(float(1).add(n1.mul(0.05))), acM);
  // grime: low body, around bogies, streaks below windows, mottling
  const low = smoothstep(1.75, 1.0, y);
  const bog = exp(x.sub(BOG_CAB).div(1.5).pow(2).negate()).add(exp(x.sub(XE - 0.2).div(1.5).pow(2).negate())).mul(smoothstep(1.7, 1.0, y));
  const streak = smoothstep(0.25, 0.75, n2).mul(smoothstep(2.1, 1.2, y)).mul(float(1).sub(roof));
  const grime = low.mul(0.32).add(bog.mul(0.38)).add(n1.mul(0.05)).add(streak.mul(0.12)).clamp(0, 1);
  c = mix(c, color(COL.grime), grime.mul(0.55));
  c = c.mul(float(1).add(n1.mul(0.035)));
  m.colorNode = c;
  m.roughnessNode = float(0.3).add(grime.mul(0.35)).add(roof.mul(0.42)).sub(acM.mul(0.2)).add(n1.mul(0.03)).clamp(0.08, 0.95);
  m.clearcoatNode = float(0.65).mul(float(1).sub(roof)).mul(float(1).sub(grime.mul(0.7)));
  m.clearcoatRoughnessNode = float(0.12).add(grime.mul(0.3));
  return m;
}
function vcolMaterial(interior) {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = interior ? 'enoden-interior' : 'enoden-detail';
  const c = attribute('color', 'vec3'), p = attribute('pbr', 'vec4');
  const n = mx_noise_float(positionGeometry.mul(4.0)).mul(p.w).add(1);
  m.colorNode = c.mul(n);
  m.roughnessNode = p.x; m.metalnessNode = p.y;
  if (interior) {
    const glow = float(0.16).add(smoothstep(1.1, 3.25, positionGeometry.y).mul(0.32));
    m.emissiveNode = c.mul(p.z.add(glow));
  } else m.emissiveNode = c.mul(p.z);
  return m;
}
function glassMaterial() {
  const m = new THREE.MeshPhysicalNodeMaterial({ color: 0x0d1416, roughness: 0.035, metalness: 0, transparent: true, depthWrite: false });
  m.name = 'enoden-glass';
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  const ndv = abs(dot(normalView, positionViewDirection)).clamp(0, 1);
  m.opacityNode = float(0.2).add(pow(float(1).sub(ndv), 3.0).mul(0.72));
  return m;
}
function numberAtlas() {
  const nums = ['1001', '1051', '1002', '1052', '1501', '1551', '2003', '2053'];
  return canvasTex(512, 1024, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    nums.forEach((n, i) => {
      g.fillStyle = '#e8e0c8';
      g.font = 'bold 92px "Helvetica Neue", Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(n, w / 2, i * 128 + 66);
    });
  });
}
function destTexture(kanji, roman) {
  const t = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = '#06080a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1f6d4a'; g.fillRect(10, 18, 70, 92);
    g.fillStyle = '#e9f2ea'; g.font = 'bold 40px "Hiragino Sans", "Yu Gothic", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('普通', 45, 64);
    g.fillStyle = '#fff4dc'; g.font = 'bold 76px "Hiragino Mincho ProN", "Hiragino Sans", "Yu Gothic", serif';
    g.fillText(kanji, 250, 56);
    g.font = 'bold 22px Arial, sans-serif'; g.fillStyle = '#ffe2a8';
    g.fillText(roman, 250, 108);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1, h);
  });
  return t;
}
function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
