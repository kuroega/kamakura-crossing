// ─────────────────────────────────────────────────────────────────────────────
//  world/track — Enoden single track along X through 鎌倉高校前1号踏切
//   rails (40kgN-like profile, polished running band, 25 m jointed with fishplates),
//   PC sleepers, rust-stained ballast bed + real 3D crushed stones near the crossing,
//   crossing deck (concrete panels, flangeways, rubber fillers, asphalt approaches),
//   fastenings, cable trough, track fences (galvanized bar fence N, concrete
//   balustrade / pipe fence S), yellow anti-trespass mats, weeds, line-side posts.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  positionWorld, vec3, float, mix, clamp, abs, max, mx_noise_float, mx_fractal_noise_float
} from 'three/tsl';
import {
  Mesher, sweep, framesX, cap, stations, derive, rockGeometry, instanced, walkable, hash2, sstep
} from './track/kit.js';

export async function build(ctx) {
  const { cfg, geom, mat } = ctx;
  const T = cfg.TRACK, C = cfg.CROSSING;
  const rnd = geom.rng(20261216);
  const root = new THREE.Group(); root.name = 'world/track';

  const RZ = T.gauge / 2 + 0.032;            // rail centre |z| (head half width 32 mm)
  const DX = C.x1;                            // deck half length along x (5.2)
  const XE = T.xMax;                          // 800
  const SLEEPER_Y = T.sleeperTopY;            // −0.155
  const pw = positionWorld;

  // ── materials ────────────────────────────────────────────────────────────
  const rustN = mx_fractal_noise_float(pw.mul(vec3(2.2, 4.5, 2.2)), 3, 2.0, 0.5, 1.0);
  const mBallast = derive(mat('ballast'), 'ballast-track', {
    color: (c) => {
      const az = abs(pw.z);
      const between = sstep(0.66, 0.42, az);
      const nearRail = sstep(0.34, 0.0, abs(az.sub(RZ)));
      const n = mx_fractal_noise_float(pw.mul(0.8), 3, 2.0, 0.5, 1.0);
      const rust = clamp(between.mul(0.6).add(nearRail.mul(0.45)).add(n.mul(0.4)).add(0.1), 0, 1);
      const oil = sstep(16.0, 6.0, abs(pw.x)).mul(between).mul(0.22);
      return c.mul(mix(vec3(0.95, 0.95, 0.95), vec3(1.26, 0.84, 0.6), rust)).mul(float(1).sub(oil));
    }
  });
  const mSleeper = derive(mat('sleeper-concrete'), 'sleeper-stained', {
    color: (c) => {
      const az = abs(pw.z);
      const seat = sstep(0.40, 0.50, az).mul(sstep(0.84, 0.68, az));
      const n = mx_fractal_noise_float(pw.mul(vec3(3.0, 3.0, 1.4)), 3, 2.0, 0.5, 1.0);
      const rust = clamp(seat.mul(0.7).add(n.mul(0.45)).add(0.3), 0, 1);
      return c.mul(mix(vec3(0.9, 0.9, 0.88), vec3(1.12, 0.74, 0.52), rust));
    }
  });
  const rustMask = sstep(0.18, 0.62, rustN.add(sstep(0.55, 0.05, pw.y.add(0.1)).mul(0.35)));
  const zincMask = sstep(0.2, 0.7, mx_noise_float(pw.mul(vec3(5.0, 1.2, 5.0))));
  const mGalv = derive(mat('steel-galvanized'), 'galv-weathered', {
    color: (c) => mix(mix(c.mul(0.7), vec3(0.34, 0.34, 0.32), zincMask.mul(0.5)), vec3(0.15, 0.07, 0.033).mul(rustN.mul(0.35).add(0.9)), rustMask.mul(0.7)),
    rough: (r) => mix(max(max(r, float(0.62)), zincMask.mul(0.8)), float(0.9), rustMask),
    metal: (k) => mix(k.mul(float(0.55).sub(zincMask.mul(0.25))), float(0.2), rustMask)
  });
  const mConcW = derive(mat('concrete-weathered'), 'concrete-trackside', {
    color: (c) => {
      const streak = sstep(0.12, 0.6, mx_noise_float(vec3(pw.x.mul(6.0), pw.y.mul(0.7), pw.z.mul(6.0))));
      const splash = sstep(0.35, -0.45, pw.y).mul(0.32);
      return c.mul(float(1).sub(streak.mul(0.2)).sub(splash)).mul(vec3(1.0, 0.99, 0.96));
    }
  });
  const mDeck = mat('concrete');
  const mAsph = mat('asphalt');
  const mRubber = mat('rubber-black');
  const mRailHead = mat('rail-head');
  const mRail = mat('rail-steel');
  const mRusty = mat('steel-rusty');
  const mGravel = derive(mat('gravel'), 'gravel-track', {
    color: (c) => c.mul(mix(vec3(0.9, 0.86, 0.8), vec3(1.05, 0.93, 0.8), sstep(-0.3, 0.6, mx_noise_float(pw.mul(0.7)))))
  });
  const mYellow = derive(mat('paint-yellow', { roughness: 0.74 }), 'mat-yellow', {
    color: (c) => c.mul(mix(vec3(1, 1, 1), vec3(0.62, 0.55, 0.42), sstep(0.0, 0.8, mx_fractal_noise_float(pw.mul(3.0), 3, 2.0, 0.5, 1.0)).mul(0.8)))
  });
  const mStone = new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0 });
  mStone.name = 'ballast-stone';
  mStone.colorNode = vec3(mx_noise_float(pw.mul(41.0)).mul(0.13).add(0.9));
  const mWeed = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  mWeed.name = 'weed';
  mWeed.colorNode = vec3(1, 1, 1);

  const B = new geom.Batcher({ castShadow: false, receiveShadow: true });

  // ── rails ────────────────────────────────────────────────────────────────
  const HEAD = [[-0.022, -0.0016], [-0.012, -0.0005], [0, 0], [0.012, -0.0005], [0.022, -0.0016]];
  const BODY = [[0.022, -0.0016], [0.0275, -0.0038], [0.0305, -0.0085], [0.032, -0.015], [0.032, -0.034], [0.026, -0.040],
    [0.012, -0.046], [0.0085, -0.052], [0.0075, -0.060], [0.0075, -0.106], [0.0095, -0.114], [0.016, -0.120],
    [0.055, -0.1275], [0.061, -0.1295], [0.061, -0.140], [-0.061, -0.140], [-0.061, -0.1295], [-0.055, -0.1275],
    [-0.016, -0.120], [-0.0095, -0.114], [-0.0075, -0.106], [-0.0075, -0.060], [-0.0085, -0.052], [-0.012, -0.046],
    [-0.026, -0.040], [-0.032, -0.034], [-0.032, -0.015], [-0.0305, -0.0085], [-0.0275, -0.0038], [-0.022, -0.0016]];
  const OUTLINE = [...HEAD.slice(0, -1), ...BODY.slice(0, -1)];
  const joints = [];
  for (let k = -40; k <= 40; k++) { const x = 12.5 + 25 * k; if (x > T.xMin + 1 && x < XE - 1) joints.push(x); }
  const bounds = [T.xMin, ...joints, XE];
  const Mh = new Mesher(), Mr = new Mesher(), Mfp = new Mesher();
  for (const zr of [-RZ, RZ]) {
    for (let i = 0; i < bounds.length - 1; i++) {
      const xa = bounds[i] + (i > 0 ? 0.004 : 0), xb = bounds[i + 1] - (i < bounds.length - 2 ? 0.004 : 0);
      const fr = framesX([xa, xb], 0, zr);
      sweep(Mh, HEAD, fr, { crease: 60 });
      sweep(Mr, BODY, fr, { crease: 32 });
      cap(Mr, OUTLINE, fr[0], -1); cap(Mr, OUTLINE, fr[1], 1);
    }
    // fishplates (joint bars) both sides of the web
    for (const xj of joints) {
      const fr = framesX([xj - 0.28, xj + 0.28], 0, zr);
      const out = [[0.0075, -0.050], [0.031, -0.054], [0.031, -0.110], [0.0075, -0.114]];
      const inn = [[-0.031, -0.054], [-0.0075, -0.050], [-0.0075, -0.114], [-0.031, -0.110]];
      sweep(Mfp, out, fr, { closed: true, caps: true, crease: 20 });
      sweep(Mfp, inn, fr, { closed: true, caps: true, crease: 20 });
    }
  }
  const railHead = new THREE.Mesh(Mh.geometry(), mRailHead); railHead.name = 'rail-head';
  railHead.receiveShadow = true;
  const railBody = new THREE.Mesh(Mr.geometry(), mRail); railBody.name = 'rail-body';
  railBody.castShadow = true; railBody.receiveShadow = true;
  root.add(railHead, railBody);
  B.add(Mfp.geometry(), mRail);
  // bolts (near only): hex heads one side, nuts + thread the other
  const hex = new THREE.CylinderGeometry(0.0145, 0.0145, 0.017, 6).rotateX(Math.PI / 2);
  const thread = new THREE.CylinderGeometry(0.0085, 0.0085, 0.028, 6).rotateX(Math.PI / 2);
  for (const xj of joints) {
    if (Math.abs(xj) > 160) continue;
    for (const zr of [-RZ, RZ]) for (const dx of [-0.2, -0.07, 0.07, 0.2]) {
      B.add(hex, mRail, { position: [xj + dx, -0.082, zr + 0.039], rotation: [0, 0, rnd() * 1.0] });
      B.add(hex, mRail, { position: [xj + dx, -0.082, zr - 0.039], rotation: [0, 0, rnd() * 1.0] });
      B.add(thread, mRail, { position: [xj + dx, -0.082, zr - 0.058] });
    }
  }

  // ── sleepers ─────────────────────────────────────────────────────────────
  const sleeperGeo = (() => {
    const M = new Mesher();
    const prof = [[-0.095, -0.008], [-0.087, 0], [0.087, 0], [0.095, -0.008], [0.118, -0.16], [-0.118, -0.16]];
    const zs = [-1.0, -0.33, 0.33, 1.0];
    const fr = zs.map((z) => ({ o: [0, 0, z], r: [-1, 0, 0], u: [0, 1, 0], t: [0, 0, 1], d: z }));
    const pf = (fi) => {
      const mid = fi === 1 || fi === 2;
      return prof.map(([s, t]) => [s * (mid ? 0.9 : 1), t > -0.1 && mid ? t - 0.012 : t]);
    };
    sweep(M, pf, fr, { closed: true, caps: true, crease: 30 });
    return M.geometry();
  })();
  const sleeperX = [];           // [x] of near sleepers (for stone / clip placement)
  const near = [], far = [];
  for (const sgn of [-1, 1]) {
    for (let k = 0; ; k++) {
      const x = sgn * (DX + 0.25 + k * T.sleeperSpacing) + (rnd() - 0.5) * 0.035;
      if (Math.abs(x) > XE - 0.3) break;
      if (Math.abs(x) < 150) {
        near.push({ p: [x, SLEEPER_Y - rnd() * 0.006, (rnd() - 0.5) * 0.035], r: [(rnd() - 0.5) * 0.006, (rnd() - 0.5) * 0.016, (rnd() - 0.5) * 0.004] });
        sleeperX.push(x);
      } else far.push({ p: [x, SLEEPER_Y, 0], r: [0, (rnd() - 0.5) * 0.01, 0] });
    }
  }
  sleeperX.sort((a, b) => a - b);
  root.add(instanced(sleeperGeo, mSleeper, near, { name: 'sleepers' }));
  const sleeperQuad = new THREE.PlaneGeometry(0.19, 2.0).rotateX(-Math.PI / 2);
  root.add(instanced(sleeperQuad, mSleeper, far, { name: 'sleepers-far' }));
  const onSleeper = (x, pad = 0.115) => {
    let lo = 0, hi = sleeperX.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sleeperX[m] < x) lo = m + 1; else hi = m; }
    for (const i of [lo - 1, lo]) if (i >= 0 && Math.abs(sleeperX[i] - x) < pad) return true;
    return false;
  };

  // rail pads + fastenings (clips on cast shoulders) near the crossing
  const pads = [], clips = [];
  for (const x of sleeperX) {
    if (Math.abs(x) > 60) continue;
    for (const zr of [-RZ, RZ]) {
      pads.push({ p: [x, SLEEPER_Y + 0.0075, zr] });
      if (Math.abs(x) < 30) { clips.push({ p: [x, SLEEPER_Y, zr], r: [0, 0, 0] }); clips.push({ p: [x, SLEEPER_Y, zr], r: [0, Math.PI, 0] }); }
    }
  }
  root.add(instanced(new THREE.BoxGeometry(0.17, 0.015, 0.135), mRubber, pads, { name: 'rail-pads' }));
  const clipGeo = (() => {
    const pts = [[-0.034, 0.02, 0.128], [-0.04, 0.046, 0.1], [-0.022, 0.044, 0.074], [0.0, 0.031, 0.059], [0.022, 0.044, 0.074], [0.04, 0.046, 0.1], [0.034, 0.02, 0.128]]
      .map((p) => new THREE.Vector3(...p));
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.0075, 3, false);
    const shoulder = new THREE.BoxGeometry(0.06, 0.036, 0.05).translate(0, 0.018, 0.108);
    const ins = new THREE.BoxGeometry(0.05, 0.012, 0.024).translate(0, 0.031, 0.072);
    for (const g of [tube, shoulder, ins]) { g.deleteAttribute('uv'); }
    return mergeGeometries([tube.toNonIndexed(), shoulder.toNonIndexed(), ins.toNonIndexed()]);
  })();
  root.add(instanced(clipGeo, mRusty, clips, { name: 'fastenings' }));

  // ── ballast bed + formation ──────────────────────────────────────────────
  const BED = [[-2.05, -0.45], [-1.78, -0.335], [-1.5, -0.215], [-1.32, -0.181], [-1.0, -0.177], [-0.62, -0.175], [-0.3, -0.177],
    [0, -0.178], [0.3, -0.177], [0.62, -0.175], [1.0, -0.177], [1.32, -0.181], [1.5, -0.215], [1.78, -0.335], [2.05, -0.45]];
  const bedY = (z) => {
    if (z <= BED[0][0]) return BED[0][1];
    for (let i = 1; i < BED.length; i++) if (z <= BED[i][0]) { const [z0, y0] = BED[i - 1], [z1, y1] = BED[i]; return y0 + (y1 - y0) * (z - z0) / (z1 - z0); }
    return BED[BED.length - 1][1];
  };
  const Mb = new Mesher(), Mg = new Mesher();
  const NORTH_F = [[-3.36, -0.47], [-3.0, -0.455], [-2.62, -0.462], [-2.3, -0.452], [-2.05, -0.45]];
  const SOUTH_F = [[2.05, -0.45], [2.32, -0.465]];
  for (const [a, b] of [[T.xMin, -DX], [DX, XE]]) {
    const xs = stations(a, b, 0.8, 60, 0.12, 30);
    const fr = framesX(xs);
    sweep(Mb, (fi, f) => {
      const x = f.o[0]; if (Math.abs(x) > 150) return BED;
      const xi = Math.round(x * 10);
      return BED.map(([z, y], j) => {
        if (j === 0 || j === BED.length - 1) return [z + (hash2(xi, j) - 0.5) * 0.06, y];
        const top = Math.abs(z) < 1.4;
        return [z + (top ? 0 : (hash2(xi, j + 40) - 0.5) * 0.05), y + (hash2(xi, j) - 0.5) * (top ? 0.016 : 0.04)];
      });
    }, fr, { crease: 25 });
    sweep(Mg, NORTH_F, fr, { crease: 40 });
    sweep(Mg, SOUTH_F, fr, { crease: 40 });
  }
  const bed = new THREE.Mesh(Mb.geometry(), mBallast); bed.name = 'ballast-bed'; bed.receiveShadow = true;
  const form = new THREE.Mesh(Mg.geometry(), mGravel); form.name = 'formation'; form.receiveShadow = true;
  root.add(bed, form);

  // ── 3D crushed stones near the crossing ──────────────────────────────────
  const stoneGeos = [rockGeometry(geom.rng(11), 0, 0.62), rockGeometry(geom.rng(23), 0, 0.75), rockGeometry(geom.rng(37), 1, 0.66)];
  const stones = [[], [], []];
  const zones = [[DX, 14, 200], [14, 34, 40], [34, 70, 10]];   // [|x| from, to, stones / m²]
  const matZone = (x, z) => Math.abs(x) > DX && Math.abs(x) < 6.45 && Math.abs(z) < 1.5;
  for (const [x0, x1, dens] of zones) {
    const n = Math.round(dens * (x1 - x0) * 2 * 4.1);
    for (let i = 0; i < n; i++) {
      const x = (rnd() < 0.5 ? -1 : 1) * (x0 + rnd() * (x1 - x0));
      const z = (rnd() * 2 - 1) * 2.06;
      if (matZone(x, z)) continue;
      const dz = Math.abs(Math.abs(z) - RZ);
      if (dz < 0.072) continue;
      const az = Math.abs(z);
      const size = 0.018 + rnd() * rnd() * 0.034;
      let y = bedY(z);
      if (az < 1.0 && onSleeper(x)) { if (rnd() > 0.06) continue; y = SLEEPER_Y; }
      y += size * (0.05 + rnd() * 0.3);
      const between = az < 0.5 ? 1 : 0, nearR = dz < 0.3 ? 1 : 0;
      const g = 0.36 + rnd() * 0.2 + (rnd() < 0.05 ? 0.14 : 0);
      let c = [g * (1.04 + rnd() * 0.08), g * 0.985, g * (0.86 + rnd() * 0.08)];
      const rust = Math.min(1, (between * 0.6 + nearR * 0.35 + (az > 1.4 ? 0.05 : 0.15)) * (0.5 + rnd() * 0.8));
      const rc = [0.5 * (0.75 + rnd() * 0.4), 0.33 * (0.75 + rnd() * 0.35), 0.22 * (0.75 + rnd() * 0.3)];
      c = c.map((v, k) => v + (rc[k] - v) * rust);
      const kind = rnd() < 0.08 ? 2 : (rnd() < 0.5 ? 0 : 1);
      stones[kind].push({ p: [x, y, z], r: [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28], s: [size * (0.8 + rnd() * 0.4), size, size * (0.8 + rnd() * 0.4)], c });
    }
  }
  stones.forEach((list, k) => root.add(instanced(stoneGeos[k], mStone, list, { name: `ballast-stones-${k}` })));

  // ── crossing deck ────────────────────────────────────────────────────────
  {
    const Md = new Mesher(), Ma = new Mesher(), Mu = new Mesher();
    Md.box(0, -0.325, 0, 2 * DX, 0.35, C.z1 * 2, { skipBottom: true });      // deck body (end faces show above ballast)
    const FW = 0.065, HW = 0.032;                                            // flangeway, rail head half width
    const zi = RZ - HW - FW;                                                  // inner panel half width (0.4685)
    const zo0 = RZ + HW + 0.015, zo1 = 1.30;                                  // outer panels
    const panel = (z0, z1) => [[z0, -0.15], [z0, -0.007], [z0 + 0.007, 0], [z1 - 0.007, 0], [z1, -0.007], [z1, -0.15]];
    const nP = 10, L = (2 * DX) / nP;
    for (let i = 0; i < nP; i++) {
      const xa = -DX + i * L + 0.003, xb = -DX + (i + 1) * L - 0.003;
      const fr = framesX([xa, xb]);
      for (const [z0, z1] of [[-zi, zi], [zo0, zo1], [-zo1, -zo0]]) sweep(Md, panel(z0, z1), fr, { closed: true, caps: true, crease: 20 });
    }
    for (const s of [-1, 1]) {
      Ma.box(0, -0.075, s * (zo1 + (C.z1 - zo1) / 2), 2 * DX, 0.15, C.z1 - zo1, { skipBottom: true });
      Mu.box(0, -0.077, s * (RZ + HW + 0.0075), 2 * DX, 0.146, 0.015, { skipBottom: true });          // outer rubber filler
      Mu.box(0, -0.052, s * (RZ - HW - FW / 2 + 0.006), 2 * DX, 0.014, FW + 0.012, { skipBottom: true }); // flangeway bottom
    }
    B.add(Md.geometry(), mDeck); B.add(Ma.geometry(), mAsph); B.add(Mu.geometry(), mRubber);
    const Mw = new Mesher(); Mw.face([-DX, 0, C.z1], [DX, 0, C.z1], [DX, 0, C.z0], [-DX, 0, C.z0]);
    walkable(ctx, root, Mw, 'concrete');
  }

  // ── yellow anti-trespass mats (踏切侵入防止マット) ───────────────────────
  {
    const M = new Mesher();
    const pyr = (cx, cy, cz, b, h) => {
      const a = [cx, cy + h, cz], q = [[cx - b, cy, cz - b], [cx + b, cy, cz - b], [cx + b, cy, cz + b], [cx - b, cy, cz + b]];
      for (let i = 0; i < 4; i++) {
        const p0 = q[i], p1 = q[(i + 1) % 4];
        const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [a[0] - p0[0], a[1] - p0[1], a[2] - p0[2]];
        let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
        const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        // outward check (away from the pyramid axis)
        const mx = (p0[0] + p1[0]) / 2 - cx, mz = (p0[2] + p1[2]) / 2 - cz;
        const flip = nx * mx + nz * mz < 0;
        const i0 = M.v(...p0, flip ? -nx : nx, flip ? -ny : ny, flip ? -nz : nz, 0, 0);
        const i1 = M.v(...p1, flip ? -nx : nx, flip ? -ny : ny, flip ? -nz : nz, 1, 0);
        const i2 = M.v(...a, flip ? -nx : nx, flip ? -ny : ny, flip ? -nz : nz, 0.5, 1);
        if (flip) M.tri(i0, i2, i1); else M.tri(i0, i1, i2);
      }
    };
    for (const s of [-1, 1]) {
      const xa = s > 0 ? DX + 0.06 : -DX - 1.16, xb = xa + 1.1;
      for (const [z0, z1] of [[-1.36, -0.64], [-0.47, 0.47], [0.64, 1.36]]) {
        const top = -0.137;
        M.box((xa + xb) / 2, top - 0.019, (z0 + z1) / 2, xb - xa, 0.038, z1 - z0, { skipBottom: true });
        const nx = 12, nz = Math.max(2, Math.round((z1 - z0) / 0.092));
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const cx = xa + (i + 0.5) * (xb - xa) / nx, cz = z0 + (j + 0.5) * (z1 - z0) / nz;
          pyr(cx, top, cz, 0.026, 0.06 + rnd() * 0.012);
        }
      }
    }
    B.add(M.geometry(), mYellow);
  }

  // ── fences ───────────────────────────────────────────────────────────────
  const xRunsN = [[DX + 0.05, 200], [-146, -DX - 0.05]];        // north (station x∈[−222,−150] excluded)
  const BAR_FENCE = 120;                                        // bar fence near, pipe fence beyond
  const xRunsS = [[DX + 0.05, XE - 2], [-XE + 2, -DX - 0.05]];   // south
  const ZN = -3.45, ZS = 2.33;
  const northPipes = [];
  // north: galvanized vertical-bar fence on a concrete curb wall
  {
    const M = new Mesher();
    M.box(0, 0.56, 0, 0.06, 1.12, 0.06);
    M.box(0, 1.135, 0, 0.075, 0.03, 0.075);
    M.box(1.0, 1.06, 0, 2.0, 0.04, 0.035);
    M.box(1.0, 0.115, 0, 2.0, 0.035, 0.03);
    for (let k = 1; k <= 17; k++) M.box(k * 2.0 / 18, 0.59, 0, 0.016, 0.92, 0.016, { skipTop: true, skipBottom: true });
    const spanGeo = M.geometry();
    const spans = [];
    const W = new Mesher();
    for (const [a, b] of xRunsN) {
      W.box((a + b) / 2, -0.19, ZN, b - a, 0.62, 0.22, { skipBottom: true });
      const dir = a > 0 ? 1 : -1, x0 = dir > 0 ? a + 0.05 : b - 0.05, len = b - a - 0.1;
      const n = Math.floor(len / 2.0);
      let i = 0;
      for (; i < n; i++) { if (Math.abs(x0 + dir * i * 2.0) > BAR_FENCE) break; spans.push({ p: [x0 + dir * i * 2.0, 0.12, ZN], r: [0, dir > 0 ? 0 : Math.PI, 0] }); }
      for (let x = Math.abs(x0 + dir * i * 2.0); x < Math.abs(dir > 0 ? b : a) - 2.5; x += 2.5) northPipes.push({ p: [dir * x, 0.12, ZN], r: [0, dir > 0 ? 0 : Math.PI, 0] });
      const xe = x0 + dir * Math.min(i, n) * 2.0;
      const P = new Mesher(); P.box(0, 0.56, 0, 0.06, 1.12, 0.06); P.box(0, 1.135, 0, 0.075, 0.03, 0.075);
      B.add(P.geometry(), mGalv, { position: [xe, 0.12, ZN] });
      ctx.addCollider({ type: 'box', min: [a, -0.6, ZN - 0.13], max: [b, 1.3, ZN + 0.13] });
    }
    root.add(instanced(spanGeo, mGalv, spans, { castShadow: true, name: 'fence-north' }));
    B.add(W.geometry(), mConcW);
  }
  // south: concrete balustrade near the crossing, galvanized pipe fence further out
  {
    const NEAR = 120;
    const M = new Mesher();
    M.box(0, 0.5, 0, 0.15, 1.0, 0.15);
    M.box(1.0, 0.935, 0, 2.0, 0.13, 0.17);
    M.box(1.0, 0.62, 0, 2.0, 0.07, 0.08);
    M.box(1.0, 0.34, 0, 2.0, 0.07, 0.08);
    const balGeo = M.geometry();
    const P = new Mesher();
    const pipe = (x0, y0, x1, y1, r) => new THREE.CylinderGeometry(r, r, Math.hypot(x1 - x0, y1 - y0), 4, 1, true);
    const post = pipe(0, 0, 0, 1.06, 0.024).translate(0, 0.53, 0);
    const r1 = pipe(0, 0, 2.5, 0, 0.021).rotateZ(Math.PI / 2).translate(1.25, 0.56, 0);
    const r2 = pipe(0, 0, 2.5, 0, 0.021).rotateZ(Math.PI / 2).translate(1.25, 1.0, 0);
    const pipeGeo = mergeGeometries([post, r1, r2].map((g) => { g.deleteAttribute('uv'); return g.toNonIndexed(); }));
    const bal = [], pipes = [...northPipes];
    const W = new Mesher();
    for (const [a, b] of xRunsS) {
      W.box((a + b) / 2, -0.25, ZS, b - a, 0.5, 0.26, { skipBottom: true });
      const dir = a > 0 ? 1 : -1;
      const x0 = dir > 0 ? a + 0.42 : b - 0.42;
      for (let i = 0; ; i++) {
        const x = x0 + dir * i * 2.0;
        if (Math.abs(x) > NEAR) break;
        bal.push({ p: [x, 0, ZS], r: [0, dir > 0 ? 0 : Math.PI, 0] });
      }
      for (let x = NEAR + 2.0; x < Math.abs(dir > 0 ? b : a) - 2.5; x += 2.5) pipes.push({ p: [dir * x, 0, ZS], r: [0, dir > 0 ? 0 : Math.PI, 0] });
      // massive end block at the crossing (r07)
      const ex = dir * (DX + 0.27);
      W.box(ex, 0.33, ZS + 0.02, 0.46, 1.66, 0.42);
      ctx.addCollider({ type: 'box', min: [a, -0.6, ZS - 0.15], max: [b, 1.1, ZS + 0.15] });
    }
    root.add(instanced(balGeo, mConcW, bal, { castShadow: true, name: 'balustrade-south' }));
    root.add(instanced(pipeGeo, mGalv, pipes, { castShadow: true, name: 'pipefence-south' }));
    B.add(W.geometry(), mConcW);
  }

  // ── cable trough (north side) ────────────────────────────────────────────
  {
    const W = new Mesher(); const lids = [];
    for (const [a, b] of xRunsN) {
      W.box((a + b) / 2, -0.515, -3.14, b - a, 0.2, 0.34, { skipBottom: true });
      for (let x = a + 0.3; x < b - 0.3; x += 0.6) if (Math.abs(x) < 120) lids.push({ p: [x, -0.395, -3.14], r: [0, (rnd() - 0.5) * 0.01, 0] });
    }
    B.add(W.geometry(), mConcW);
    root.add(instanced(new THREE.BoxGeometry(0.594, 0.04, 0.33), mDeck, lids, { name: 'trough-lids' }));
  }

  // ── weeds in the ballast edges / fence bases ─────────────────────────────
  {
    const r = geom.rng(77);
    const M = new Mesher();
    for (let b = 0; b < 9; b++) {
      const a = (b / 9) * Math.PI * 2 + r() * 0.5, d = 0.02 + r() * 0.05;
      const bx = Math.cos(a) * d, bz = Math.sin(a) * d, h = 0.09 + r() * 0.2, lean = 0.04 + r() * 0.1;
      const w = 0.008 + r() * 0.008, tx = bx + Math.cos(a) * lean, tz = bz + Math.sin(a) * lean;
      const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
      const n = [Math.cos(a) * 0.4, 0.9, Math.sin(a) * 0.4];
      const i0 = M.v(bx - px, 0, bz - pz, ...n, 0, 0), i1 = M.v(bx + px, 0, bz + pz, ...n, 1, 0), i2 = M.v(tx, h, tz, ...n, 0.5, 1);
      M.tri(i0, i1, i2);
    }
    const tuftGeo = M.geometry();
    const list = [];
    const put = (x, z, y) => {
      const t = r();
      const c = t < 0.5 ? [0.36 + r() * 0.08, 0.31 + r() * 0.06, 0.19 + r() * 0.04] : t < 0.82 ? [0.25, 0.28 + r() * 0.05, 0.14] : [0.15, 0.22 + r() * 0.06, 0.09];
      list.push({ p: [x, y, z], r: [0, r() * 6.3, 0], s: 0.45 + r() * 0.7, c });
    };
    for (let i = 0; i < 750; i++) {
      const x = (r() < 0.5 ? -1 : 1) * (DX + 1.3 + Math.pow(r(), 1.6) * 140);
      const t = r();
      if (t < 0.35) put(x + r() * 0.3, -3.28 + r() * 0.12, -0.455);            // north fence base
      else if (t < 0.55) put(x, 2.12 + r() * 0.06, -0.455);                     // south wall base
      else if (t < 0.85) { const z = (r() < 0.5 ? -1 : 1) * (1.75 + r() * 0.35); put(x, z, bedY(z) - 0.01); }   // ballast toes
      else { const z = (r() * 2 - 1) * 1.3; if (!onSleeper(x, 0.13) && Math.abs(Math.abs(z) - RZ) > 0.1) put(x, z, bedY(z) - 0.01); }
    }
    root.add(instanced(tuftGeo, mWeed, list, { name: 'weeds' }));
  }

  // ── line-side posts: km post, gradient post ──────────────────────────────
  {
    const tex = geom.canvasTexture(256, 128, (g, w, h) => {
      g.fillStyle = '#e9e7e0'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#151515'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('4', 64, 44); g.font = 'bold 34px sans-serif'; g.fillText('8', 64, 98);
      g.fillRect(36, 70, 56, 4);
      g.font = 'bold 40px sans-serif'; g.fillText('Lv', 192, 40);
      g.lineWidth = 5; g.beginPath(); g.moveTo(140, 110); g.lineTo(244, 80); g.stroke();
      g.globalAlpha = 0.25; g.fillStyle = '#5a4a30';
      const sr = geom.rng(4308); for (let i = 0; i < 300; i++) g.fillRect(sr() * w, sr() * h, 2, 2);
    });
    const mLabel = new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.85 }); mLabel.name = 'trackside-label';
    const mPost = mat('paint-white-metal', { roughness: 0.82, color: 0xdedbd2 });
    const L = new Mesher();
    const label = (x, y, z, w, h, u0, u1, facing) => {
      const n = [0, 0, facing]; const s = facing;
      const a = L.v(x - s * w / 2, y - h / 2, z, ...n, u0, 0), b = L.v(x + s * w / 2, y - h / 2, z, ...n, u1, 0);
      const c = L.v(x + s * w / 2, y + h / 2, z, ...n, u1, 1), d = L.v(x - s * w / 2, y + h / 2, z, ...n, u0, 1);
      L.idx.push(a, b, c, a, c, d);
    };
    // km post on the north formation
    B.add(geom.boxGeometryMeters(0.13, 0.62, 0.13), mPost, { position: [-41.0, -0.16, -2.55] });
    label(-41.0, -0.02, -2.55 + 0.066, 0.12, 0.24, 0.02, 0.48, 1);
    label(-41.0, -0.02, -2.55 - 0.066, 0.12, 0.24, 0.02, 0.48, -1);
    // gradient post (勾配標) with a board
    B.add(geom.boxGeometryMeters(0.1, 0.9, 0.1), mPost, { position: [57.5, -0.02, -2.55] });
    B.add(geom.boxGeometryMeters(0.42, 0.2, 0.03), mPost, { position: [57.5, 0.36, -2.55] });
    label(57.5, 0.36, -2.55 + 0.016, 0.4, 0.19, 0.52, 0.98, 1);
    label(57.5, 0.36, -2.55 - 0.016, 0.4, 0.19, 0.52, 0.98, -1);
    // second km post south side, further east
    B.add(geom.boxGeometryMeters(0.13, 0.62, 0.13), mPost, { position: [141.0, -0.16, 2.12] });
    label(141.0, -0.02, 2.12 - 0.066, 0.12, 0.24, 0.02, 0.48, -1);
    const lab = new THREE.Mesh(L.geometry(), mLabel); lab.receiveShadow = true; lab.name = 'trackside-labels';
    root.add(lab);
  }

  // ── walk strip along the track (between the fences) ──────────────────────
  {
    const prof = [[-3.32, -0.45], [-2.05, -0.45], [-1.35, -0.165], [1.35, -0.165], [2.05, -0.45], [2.2, -0.45]];
    const M = new Mesher();
    for (const [a, b] of [[-300, -DX], [DX, 300]]) {
      const xs = []; for (let x = a; x < b; x += 20) xs.push(x); xs.push(b);
      sweep(M, prof, framesX(xs), { crease: 10 });
    }
    walkable(ctx, root, M, 'gravel');
  }

  root.add(B.build('track-static'));
  root.traverse((o) => { if (o.isMesh && o.visible) { o.matrixAutoUpdate = false; o.updateMatrix(); } });
  return { root };
}
