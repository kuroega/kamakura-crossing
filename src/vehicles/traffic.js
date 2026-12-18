// ─────────────────────────────────────────────────────────────────────────────
//  Route 134 traffic: 14 typical Japanese vehicles (kei tall-wagon, compact hatch,
//  minivan, SUV, kei truck, white commercial van, scooter with rider).
//  export build(ctx) → { root, update(dt,t), getState() }
//
//  • Each model = one lofted body (sections along x) + details in ONE geometry with
//    per-vertex attributes (albedo+roughness, metal, part kind, plate uv) and one
//    shared MeshPhysicalNodeMaterial: paint colour / metallic, headlights, tail &
//    brake lights and licence plate come from per-vehicle uniform arrays.
//  • One InstancedMesh per model + one for all wheels → 8 draw calls.
//  • Lanes: eastbound z = R134.laneEastboundZ heading +X, westbound z =
//    R134.laneWestboundZ heading −X (left-hand traffic). Loop over x ∈ [−1100,1100].
//    Intelligent-Driver-Model car following, gentle speed waves + occasional
//    brake taps so brake lights flicker realistically.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { GeoBuilder, roundBox, canvasTex, clamp, lerp, smooth, M, cylAB } from './vkit.js';

const {
  attribute, float, int, vec2, vec3, mix, step, abs, texture, uniformArray, instanceIndex, varying, min, positionGeometry, mx_noise_float, smoothstep
} = TSL;

// part kinds (pbr.y)
const K = { plain: 0, paint: 1, glass: 2, head: 3, tail: 4, brake: 5, amber: 6, plate: 7, rev: 8, drl: 9 };

// ── model specs ─────────────────────────────────────────────────────────────
// x forward, y up (ground 0), z right.  top: roof/hood line [x,y] rear→front.
const MODELS = {
  kei: {
    L: 3.395, W: 1.475, r: 0.285, wb: 2.52, fAx: 1.165, bot: 0.16, rc: 0.17, tumble: 0.10,
    top: [[-1.6975, 1.70], [-1.6, 1.775], [-1.2, 1.79], [0.35, 1.785], [0.6, 1.70], [1.18, 1.10], [1.3, 1.045], [1.6, 0.99], [1.6975, 0.94]],
    belt: [[-1.7, 1.03], [1.2, 0.98], [1.7, 0.95]], cowl: 1.18, wsTop: 0.52, sg: [-1.48, 1.12], pillars: [[-0.06, 0.06]], rearV: true,
    seams: [-0.05, 0.85], hl: { y: 0.84, w: 0.24, h: 0.13, z: 0.5 }, tl: { y: 1.08, h: 0.34, w: 0.09, z: 0.62 }, plateY: 0.50, kei: true
  },
  compact: {
    L: 3.995, W: 1.695, r: 0.30, wb: 2.53, fAx: 1.20, bot: 0.15, rc: 0.22, tumble: 0.14,
    top: [[-1.9975, 0.98], [-1.9, 1.12], [-1.55, 1.47], [-1.3, 1.515], [0.1, 1.525], [0.3, 1.48], [1.08, 0.97], [1.5, 0.895], [1.85, 0.83], [1.9975, 0.76]],
    belt: [[-2.0, 1.0], [1.1, 0.94], [2.0, 0.9]], cowl: 1.08, wsTop: 0.22, sg: [-1.6, 1.05], pillars: [[-0.12, -0.02], [-1.32, -1.2]], rw: [-1.88, -1.56],
    seams: [-0.07, 0.95], hl: { y: 0.66, w: 0.30, h: 0.11, z: 0.5 }, tl: { y: 0.86, h: 0.14, w: 0.24, z: 0.6 }, plateY: 0.45
  },
  minivan: {
    L: 4.69, W: 1.695, r: 0.32, wb: 2.86, fAx: 1.475, bot: 0.16, rc: 0.20, tumble: 0.10,
    top: [[-2.345, 1.78], [-2.25, 1.845], [-1.8, 1.86], [0.55, 1.855], [0.75, 1.78], [1.55, 1.12], [1.75, 1.065], [2.2, 0.985], [2.345, 0.92]],
    belt: [[-2.35, 1.12], [1.5, 1.07], [2.35, 1.0]], cowl: 1.55, wsTop: 0.66, sg: [-2.18, 1.52], pillars: [[0.12, 0.24], [-0.98, -0.86], [-1.92, -1.84]], rearV: true,
    seams: [0.18, -0.92, 1.12], hl: { y: 0.82, w: 0.32, h: 0.13, z: 0.5 }, tl: { y: 1.12, h: 0.42, w: 0.11, z: 0.66 }, plateY: 0.48
  },
  suv: {
    L: 4.60, W: 1.855, r: 0.36, wb: 2.69, fAx: 1.36, bot: 0.20, rc: 0.26, tumble: 0.16,
    top: [[-2.30, 1.18], [-2.18, 1.27], [-1.86, 1.64], [-1.6, 1.68], [0.15, 1.69], [0.35, 1.64], [1.25, 1.11], [1.7, 1.04], [2.15, 0.99], [2.30, 0.93]],
    belt: [[-2.3, 1.16], [1.25, 1.1], [2.3, 1.02]], cowl: 1.25, wsTop: 0.28, sg: [-1.95, 1.2], pillars: [[-0.12, 0.0], [-1.45, -1.3]], rw: [-2.16, -1.88],
    seams: [-0.05, 1.05], hl: { y: 0.84, w: 0.32, h: 0.10, z: 0.55 }, tl: { y: 1.04, h: 0.14, w: 0.3, z: 0.65 }, plateY: 0.52
  },
  van: {
    L: 4.695, W: 1.695, r: 0.33, wb: 2.57, fAx: 1.41, bot: 0.18, rc: 0.16, tumble: 0.07,
    top: [[-2.3475, 1.93], [-2.25, 1.98], [1.15, 1.98], [1.35, 1.92], [2.02, 1.16], [2.15, 1.12], [2.3, 1.05], [2.3475, 0.99]],
    belt: [[-2.35, 1.14], [2.0, 1.12], [2.35, 1.05]], cowl: 2.02, wsTop: 1.3, sg: [0.72, 1.98], sg2: [-0.55, 0.42], pillars: [], rearV: true,
    seams: [0.62, -0.62, 0.48], hl: { y: 0.88, w: 0.30, h: 0.15, z: 0.52 }, tl: { y: 0.92, h: 0.38, w: 0.11, z: 0.72 }, plateY: 0.5, commercial: true
  },
  keitruck: {
    L: 3.395, W: 1.475, r: 0.27, wb: 1.905, fAx: 0.95, bot: 0.22, rc: 0.15, tumble: 0.06, cabX: 0.22,
    top: [[0.22, 1.74], [0.3, 1.77], [1.32, 1.765], [1.62, 1.30], [1.665, 1.12], [1.6975, 1.0]],
    belt: [[0.2, 1.08], [1.6975, 1.08]], cowl: 1.66, wsTop: 1.36, sg: [0.6, 1.5], pillars: [], seams: [0.6], hl: { y: 0.84, w: 0.22, h: 0.13, z: 0.48 }, plateY: 0.50, kei: true, truck: true
  }
};
const PAINTS = {
  pearl: [0.80, 0.795, 0.77, 0.15], silver: [0.52, 0.53, 0.54, 1.0], black: [0.012, 0.012, 0.014, 0.35], navy: [0.016, 0.03, 0.085, 0.45],
  red: [0.33, 0.012, 0.014, 0.25], white: [0.76, 0.76, 0.74, 0.0], beige: [0.50, 0.40, 0.27, 0.2], gunmetal: [0.09, 0.095, 0.1, 0.8], blue: [0.12, 0.25, 0.48, 0.5]
};
// [model, lane(0=east,1=west), paint, x0, desired km/h, headlights]
const FLEET = [
  ['kei', 0, 'pearl', -95, 42, 1], ['compact', 0, 'silver', -68, 46, 0], ['suv', 0, 'black', -38, 48, 1], ['scooter', 0, 'red', -150, 40, 1],
  ['minivan', 0, 'pearl', 420, 44, 0], ['kei', 0, 'beige', 455, 40, 1], ['van', 0, 'white', -560, 45, 1],
  ['compact', 1, 'navy', 270, 47, 1], ['keitruck', 1, 'white', 300, 38, 0], ['minivan', 1, 'gunmetal', 340, 45, 1], ['suv', 1, 'pearl', 372, 49, 0],
  ['kei', 1, 'blue', -330, 41, 1], ['compact', 1, 'red', -300, 44, 0], ['minivan', 1, 'silver', 760, 43, 1]
];

export async function build(ctx) {
  const { cfg } = ctx;
  const R134 = cfg?.R134 ?? { y: -0.22, laneEastboundZ: 5.75, laneWestboundZ: 9.65, xMin: -1100, xMax: 1100 };
  const root = new THREE.Group(); root.name = 'vehicles/traffic';
  const rnd = mulberry(134);

  // ── per-vehicle data (uniform arrays) ──────────────────────────────────────
  const N = FLEET.length;
  const paintArr = [], lampArr = [];
  for (let i = 0; i < N; i++) { const p = PAINTS[FLEET[i][2]]; paintArr.push(new THREE.Vector4(p[0], p[1], p[2], p[3])); lampArr.push(new THREE.Vector4(FLEET[i][5], 0, 0, 0)); }
  const uPaint = uniformArray(paintArr, 'vec4'), uLamp = uniformArray(lampArr, 'vec4');
  const plates = plateAtlas();
  const material = vehicleMaterial(uPaint, uLamp, plates, N);
  const wheelMat = new THREE.MeshStandardNodeMaterial();
  { const c = attribute('color', 'vec4'), p = attribute('pbr', 'vec4'); wheelMat.colorNode = c.rgb; wheelMat.roughnessNode = c.a; wheelMat.metalnessNode = p.x; }

  // ── geometry per model ─────────────────────────────────────────────────────
  const geos = {};
  for (const [name, spec] of Object.entries(MODELS)) geos[name] = buildCar(spec);
  geos.scooter = buildScooter();

  // ── vehicles ───────────────────────────────────────────────────────────────
  const LOOP = (R134.xMax ?? 1100) - (R134.xMin ?? -1100);
  const veh = FLEET.map(([model, lane, paint, x0, kmh, head], i) => {
    const spec = MODELS[model] || { L: 1.95, W: 0.75, r: 0.27, wb: 1.31, fAx: 0.62 };
    const dir = lane === 0 ? 1 : -1;
    const s = ((dir > 0 ? x0 - R134.xMin : R134.xMax - x0) % LOOP + LOOP) % LOOP;
    const v0 = kmh / 3.6;
    return {
      i, model, lane, dir, s, v: v0 * 0.95, v0, a: 0, len: spec.L, r: spec.r, spec, head,
      spin: 0, T: 1.3 + rnd() * 0.5, ph: rnd() * 100, tap: 18 + rnd() * 25, tapPh: rnd() * 30, brake: 0, pitch: 0, roll: 0,
      z: (lane === 0 ? R134.laneEastboundZ : R134.laneWestboundZ) + (model === 'scooter' ? -dir * 0.95 : (rnd() - 0.5) * 0.25),
      plate: model === 'scooter' ? 6 : spec.commercial ? 5 : spec.kei ? (i % 2 ? 2 : 3) : (i % 2 ? 0 : 1)
    };
  });
  for (const v of veh) lampArr[v.i].z = v.plate;
  const meshes = {}, offsets = {};
  let off = 0;
  for (const name of Object.keys(geos)) {
    const list = veh.filter((v) => v.model === name);
    if (!list.length) continue;
    const im = new THREE.InstancedMesh(geos[name], material, list.length);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.castShadow = true; im.receiveShadow = true; im.name = 'traffic-' + name;
    { const a = geos[name].getAttribute('pbr'); for (let j = 0; j < a.count; j++) a.setY(j, a.getY(j) + 16 * off); }
    // vehicles must be contiguous in the uniform arrays per model → remap indices
    list.forEach((v, k) => { v.slot = off + k; v.im = im; v.k = k; });
    meshes[name] = im; offsets[name] = off; off += list.length;
    root.add(im);
  }
  // reorder uniform data to slot order
  { const P2 = veh.map((v) => paintArr[v.i].clone()), L2 = veh.map((v) => lampArr[v.i].clone()); veh.forEach((v, j) => { paintArr[v.slot].copy(P2[j]); lampArr[v.slot].copy(L2[j]); }); }
  // wheels
  const nW = veh.reduce((a, v) => a + (v.model === 'scooter' ? 2 : 4), 0);
  const wheelIM = new THREE.InstancedMesh(buildWheel(), wheelMat, nW);
  wheelIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  wheelIM.castShadow = true; wheelIM.receiveShadow = true; wheelIM.name = 'traffic-wheels';
  root.add(wheelIM);

  // ── simulation (IDM) ───────────────────────────────────────────────────────
  const A_MAX = 1.3, B_CMF = 2.0, S0 = 2.6;
  const lanes = [veh.filter((v) => v.lane === 0), veh.filter((v) => v.lane === 1)];
  function step(dt, t) {
    for (const L of lanes) {
      L.sort((a, b) => a.s - b.s);
      for (let k = 0; k < L.length; k++) {
        const v = L[k], ld = L[(k + 1) % L.length];
        let gap = ld.s - v.s; if (gap <= 0) gap += LOOP;
        gap -= (ld.len + v.len) / 2;
        // desired speed: gentle waves + occasional brake taps
        let vd = v.v0 * (1 + 0.06 * Math.sin(0.045 * t + v.ph) + 0.03 * Math.sin(0.13 * t + 2 * v.ph));
        const tp = (t + v.tapPh) % v.tap;
        if (tp < 2.6) vd *= 0.62;
        const dv = v.v - ld.v;
        const sStar = S0 + Math.max(0, v.v * v.T + v.v * dv / (2 * Math.sqrt(A_MAX * B_CMF)));
        let a = A_MAX * (1 - Math.pow(v.v / Math.max(vd, 0.1), 4) - Math.pow(sStar / Math.max(gap, 0.5), 2));
        a = clamp(a, -6, A_MAX);
        v.a = a;
      }
    }
    for (const v of veh) {
      v.v = Math.max(0, v.v + v.a * dt);
      v.s = (v.s + v.v * dt) % LOOP;
      const brk = v.a < -0.35 || v.v < 0.3 ? 1 : 0;
      v.brake += (brk - v.brake) * Math.min(1, dt * 14);
      v.pitch += (clamp(-v.a, -3, 6) * 0.0045 - v.pitch) * Math.min(1, dt * 3);
      v.spin = (v.spin || 0) + v.v * dt / v.r;
    }
  }
  const mt = new THREE.Matrix4(), mw = new THREE.Matrix4(), tmp = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  function place() {
    let w = 0;
    for (const v of veh) {
      const x = v.dir > 0 ? R134.xMin + v.s : R134.xMax - v.s;
      const sway = 0.006 * Math.sin(v.s * 0.21 + v.ph);
      e.set(sway * 0.3, v.dir > 0 ? 0 : Math.PI, -v.pitch * (v.model === 'scooter' ? 0.3 : 1), 'YXZ');
      q.setFromEuler(e);
      mt.compose(new THREE.Vector3(x, R134.y, v.z), q, new THREE.Vector3(1, 1, 1));
      v.im.setMatrixAt(v.k, mt);
      lampArr[v.slot].y = v.brake;
      const sp = v.spec;
      const wheels = v.model === 'scooter'
        ? [[0.66, 0, 0.27, 0.11], [-0.65, 0, 0.27, 0.12]]
        : (() => { const ww = sp.r * 0.62, tz = sp.W / 2 - ww / 2 - 0.035; return [[sp.fAx, tz, sp.r, ww], [sp.fAx, -tz, sp.r, -ww], [sp.fAx - sp.wb, tz, sp.r, ww], [sp.fAx - sp.wb, -tz, sp.r, -ww]]; })();
      for (const [wx, wz, wr, ww] of wheels) {
        mw.copy(mt).multiply(tmp.makeTranslation(wx, wr, wz)).multiply(tmp.makeRotationZ(-v.spin));
        if (wz < 0) mw.multiply(tmp.makeRotationY(Math.PI));
        mw.multiply(tmp.makeScale(wr, wr, Math.abs(ww)));
        wheelIM.setMatrixAt(w++, mw);
      }
    }
    for (const im of [...Object.values(meshes), wheelIM]) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); }
  }
  let simT = 0;
  const demo = ctx.params?.get('trafficdemo') === '1';
  if (demo) {                                   // dev: parked parade along the eastbound lane
    let x = 0;
    for (const v of veh) { v.dir = 1; v.z = R134.laneEastboundZ; x += v.len / 2; v.s = x - R134.xMin; x += v.len / 2 + 2.2; v.v = 0; }
  }
  function update(dt, t) {
    dt = Math.min(dt, 0.1);
    if (dt > 0 && !demo) step(dt, t ?? (simT += dt));
    place();
  }
  update(0, 0);
  return {
    root, update,
    getState: () => ({ vehicles: veh.map((v) => ({ x: v.dir > 0 ? R134.xMin + v.s : R134.xMax - v.s, z: v.z, dir: v.dir, speed: v.v, model: v.model })) })
  };
}

// ───────────────────────────── material ──────────────────────────────────────
function vehicleMaterial(uPaint, uLamp, plates, N) {
  const m = new THREE.MeshPhysicalNodeMaterial({ clearcoatRoughness: 0.05 });
  m.name = 'traffic-vehicle';
  // pbr.y = part kind + 16 × (model's first slot in the per-vehicle arrays), baked per model geometry
  const c = attribute('color', 'vec4'), p = attribute('pbr', 'vec4');
  const slot0 = p.y.add(0.5).div(16).floor();
  const kind = p.y.sub(slot0.mul(16));
  const idx = min(instanceIndex.toInt().add(slot0.toInt()), int(N - 1));
  const paint = varying(uPaint.element(idx), 'vPaint');
  const lamp = varying(uLamp.element(idx), 'vLamp');
  const isK = (k) => step(abs(kind.sub(k)), float(0.5));
  const kPaint = isK(K.paint), kGlass = isK(K.glass), kPlate = isK(K.plate);
  const puv = vec2(p.z, float(7).sub(lamp.z).add(p.w).div(8));
  const plateTex = texture(plates, puv);
  const grime = smoothstep(0.55, 0.12, positionGeometry.y).mul(0.25).add(mx_noise_float(positionGeometry.mul(3.0)).mul(0.04));
  let col = mix(c.rgb, paint.rgb, kPaint);
  col = mix(col, col.mul(vec3(0.62, 0.58, 0.52)), grime.mul(kPaint));
  col = mix(col, plateTex.rgb, kPlate);
  m.colorNode = col;
  m.roughnessNode = mix(c.a, float(0.4), kPaint).add(grime.mul(kPaint));
  m.metalnessNode = mix(p.x, paint.w.mul(0.55), kPaint);
  m.clearcoatNode = kPaint.add(kGlass).clamp(0, 1);
  // basecoat/clearcoat paint: the rough base layer reflects little (else the low sun in the env map
  // washes dark paints to bronze); the sharp clearcoat carries the gloss
  m.specularIntensityNode = mix(float(1), float(0.3), kPaint);
  const head = lamp.x, brake = lamp.y;
  const em = vec3(1.0, 0.9, 0.74).mul(isK(K.head).mul(head).mul(45))
    .add(vec3(1.0, 0.95, 0.88).mul(isK(K.drl).mul(head).mul(10)))
    .add(vec3(1.0, 0.035, 0.02).mul(isK(K.tail).mul(head.mul(2.5).add(brake.mul(24)))))
    .add(vec3(1.0, 0.035, 0.02).mul(isK(K.brake).mul(brake).mul(24)));
  m.emissiveNode = em;
  return m;
}

// ───────────────────────────── car body ──────────────────────────────────────
function interp(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]; if (x <= x1) return lerp(y0, y1, (x - x0) / (x1 - x0 || 1)); }
  return pts[pts.length - 1][1];
}
function buildCar(S) {
  const b = new GeoBuilder({ color: 4, pbr: 4 });
  const set = (col, rough, kind, metal = 0) => { const c = Array.isArray(col) ? col : hexLin(col); b.set({ color: [c[0], c[1], c[2], rough], pbr: [metal, kind, 0, 0] }); };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const xA = S.cabX ?? -S.L / 2, xF = S.L / 2;
  const axles = [S.fAx, S.fAx - S.wb];
  const archR = S.r + 0.065;
  const halfW = (x) => {
    const d = Math.max(0, Math.abs(x - (xA + xF) / 2) - ((xF - xA) / 2 - S.rc)) / S.rc;
    return S.W / 2 - S.rc * (1 - Math.sqrt(Math.max(0, 1 - Math.min(d, 0.985) ** 2)));
  };
  const botY = (x) => {
    const e = Math.min(1, Math.max(0, Math.max(xA + 0.24 - x, x - (xF - 0.24))) / 0.24);   // into the bumper zone
    let y = S.bot + 0.12 * (1 - Math.sqrt(Math.max(0, 1 - e * e)));
    for (const ax of axles) { const d = Math.abs(x - ax); if (d < archR) y = Math.max(y, S.r + Math.sqrt(archR * archR - d * d)); }
    return y;
  };
  const topY = (x) => interp(S.top, x), beltY = (x) => interp(S.belt, x);
  // sections
  const xs = new Set();
  for (let k = 0; k <= 6; k++) { xs.add(xA + S.rc * (1 - Math.cos(k / 6 * Math.PI / 2)) * 1.02); xs.add(xF - S.rc * (1 - Math.cos(k / 6 * Math.PI / 2)) * 1.02); }
  for (const ax of axles) { for (let k = -6; k <= 6; k++) xs.add(ax + archR * Math.sin(k / 6 * Math.PI / 2)); xs.add(ax - archR - 0.002); xs.add(ax + archR + 0.002); }
  for (const [x] of S.top) xs.add(x);
  for (const x of [S.cowl, S.wsTop, ...(S.sg || []), ...(S.sg2 || []), ...(S.rw || []), ...S.pillars.flat()]) xs.add(x);
  let arr = [...xs].filter((x) => x >= xA - 1e-6 && x <= xF + 1e-6).sort((a, b) => a - b);
  const filled = [];
  for (let i = 0; i < arr.length; i++) {
    if (i > 0) { const gap = arr[i] - arr[i - 1]; const n = Math.floor(gap / 0.22); for (let k = 1; k <= n; k++) filled.push(arr[i - 1] + gap * k / (n + 1)); }
    filled.push(arr[i]);
  }
  arr = filled.filter((x, i, a) => i === 0 || x - a[i - 1] > 1e-4);
  const NP = 10;
  const sec = (x) => {
    const yb = botY(x), yt = topY(x), yblt = beltY(x), w = halfW(x);
    const yside = Math.min(yblt, yt - 0.03);
    const gh = smooth((yt - yblt) / 0.25);
    const wr = w - S.tumble * gh;
    return [
      [0, yb], [w * 0.84, yb], [w - 0.03, yb + 0.05], [w, yb + 0.22 * (yside - yb)], [w, yside - 0.07], [w - 0.012, yside],
      [lerp(w - 0.05, wr, gh), lerp(yside + 0.012, yt - 0.075, gh)],
      [lerp(w * 0.62, wr - 0.07, gh), lerp(yt - 0.004, yt - 0.014, gh)],
      [lerp(w * 0.3, wr * 0.55, gh), yt + 0.012 * (1 - gh) + 0.008 * gh],
      [0, yt + 0.016]
    ];
  };
  const secs = arr.map((x) => ({ x, pts: sec(x) }));
  // normals by finite differences over the (x, profile) grid
  const P = secs.map((s) => [...s.pts.slice().reverse().map(([z, y]) => V(s.x, y, -z)).slice(0, -1), ...s.pts.map(([z, y]) => V(s.x, y, z))]);
  const NPT = P[0].length;   // 2*NP - 1
  const Nn = P.map((row, i) => row.map((p, j) => {
    const a = P[Math.min(i + 1, P.length - 1)][j], c = P[Math.max(i - 1, 0)][j];
    const d = row[Math.min(j + 1, NPT - 1)], e = row[Math.max(j - 1, 0)];
    const tx = V(0, 0, 0).subVectors(a, c), tp = V(0, 0, 0).subVectors(d, e);
    const n = V(0, 0, 0).crossVectors(tp, tx);
    const out = V((p.x - (xA + xF) / 2) * 0.4, p.y - 0.75, p.z);
    if (n.lengthSq() < 1e-12) n.copy(out);
    n.normalize(); if (n.dot(out) < 0) n.negate();
    return n;
  }));
  const inR = (x, r) => r && x > r[0] && x < r[1];
  const pillar = (x) => S.pillars.some((p) => x > p[0] && x < p[1]);
  for (let i = 0; i < secs.length - 1; i++) {
    const xm = (secs[i].x + secs[i + 1].x) / 2;
    const gh = smooth((topY(xm) - beltY(xm)) / 0.25);
    for (let j = 0; j < NPT - 1; j++) {
      const k = j < NP - 1 ? NP - 2 - j : j - (NP - 1);   // profile segment index on each half
      let kind = K.paint, col = 0xffffff, rough = 0.34, metal = 0;
      if (k === 0) { kind = K.plain; col = 0x141414; rough = 0.9; }
      else if (k === 1) { kind = K.plain; col = 0x1b1b1b; rough = 0.8; }
      else if (k === 5 && gh > 0.5 && (inR(xm, S.sg) || inR(xm, S.sg2))) {
        if (pillar(xm)) { kind = K.plain; col = 0x0c0c0c; rough = 0.35; } else { kind = K.glass; col = 0x07090a; rough = 0.05; }
      } else if (k >= 7 && xm > S.wsTop && xm < S.cowl) { kind = K.glass; col = 0x07090a; rough = 0.04; }
      else if (k >= 7 && inR(xm, S.rw)) { kind = K.glass; col = 0x07090a; rough = 0.05; }
      set(col, rough, kind, metal);
      const a = P[i][j], bb = P[i + 1][j], c = P[i + 1][j + 1], d = P[i][j + 1];
      b.quad(a, bb, c, d, Nn[i][j], Nn[i + 1][j], Nn[i + 1][j + 1], Nn[i][j + 1]);
    }
  }
  // end caps
  for (const [si, nx] of [[0, -1], [secs.length - 1, 1]]) {
    const row = P[si];
    const n = V(nx, 0, 0);
    set(0xffffff, 0.34, K.paint);
    const cy = (row[0].y + row[NP - 1].y) / 2;
    const ctr = V(row[0].x, cy, 0);
    for (let j = 0; j < NPT - 1; j++) b.tri(ctr, row[j], row[j + 1], n, n, n);
    b.tri(ctr, row[NPT - 1], row[0], n, n, n);
  }
  // wheel-well liners
  set(0x0a0a0a, 0.95, K.plain);
  for (const ax of axles) {
    const g = new THREE.CylinderGeometry(archR - 0.005, archR - 0.005, S.W - 0.16, 14, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
    b.add(g, M(ax, S.r, 0), { flipNormals: true });
  }
  // ── details ── (flush on the flat nose / tail faces; plates & lamps never leave the cap)
  const capHalf = halfW(xF) - 0.025, RY = Math.PI / 2;
  const yHl = S.hl.y, xFront = xF, xRear = xA;
  set(0x0d0e0f, 0.5, K.plain);
  b.add(roundBox(Math.min(S.W * 0.42, 2 * capHalf - 2 * S.hl.w - 0.08), S.hl.h * 0.9, 0.012, 0.02), M(xFront + 0.002, yHl - 0.01, 0, 0, RY, 0));
  b.add(roundBox(Math.min(S.W * 0.5, 2 * capHalf - 0.2), 0.1, 0.012, 0.03), M(xFront + 0.002, S.bot + 0.23, 0, 0, RY, 0));
  for (const s of [-1, 1]) {
    const hw = Math.min(S.hl.w, capHalf - 0.1), z = s * Math.min(S.hl.z, capHalf - hw / 2);
    set(0x1d1f21, 0.22, K.plain, 0.6);
    b.add(roundBox(hw + 0.03, S.hl.h + 0.03, 0.012, 0.03), M(xFront + 0.002, yHl, z, 0, RY, 0));
    set(0xe8eef2, 0.05, K.head);
    b.add(roundBox(hw * 0.5, S.hl.h * 0.68, 0.012, 0.03), M(xFront + 0.006, yHl + S.hl.h * 0.05, z - s * hw * 0.17, 0, RY, 0));
    set(0xf2f0ea, 0.1, K.drl);
    b.add(new THREE.BoxGeometry(0.01, 0.018, hw * 0.86), M(xFront + 0.0075, yHl - S.hl.h * 0.38, z));
    set(0xd08a2a, 0.15, K.amber);
    b.add(new THREE.BoxGeometry(0.01, S.hl.h * 0.5, 0.05), M(xFront + 0.0075, yHl + S.hl.h * 0.05, z + s * hw * 0.36));
  }
  const tl = S.tl || { y: 0.9, h: 0.14, w: 0.18, z: 0.6 };
  if (!S.truck) for (const s of [-1, 1]) {
    const tw = Math.min(tl.w, capHalf - 0.1), z = s * Math.min(tl.z, capHalf - tw / 2);
    set(0x140404, 0.2, K.plain);
    b.add(roundBox(tw + 0.025, tl.h + 0.025, 0.012, 0.02), M(xRear - 0.002, tl.y, z, 0, RY, 0));
    set(0x7a0b08, 0.12, K.tail);
    b.add(roundBox(tw, tl.h, 0.012, 0.018), M(xRear - 0.006, tl.y, z, 0, RY, 0));
    set(0xdedede, 0.1, K.rev);
    b.add(new THREE.BoxGeometry(0.01, Math.min(0.05, tl.h * 0.3), Math.min(0.07, tw * 0.6)), M(xRear - 0.0075, tl.y - tl.h * 0.3, z));
  }
  // rear: glass on vertical tailgates (and the kei-truck cab back), high-mount brake light, bumper
  if (S.rearV || S.truck) {
    const yT = topY(xRear + 0.02) - 0.09, yBt = Math.max(beltY(xRear) + 0.06, (S.truck ? 1.12 : 0));
    set(0x07090a, 0.05, K.glass);
    b.add(roundBox(2 * capHalf - (S.truck ? 0.3 : 0.16), yT - yBt, 0.012, 0.06), M(xRear - 0.003, (yT + yBt) / 2, 0, 0, RY, 0));
    if (!S.truck) { set(0x5c0705, 0.15, K.brake); b.add(new THREE.BoxGeometry(0.01, 0.03, 0.3), M(xRear - 0.008, yT + 0.035, 0)); }
  } else if (S.rw) {
    set(0x5c0705, 0.15, K.brake);
    b.add(new THREE.BoxGeometry(0.05, 0.03, 0.3), M(S.rw[1] + 0.02, topY(S.rw[1] + 0.02) + 0.005, 0));
  }
  set(0x111213, 0.6, K.plain);
  if (!S.truck) b.add(roundBox(2 * capHalf - 0.04, 0.1, 0.012, 0.03), M(xRear - 0.002, S.bot + 0.2, 0, 0, RY, 0));
  // plates
  plate(b, xFront + 0.006, S.plateY, 1);
  if (!S.truck) plate(b, xRear - 0.006, S.plateY + 0.12, -1);
  // mirrors, door handles, seams, wipers, antenna
  for (const s of [-1, 1]) {
    const xm = S.cowl - 0.12, ym = beltY(xm) + 0.07, wz = halfW(xm);
    set(0x101010, 0.5, K.plain);
    b.add(new THREE.BoxGeometry(0.1, 0.04, 0.1), M(xm, ym, s * (wz + 0.03)));
    set(0xffffff, 0.34, K.paint);
    b.add(roundBox(0.11, 0.12, 0.17, 0.035), M(xm - 0.02, ym + 0.04, s * (wz + 0.12)));
    for (const xs2 of S.seams || []) {
      set(0x0c0c0c, 0.6, K.plain);
      const yb = botY(xs2) + 0.1, yt = beltY(xs2) - 0.01;
      b.add(new THREE.BoxGeometry(0.008, yt - yb, 0.004), M(xs2, (yb + yt) / 2, s * (halfW(xs2) + 0.001)));
      set(0xffffff, 0.34, K.paint);
      b.add(roundBox(0.14, 0.035, 0.02, 0.01), M(xs2 - 0.2, beltY(xs2) - 0.09, s * (halfW(xs2) + 0.006)));
    }
  }
  set(0x0b0b0b, 0.5, K.plain);
  for (const z of [-0.25, 0.3]) b.add(new THREE.BoxGeometry(0.03, 0.015, 0.55), M(S.cowl + 0.02, topY(S.cowl + 0.02) + 0.012, z, 0, 0.15, 0));
  if (!S.truck) b.add(roundBox(0.14, 0.05, 0.05, 0.02), M(Math.min(-0.9, S.wsTop - 1.2), topY(Math.min(-0.9, S.wsTop - 1.2)) + 0.035, 0));
  // kei truck bed
  if (S.truck) {
    const x0 = -S.L / 2, x1 = S.cabX - 0.04, yF = 0.68, hG = 0.29, w = S.W / 2;
    set(0x1a1a1a, 0.7, K.plain, 0.3);
    for (const z of [-0.38, 0.38]) b.add(new THREE.BoxGeometry(x1 - x0, 0.1, 0.08), M((x0 + x1) / 2, 0.46, z));
    set(0xffffff, 0.4, K.paint);
    b.add(new THREE.BoxGeometry(x1 - x0, 0.05, S.W - 0.02), M((x0 + x1) / 2, yF, 0));
    for (const s of [-1, 1]) b.add(new THREE.BoxGeometry(x1 - x0, hG, 0.03), M((x0 + x1) / 2, yF + hG / 2, s * (w - 0.015)));
    b.add(new THREE.BoxGeometry(0.03, hG, S.W - 0.02), M(x0 + 0.015, yF + hG / 2, 0));
    set(0x9a9c9c, 0.35, K.plain, 0.9);
    for (const s of [-1, 1]) cylAB(b, V(x1 - 0.03, yF, s * (w - 0.05)), V(x1 - 0.03, yF + 1.0, s * (w - 0.05)), 0.022, 6);
    cylAB(b, V(x1 - 0.03, yF + 1.0, -w + 0.03), V(x1 - 0.03, yF + 1.0, w - 0.03), 0.024, 6);
    cylAB(b, V(x1 - 0.03, yF + 0.34, -w + 0.05), V(x1 - 0.03, yF + 0.34, w - 0.05), 0.016, 6);
    for (let k = -2; k <= 2; k++) cylAB(b, V(x1 - 0.03, yF + 0.34, k * 0.22), V(x1 - 0.03, yF + 1.0, k * 0.22), 0.009, 4);
    set(0x7a0b08, 0.12, K.tail);
    for (const s of [-1, 1]) b.add(roundBox(0.03, 0.12, 0.2, 0.02), M(x0 - 0.01, 0.48, s * 0.58));
    set(0x141414, 0.6, K.plain);
    b.add(new THREE.BoxGeometry(0.06, 0.1, S.W - 0.1), M(x0 + 0.03, 0.36, 0));
    plate(b, x0 - 0.035, 0.5, -1);
    for (const ax of axles) {          // rear arch mud guards
      set(0x161616, 0.85, K.plain);
      if (ax < 0) for (const s of [-1, 1]) b.add(new THREE.CylinderGeometry(S.r + 0.05, S.r + 0.05, 0.18, 12, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2), M(ax, S.r, s * (w - 0.2)), { flipNormals: true });
    }
  }
  const g = b.build();
  return g;

  function plate(bb, x, y, dir) {
    set(0x222222, 0.5, K.plain);
    bb.add(new THREE.BoxGeometry(0.012, 0.18, 0.345), M(x - dir * 0.008, y, 0));
    const n = V(dir, 0, 0), w = 0.165, h = 0.0825;
    const pts = [V(x, y - h, -w), V(x, y - h, w), V(x, y + h, w), V(x, y + h, -w)];
    const uvs = dir > 0 ? [[1, 0], [0, 0], [0, 1], [1, 1]] : [[0, 0], [1, 0], [1, 1], [0, 1]];
    bb.set({ color: [1, 1, 1, 0.4] });
    for (const [a, c, d] of [[0, 1, 2], [0, 2, 3]]) {
      // per-vertex uv lives in pbr.zw → emit vertices individually
      const tri = [a, c, d];
      const A = pts[tri[0]], B = pts[tri[1]], C = pts[tri[2]];
      const fn = V(0, 0, 0).crossVectors(V(0, 0, 0).subVectors(B, A), V(0, 0, 0).subVectors(C, A));
      const order = fn.dot(n) < 0 ? [tri[0], tri[2], tri[1]] : tri;
      for (const k of order) { bb.set({ pbr: [0, K.plate, uvs[k][0], uvs[k][1]] }); bb.vert(pts[k], n); }
    }
  }
}

// ───────────────────────────── scooter + rider ───────────────────────────────
function buildScooter() {
  const b = new GeoBuilder({ color: 4, pbr: 4 });
  const set = (col, rough, kind, metal = 0) => { const c = Array.isArray(col) ? col : hexLin(col); b.set({ color: [c[0], c[1], c[2], rough], pbr: [metal, kind, 0, 0] }); };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  set(0xffffff, 0.35, K.paint);
  b.add(roundBox(0.12, 0.72, 0.44, 0.05), M(0.52, 0.72, 0, 0, 0, -0.32));          // front apron
  b.add(roundBox(0.62, 0.3, 0.36, 0.08), M(-0.42, 0.62, 0, 0, 0, 0.08));             // rear body
  b.add(roundBox(0.3, 0.12, 0.3, 0.05), M(0.62, 0.42, 0));                            // front fender
  set(0x1b1b1b, 0.7, K.plain);
  b.add(new THREE.BoxGeometry(0.55, 0.05, 0.34), M(0.12, 0.42, 0));                   // floorboard
  b.add(roundBox(0.7, 0.09, 0.3, 0.04), M(-0.3, 0.82, 0));                           // seat
  b.add(roundBox(0.6, 0.22, 0.16, 0.05), M(-0.55, 0.36, -0.08));                      // engine/swingarm
  set(0x9a9c9e, 0.3, K.plain, 1);
  cylAB(b, V(0.66, 0.27, 0.06), V(0.47, 1.0, 0.06), 0.022, 6); cylAB(b, V(0.66, 0.27, -0.06), V(0.47, 1.0, -0.06), 0.022, 6);
  cylAB(b, V(-0.62, 0.24, 0.1), V(-0.95, 0.3, 0.12), 0.035, 8);                       // muffler
  set(0x121212, 0.5, K.plain);
  cylAB(b, V(0.48, 1.06, -0.36), V(0.48, 1.06, 0.36), 0.02, 6);
  for (const s of [-1, 1]) { cylAB(b, V(0.47, 1.07, s * 0.25), V(0.44, 1.3, s * 0.3), 0.008, 4); b.add(roundBox(0.03, 0.07, 0.11, 0.015), M(0.44, 1.32, s * 0.31)); }
  set(0xeef2f5, 0.05, K.head); b.add(roundBox(0.04, 0.09, 0.2, 0.03), M(0.6, 0.98, 0, 0, 0, -0.3));
  set(0x7a0b08, 0.12, K.tail); b.add(roundBox(0.04, 0.06, 0.16, 0.02), M(-0.75, 0.74, 0));
  // rider
  const skin = 0xb98d6d, jacket = 0x23262b, jeans = 0x2e3d55, helmet = 0xd8d8d4;
  set(jeans, 0.9, K.plain);
  for (const s of [-1, 1]) {
    cylAB(b, V(-0.3, 0.92, s * 0.12), V(0.12, 0.88, s * 0.17), 0.075, 7);
    cylAB(b, V(0.12, 0.88, s * 0.17), V(0.2, 0.48, s * 0.16), 0.06, 7);
    set(0x151515, 0.8, K.plain); b.add(new THREE.BoxGeometry(0.24, 0.08, 0.1), M(0.25, 0.47, s * 0.16)); set(jeans, 0.9, K.plain);
  }
  set(jacket, 0.85, K.plain);
  b.add(roundBox(0.3, 0.58, 0.4, 0.1), M(-0.22, 1.2, 0, 0, 0, -0.28));
  for (const s of [-1, 1]) { cylAB(b, V(-0.12, 1.42, s * 0.21), V(0.15, 1.18, s * 0.27), 0.05, 6); cylAB(b, V(0.15, 1.18, s * 0.27), V(0.44, 1.08, s * 0.3), 0.045, 6); }
  set(skin, 0.7, K.plain); b.add(new THREE.SphereGeometry(0.06, 6, 5), M(-0.07, 1.53, 0));
  set(helmet, 0.25, K.plain); b.add(new THREE.SphereGeometry(0.145, 12, 9), M(-0.06, 1.66, 0));
  set(0x0b0d10, 0.05, K.glass); b.add(new THREE.SphereGeometry(0.147, 10, 6, -0.9, 1.8, 1.2, 0.7), M(-0.06, 1.66, 0, 0, Math.PI / 2, 0));
  // plate
  set(0xe8e8e8, 0.5, K.plain); b.add(new THREE.BoxGeometry(0.01, 0.1, 0.2), M(-0.82, 0.55, 0));
  return b.build();
}

// ───────────────────────────── wheel (unit radius, unit width) ───────────────
function buildWheel() {
  const b = new GeoBuilder({ color: 4, pbr: 4 });
  const set = (col, rough, metal = 0) => { const c = hexLin(col); b.set({ color: [c[0], c[1], c[2], rough], pbr: [metal, 0, 0, 0] }); };
  const lathe = (pts, seg = 20) => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg).rotateX(Math.PI / 2);
  set(0x151515, 0.88);
  b.add(lathe([[0.66, -0.47], [0.78, -0.5], [0.93, -0.49], [0.99, -0.42], [1.0, -0.25], [1.0, 0.25], [0.99, 0.42], [0.93, 0.49], [0.78, 0.5], [0.66, 0.47]]));
  set(0x8d9092, 0.3, 1);
  b.add(lathe([[0.66, 0.47], [0.64, 0.42], [0.2, 0.36], [0.16, 0.44], [0.0, 0.44]]));
  b.add(lathe([[0.0, -0.44], [0.6, -0.4], [0.66, -0.47]]));
  set(0x2a2c2e, 0.6, 0.5);
  b.add(new THREE.CylinderGeometry(0.6, 0.6, 0.02, 20).rotateX(Math.PI / 2), M(0, 0, 0.33));
  set(0x9da0a2, 0.28, 1);
  for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; b.add(new THREE.BoxGeometry(0.5, 0.09, 0.06), M(Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0.38, 0, 0, a)); }
  set(0x3a3c3e, 0.4, 0.8); b.add(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 12).rotateX(Math.PI / 2), M(0, 0, 0.44));
  return b.build();
}

// ───────────────────────────── helpers ───────────────────────────────────────
function hexLin(h) { const c = new THREE.Color(h); return [c.r, c.g, c.b]; }
function plateAtlas() {
  // rows: 0,1 private white/green · 2,3 kei yellow/black · 5 commercial · 6 scooter
  const rows = [['湘南', '300', 'さ', '12-34', '#f4f2ea', '#1f5b3a'], ['横浜', '531', 'ら', '・8-21', '#f4f2ea', '#1f5b3a'], ['湘南', '580', 'あ', '46-07', '#f2d23a', '#151515'],
    ['相模', '581', 'う', '・・39', '#f2d23a', '#151515'], ['湘南', '330', 'ほ', '77-02', '#f4f2ea', '#1f5b3a'], ['湘南', '400', 'す', '10-55', '#f4f2ea', '#1f5b3a'],
    ['鎌倉市', '', 'ろ', '2 85', '#f6f6f6', '#2a4fa0'], ['湘南', '500', 'の', '63-18', '#f4f2ea', '#1f5b3a']];
  return canvasTex(512, 2048, (g, w, h) => {
    const rh = h / 8;
    rows.forEach(([area, cls, kana, num, bg, fg], i) => {
      const y0 = i * rh;
      g.fillStyle = '#333'; g.fillRect(0, y0, w, rh);
      g.fillStyle = bg; roundRectPath(g, 8, y0 + 8, w - 16, rh - 16, 22); g.fill();
      g.strokeStyle = fg; g.lineWidth = 6; roundRectPath(g, 20, y0 + 20, w - 40, rh - 40, 16); g.stroke();
      g.fillStyle = fg; g.textBaseline = 'middle';
      g.font = 'bold 56px "Hiragino Sans", "Yu Gothic", sans-serif'; g.textAlign = 'center';
      g.fillText(`${area} ${cls}`, w / 2, y0 + 70);
      g.font = 'bold 48px "Hiragino Sans", sans-serif'; g.fillText(kana, 62, y0 + 170);
      g.font = 'bold 120px "Helvetica Neue", Arial, sans-serif'; g.fillText(num, w / 2 + 30, y0 + 172);
    });
  });
}
function roundRectPath(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
