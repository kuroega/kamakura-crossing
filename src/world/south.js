// ─────────────────────────────────────────────────────────────────────────────
//  world/south — Route 134, sea-side sidewalk & edge, seawall, beach stairs, beach
//   • R134 carriageway (crowned, rutted wheel paths, sealed cracks, patches, oil),
//     L-gutters with inlets, curbs, north strip with curb returns at the T-junction.
//   • sea-side sidewalk (joints, wind-blown sand), low upstand + posts + wire ropes
//     near the crossing (r24/r25/r05), 0.8 m wave wall further out.
//   • 7 m seawall: battered upper wall + 階段護岸 stepped revetment, joints, weep holes,
//     streaks, salt bloom, algae/barnacle band; L-shaped beach stairs with handrails.
//   • Shichirigahama beach (dark iron sand): drift at the toe, wet glossy swash band,
//     ripples / footprints (procedural bump), wrack line, driftwood, pebbles, riprap.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import {
  positionWorld, cameraPosition, cameraViewMatrix, vec2, vec3, vec4, float, mix, clamp, abs, min, max, fract, sin,
  distance, normalize, mx_noise_float, mx_fractal_noise_float, mx_worley_noise_vec2, normalViewGeometry, normalWorldGeometry
} from 'three/tsl';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  Mesher, sweep, framesX, framesPath, stations, derive, rockGeometry, instanced, walkable, sstep, vnoise1, fbm2
} from './track/kit.js';

export async function build(ctx) {
  const { cfg, geom, mat } = ctx;
  const R = cfg.R134, S = cfg.SHORE;
  const rnd = geom.rng(134134);
  const root = new THREE.Group(); root.name = 'world/south';
  const XA = R.xMin, XB = R.xMax;
  const YS = R.y + 0.15;                    // sidewalk level (−0.07)
  const pw = positionWorld;
  const B = new geom.Batcher({ castShadow: false, receiveShadow: true });
  const CAST = { castShadow: true };

  // ── geometry constants ───────────────────────────────────────────────────
  const Z_GN = R.carriage[0], Z_GS = R.carriage[1];             // curb faces 3.4 / 12.0
  const Y_GUT = R.y - 0.03, Y_EDGE = R.y - 0.018, Y_CROWN = R.y + 0.022;
  const crownY = (z) => {
    let y = Y_CROWN - (Y_CROWN - Y_EDGE) * Math.abs(z - R.centerLineZ) / (R.centerLineZ - (Z_GN + 0.3));
    for (const c of [4.95, 6.55, 8.85, 10.45]) y -= 0.005 * Math.exp(-(((z - c) / 0.3) ** 2));
    return y;
  };
  const LOW = 200;                                          // low upstand + wire rope fence for |x| < LOW
  const UP_LOW = YS + 0.3, UP_TALL = YS + R.parapetHeight;  // upstand tops
  const SX0 = S.stairsX[0], SX1 = S.stairsX[1];             // stair opening 6.4 … 8.6
  const ZW0 = S.seawallTopZ;                                // 14.9
  const RISE = 0.176, RUN = 0.28;
  const Y_BERM = -4.3;

  // beach height: canonical beachY + toe drift + gentle dune undulation (exact again past z≈36)
  const beachH = (x, z) => {
    let y = cfg.beachY(z);
    if (z < 36.5) {
      const fade = z < 30 ? 1 : 1 - (z - 30) / 6.5;
      y += 0.13 * Math.exp(-(z - S.seawallFootZ) / 0.9) * (0.75 + 0.25 * vnoise1(x * 0.4, 5));
      y += (0.045 * fbm2(x / 7, z / 5, 3, 9) + 0.02 * Math.sin(x * 2 * Math.PI / 17 + 1.3) * Math.exp(-(((z - 31.5) / 1.6) ** 2))) * fade;
    }
    return y;
  };

  // ── materials ────────────────────────────────────────────────────────────
  // R134 asphalt: polished darker wheel paths, sealed cracks, oil drips
  let wd = abs(pw.z.sub(4.95));
  for (const c of [6.55, 8.85, 10.45]) wd = min(wd, abs(pw.z.sub(c)));
  const wheel = sstep(0.55, 0.12, wd.add(mx_noise_float(vec3(pw.x.mul(0.13), 0.5, 0.2)).mul(0.12)));
  const fadeNear = sstep(75, 18, distance(pw, cameraPosition));
  const crackL = sstep(0.028, 0.008, abs(mx_noise_float(vec3(pw.x.mul(0.21), 1.7, pw.z.mul(1.25)))))
    .mul(sstep(0.05, 0.4, mx_noise_float(vec3(pw.x.mul(0.045), 3.3, pw.z.mul(0.35)))));
  const crackT = sstep(0.024, 0.006, abs(mx_noise_float(vec3(pw.x.mul(0.85), 5.1, pw.z.mul(0.16)))))
    .mul(sstep(0.25, 0.6, mx_noise_float(vec3(pw.x.mul(0.07), 9.1, pw.z.mul(0.07)))));
  const seal = max(crackL, crackT).mul(fadeNear);
  const oil = sstep(0.5, 0.08, min(abs(pw.z.sub(R.laneEastboundZ)), abs(pw.z.sub(R.laneWestboundZ))))
    .mul(sstep(0.3, 0.75, mx_noise_float(pw.mul(vec3(0.9, 0, 2.6)))));
  const mRoad = derive(mat('asphalt'), 'asphalt-r134', {
    color: (c) => mix(c.mul(mix(float(1), float(0.84), wheel)).mul(float(1).sub(oil.mul(0.3))), vec3(0.016, 0.015, 0.014), seal.mul(0.85)),
    rough: (r) => mix(r.mul(mix(float(1), float(0.8), wheel)).sub(oil.mul(0.15)), float(0.32), seal)
  });
  // sidewalks: expansion joints every 3 m, wind-blown sand along the sea edge and curbs
  const sandTone = vec3(0.16, 0.14, 0.115);
  const drift = max(sstep(14.05, 14.6, pw.z), sstep(12.55, 12.15, pw.z).mul(sstep(11.9, 12.1, pw.z)))
    .mul(sstep(-0.35, 0.45, mx_fractal_noise_float(pw.mul(vec3(0.7, 0, 1.6)), 3, 2.0, 0.5, 1.0)));
  const joint = sstep(0.012, 0.004, abs(fract(pw.x.div(3.0)).sub(0.5)).sub(0.5).abs());
  const mWalk = derive(mat('sidewalk'), 'sidewalk-r134', {
    color: (c) => mix(c.mul(float(1).sub(joint.mul(0.45))), sandTone, drift.mul(0.65)),
    rough: (r) => mix(r, float(0.96), drift)
  });
  const mCurb = derive(mat('concrete'), 'curb-r134', {
    color: (c) => c.mul(mix(vec3(0.8, 0.78, 0.74), vec3(1.0, 1.0, 1.0), sstep(-0.25, -0.12, pw.y)))
      .mul(float(0.9).add(mx_noise_float(pw.mul(vec3(1.3, 4.0, 1.3))).mul(0.08)))
  });
  // seawall: salt bloom, rain/rust streaks, joints, weep holes, algae & barnacle band near the sand
  const yb = pw.y.sub(S.beachTopY);
  const nA = mx_noise_float(pw.mul(vec3(0.9, 2.4, 0.9)));
  const algae = sstep(2.3, 0.6, yb.add(nA.mul(0.45)));
  const wetFoot = sstep(0.55, 0.0, yb.add(nA.mul(0.2)));
  const streak = sstep(0.12, 0.62, mx_noise_float(vec3(pw.x.mul(7.5), pw.y.mul(0.32), pw.z.mul(7.5)))).mul(sstep(-6.4, -0.6, pw.y));
  const bloom = sstep(0.3, 0.75, mx_fractal_noise_float(pw.mul(vec3(0.75, 1.8, 0.75)).add(7.0), 3, 2.0, 0.5, 1.0)).mul(sstep(-5.5, -0.3, pw.y));
  const dJ = abs(fract(pw.x.div(10.0).add(0.5)).sub(0.5)).mul(10.0);
  const wallJoint = sstep(0.028, 0.01, dJ).mul(sstep(-0.05, -0.2, pw.y));
  const dW = abs(fract(pw.x.div(10.0)).sub(0.5)).mul(10.0);                     // distance from the mid-panel weep line
  const weep = sstep(0.065, 0.045, vec2(dW, pw.y.add(2.75)).length());
  const damp = sstep(-3.8, -6.2, pw.y.add(nA.mul(0.35)));
  const treadSand = sstep(0.75, 0.95, normalWorldGeometry.y).mul(sstep(-4.0, -4.4, pw.y))
    .mul(sstep(-0.2, 0.35, mx_fractal_noise_float(pw.mul(vec3(1.1, 0, 2.2)), 3, 2.0, 0.5, 1.0))).mul(0.85);
  const weepStain = sstep(0.09, 0.02, dW).mul(sstep(-2.7, -2.85, pw.y)).mul(sstep(-4.3, -3.2, pw.y));
  const mWall = derive(mat('concrete-weathered'), 'seawall', {
    color: (c) => {
      let col = c.mul(vec3(0.74, 0.74, 0.71)).mul(float(1).sub(streak.mul(0.3))).mul(float(1).sub(weepStain.mul(0.4)));
      col = col.mul(mix(float(1), float(0.72), damp));                                   // salt-damp lower wall
      col = mix(col, vec3(0.46, 0.46, 0.43), bloom.mul(0.28));
      col = mix(col, vec3(0.028, 0.03, 0.02).mul(nA.mul(0.3).add(1.0)), algae.mul(0.9));
      col = col.mul(float(1).sub(wetFoot.mul(0.3))).mul(float(1).sub(wallJoint.mul(0.6)));
      col = mix(col, vec3(0.085, 0.074, 0.058), treadSand);                                  // blown sand on treads
      return mix(col, vec3(0.008, 0.008, 0.008), weep);
    },
    rough: (r) => max(r, mix(float(0.9), float(0.97), max(algae, treadSand)))
  });
  const mGalv = derive(mat('steel-galvanized'), 'galv-sea', {
    color: (c) => mix(c.mul(0.52), vec3(0.15, 0.07, 0.033), sstep(0.25, 0.7, mx_fractal_noise_float(pw.mul(vec3(2.5, 4.0, 2.5)), 3, 2.0, 0.5, 1.0)).mul(0.6)),
    rough: (r) => max(r, float(0.62)),
    metal: (k) => k.mul(0.45)
  });
  const mRope = derive(mat('steel-galvanized'), 'wire-rope', { color: (c) => c.mul(0.4), rough: (r) => max(r, float(0.6)), metal: (k) => k.mul(0.6) });
  const mDark = mat('rubber-black');
  const mGrate = mat('steel-rusty');
  // beach sand: wet band, glossy swash, ripples / footprints bump
  const yW = pw.y.sub(cfg.SEA_LEVEL);                                           // height above MSL
  const edgeN = mx_fractal_noise_float(vec3(pw.x.mul(0.35), 0, pw.z.mul(0.6)), 3, 2.0, 0.5, 1.0);
  const wet = sstep(0.85, 0.45, yW.add(edgeN.mul(0.12)));
  const swash = sstep(0.3, 0.08, yW.add(edgeN.mul(0.06)));
  const tide = sstep(0.07, 0.0, abs(yW.sub(1.02).add(edgeN.mul(0.05))));       // faint high-tide line
  const H = (p) => {
    const rip = sin(p.x.mul(0.55).add(p.y.mul(0.84)).mul(44.0).add(mx_noise_float(vec3(p.x.mul(0.8), 2.0, p.y.mul(0.8))).mul(3.0))).mul(0.0035);
    const f = mx_worley_noise_vec2(p.mul(2.7));
    const steps = sstep(0.3, 0.75, mx_noise_float(vec3(p.x.mul(0.22), 4.0, p.y.mul(0.22))));
    const fp = sstep(0.16, 0.05, f.x).mul(steps).mul(0.009);
    return rip.sub(fp).add(mx_noise_float(vec3(p.x.mul(2.2), 6.0, p.y.mul(2.2))).mul(0.004));
  };
  const pxz = pw.xz, e = 0.02;
  const h0 = H(pxz);
  const gx = H(pxz.add(vec2(e, 0))).sub(h0).div(e), gz = H(pxz.add(vec2(0, e))).sub(h0).div(e);
  const dry = float(1).sub(wet);
  const bumpV = cameraViewMatrix.mul(vec4(gx.negate(), 0, gz.negate(), 0)).xyz.mul(dry.mul(0.9).add(0.1));
  const mSandStd = derive(mat('sand'), 'sand-shichirigahama', {
    color: (c) => { const d = c.mul(vec3(0.56, 0.54, 0.5)); return mix(d.mul(float(1).sub(tide.mul(0.25))), d.mul(0.5), wet).mul(float(1).sub(swash.mul(0.18))); },
    rough: (r) => mix(mix(r, float(0.32), wet), float(0.07), swash),
    normal: (n0) => normalize(mix(n0, normalViewGeometry, wet.mul(0.75)).add(bumpV))
  });
  // Dry sand is a particulate surface, not a microfacet one: backlit by the low sun a full-strength
  // GGX lobe made the whole beach glare like pale concrete. Full gloss only where it is wet.
  const mSand = new THREE.MeshPhysicalNodeMaterial({ roughness: mSandStd.roughness, metalness: 0 });
  for (const k of ['colorNode', 'roughnessNode', 'metalnessNode', 'normalNode', 'aoNode']) if (mSandStd[k]) mSand[k] = mSandStd[k];
  mSand.name = mSandStd.name;
  mSand.specularIntensityNode = mix(float(0.2), float(1.0), wet);
  const mSeaBed = derive(mat('sand'), 'seabed', { color: (c) => c.mul(0.25), rough: () => float(0.4) });
  const mStone = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 }); mStone.name = 'beach-stone';
  mStone.colorNode = vec3(mx_noise_float(pw.mul(23.0)).mul(0.12).add(0.9)).mul(mix(float(1), float(0.55), sstep(-6.2, -6.75, pw.y)));
  mStone.roughnessNode = mix(float(0.82), float(0.45), sstep(-9.4, -9.8, pw.y));
  const mWrack = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0, side: THREE.DoubleSide }); mWrack.name = 'wrack';
  mWrack.colorNode = vec3(mx_noise_float(pw.mul(9.0)).mul(0.15).add(0.9));
  const mWood = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 }); mWood.name = 'driftwood';
  mWood.colorNode = vec3(mx_noise_float(vec3(pw.x.mul(3.0), pw.y.mul(30.0), pw.z.mul(3.0))).mul(0.12).add(0.9));

  // ── Route 134 carriageway, gutters, curbs, sea-side sidewalk ─────────────
  const xsRoad = stations(XA, XB, 4, 70, 0.1, 60);
  const fRoad = framesX(xsRoad);
  {
    const Mr = new Mesher(), Mg = new Mesher(), Mc = new Mesher(), Mw = new Mesher();
    const zs = [3.7, 4.35, 4.95, 5.6, 6.0, 6.55, 7.1, 7.7, 8.3, 8.85, 9.4, 9.9, 10.45, 11.05, 11.7];
    sweep(Mr, zs.map((z) => [z, crownY(z)]), fRoad, { crease: 20 });
    sweep(Mg, [[Z_GN, Y_GUT], [Z_GN + 0.3, Y_EDGE]], fRoad, { crease: 10 });
    sweep(Mg, [[Z_GS - 0.3, Y_EDGE], [Z_GS, Y_GUT]], fRoad, { crease: 10 });
    sweep(Mc, [[Z_GS, Y_GUT], [Z_GS, YS - 0.02], [Z_GS + 0.02, YS], [Z_GS + 0.15, YS]], fRoad, { crease: 30 });
    sweep(Mw, [[Z_GS + 0.15, YS], [13.4, YS + 0.006], [R.parapet[0], YS + 0.012]], fRoad, { crease: 10 });
    // asphalt patches (utility trench, square repairs, gutter-side strip)
    const Mp = new Mesher();
    const patch = (x0, x1, z0, z1) => {
      const zz = []; for (let z = z0; z < z1; z += 0.5) zz.push(z); zz.push(z1);
      sweep(Mp, zz.map((z) => [z, crownY(z) + 0.003]), framesX([x0, x1]), { crease: 20 });
    };
    patch(-23.4, -22.3, 3.72, 7.68); patch(16.6, 18.4, 8.55, 10.25); patch(-41, -12, 3.72, 4.5); patch(44, 46.8, 4.0, 6.2);
    patch(-96, -94.6, 7.72, 11.68); patch(73, 78, 9.0, 10.9);
    B.add(Mr.geometry(), mRoad); B.add(Mg.geometry(), mCurb); B.add(Mc.geometry(), mCurb); B.add(Mw.geometry(), mWalk);
    B.add(Mp.geometry(), mat('asphalt-patch'));
  }

  // walkables: carriageway (crowned, coarse) and sea-side sidewalk incl. the curb top
  {
    const fr = framesX(stations(XA, XB, 4, 60, 0.3, 50));
    const Wr = new Mesher();
    sweep(Wr, [[Z_GN, Y_GUT], [Z_GN + 0.3, Y_EDGE], [R.centerLineZ, Y_CROWN], [Z_GS - 0.3, Y_EDGE], [Z_GS, Y_GUT]], fr, { crease: 89 });
    walkable(ctx, root, Wr, 'asphalt');
    const Wsw = new Mesher();
    sweep(Wsw, [[Z_GS, YS], [R.parapet[0], YS + 0.012]], fr, { crease: 89 });
    walkable(ctx, root, Wsw, 'concrete');
  }

  // ── north strip + curb returns at the T-junction ─────────────────────────
  const RC = 1.0, XJ = cfg.CROSSING.x1;                       // curb-return radius, junction half width (5.2)
  const ZN0 = cfg.CROSSING.z1;                                // 2.15 (deck edge)
  const rampY = (z) => -0.245 * Math.min(1, Math.max(0, (z - ZN0) / (Z_GN - ZN0)));
  const stripY = (x) => YS + 0.07 * Math.min(1, Math.max(0, (6.5 - Math.abs(x)) / 1.3));
  {
    const Mc = new Mesher(), Ms = new Mesher(), Mj = new Mesher();
    // explicit arcs (east: θ 180°→90° around (6.2, 2.4); west mirrored)
    const arcE = (r, n = 10) => { const pts = []; for (let i = 0; i <= n; i++) { const th = Math.PI - (Math.PI / 2) * (i / n); pts.push([XJ + RC + Math.cos(th) * r, ZN0 + 0.25 + Math.sin(th) * r]); } return pts; };
    const arcW = (r, n = 10) => arcE(r, n).map(([x, z]) => [-x, z]);
    const longX = [6.5, 8, 12, 20, 35, 60, 100, 160, 250, 400, 600, 850];
    // strip surfaces (east / west)
    const east = [[XJ + 0.15, ZN0], [XJ + 0.15, ZN0 + 0.25], ...arcE(RC - 0.15).slice(1), ...longX.map((x) => [x, Z_GN - 0.15]), [XB, Z_GN - 0.15], [XB, ZN0], ...longX.slice().reverse().map((x) => [x, ZN0])];
    Ms.polyXZ(east, (x) => stripY(x));
    const west = east.map(([x, z]) => [-x, z]).reverse();
    Ms.polyXZ(west, (x) => stripY(x));
    // curbs along the returns and the north edge of R134
    const curbProf = (yTop, yBot) => [[-0.15, yTop], [-0.02, yTop], [0, yTop - 0.02], [0, Math.min(yBot, yTop - 0.03)]];
    const pathE = [[XJ, 0, ZN0], [XJ, 0, ZN0 + 0.25], ...arcE(RC).slice(1).map(([x, z]) => [x, 0, z]), ...longX.map((x) => [x, 0, Z_GN]), [XB, 0, Z_GN]];
    const pathW = pathE.map(([x, y, z]) => [-x, y, z]).reverse();
    for (const path of [pathE, pathW]) {
      const fr = framesPath(path);
      sweep(Mc, (fi, f) => { const [x, , z] = f.o; return curbProf(stripY(x), z >= Z_GN - 1e-3 ? Y_GUT : rampY(z)); }, fr.map((f) => ({ ...f, o: [f.o[0], 0, f.o[2]] })), { crease: 30 });
    }
    // junction ramp (deck edge → R134), linear in z so any triangulation is exact
    const ramp = [[-XJ, ZN0], [XJ, ZN0], [XJ, ZN0 + 0.25], ...arcE(RC).slice(1), [-(XJ + RC), Z_GN], ...arcW(RC).reverse().slice(1)];
    Mj.polyXZ(ramp, (x, z) => rampY(z));
    B.add(Mc.geometry(), mCurb); B.add(Ms.geometry(), mWalk); B.add(Mj.geometry(), mRoad);
    // walkables
    const Wj = new Mesher(); Wj.polyXZ(ramp, (x, z) => rampY(z)); walkable(ctx, root, Wj, 'asphalt');
    const Ws = new Mesher(); Ws.polyXZ(east, (x) => stripY(x)); Ws.polyXZ(west, (x) => stripY(x)); walkable(ctx, root, Ws, 'concrete');
  }

  // ── drainage inlets in the gutters ───────────────────────────────────────
  {
    const G = new Mesher(), D = new Mesher();
    for (let x = -190; x <= 190; x += 20) {
      for (const [zc, sx] of [[Z_GN + 0.16, 1], [Z_GS - 0.16, -1]]) {
        const xx = x + (sx > 0 ? 3.3 : -6.1);
        if (Math.abs(xx) < XJ + RC + 1.5) continue;
        D.box(xx, Y_GUT - 0.06, zc, 0.62, 0.1, 0.3, { skipBottom: true });
        for (let k = 0; k < 11; k++) G.box(xx - 0.29 + k * 0.058, Y_GUT + 0.004, zc, 0.012, 0.022, 0.3, { skipBottom: true });
        G.box(xx, Y_GUT + 0.004, zc - 0.155, 0.64, 0.022, 0.02, { skipBottom: true });
        G.box(xx, Y_GUT + 0.004, zc + 0.155, 0.64, 0.022, 0.02, { skipBottom: true });
      }
    }
    B.add(D.geometry(), mDark); B.add(G.geometry(), mGrate);
  }

  // ── sea edge: upstand / wave wall, posts + wire ropes ────────────────────
  const Z_P0 = R.parapet[0], Z_P1 = R.parapet[1];
  {
    const M = new Mesher();
    const up = (top) => [[Z_P0, YS - 0.06], [Z_P0, top - 0.02], [Z_P0 + 0.02, top], [Z_P1 - 0.02, top], [Z_P1, top - 0.02], [Z_P1, YS - 0.06]];
    for (const [a, b, top] of [[XA, -LOW, UP_TALL], [-LOW, SX0, UP_LOW], [SX1, LOW, UP_LOW], [LOW, XB, UP_TALL]]) {
      sweep(M, up(top), framesX([a, b]), { closed: true, caps: true, crease: 30 });
    }
    B.add(M.geometry(), mWall, null, CAST);
    ctx.addCollider({ type: 'box', min: [XA, -0.4, Z_P0 - 0.02], max: [SX0, 1.0, Z_P1 + 0.02] });
    ctx.addCollider({ type: 'box', min: [SX1, -0.4, Z_P0 - 0.02], max: [XB, 1.0, Z_P1 + 0.02] });
    // posts every 3 m with 3 wire ropes (low section)
    const posts = [];
    const px = [];
    for (let x = -LOW + 1.5; x < LOW; x += 3.0) { if (x > SX0 - 0.6 && x < SX1 + 0.6) continue; px.push(x); }
    px.push(SX0 - 0.12, SX1 + 0.12); px.sort((a, b) => a - b);
    const P = new Mesher();
    P.box(0, 0.35, 0, 0.09, 0.7, 0.09); P.box(0, 0.715, 0, 0.105, 0.03, 0.105);
    const postGeo = P.geometry();
    for (const x of px) posts.push({ p: [x, UP_LOW, (Z_P0 + Z_P1) / 2], r: [0, (rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.015] });
    root.add(instanced(postGeo, mGalv, posts, { castShadow: true, name: 'sea-posts' }));
    const W = new Mesher();
    for (let i = 0; i < px.length - 1; i++) {
      const xa = px[i], xb = px[i + 1];
      if (xa < SX0 && xb > SX1) continue;                       // stair opening
      for (const h of [0.2, 0.4, 0.6]) {
        const pts = [];
        for (let k = 0; k <= 4; k++) { const t = k / 4; pts.push([xa + (xb - xa) * t, UP_LOW + h - 0.025 * 4 * t * (1 - t), (Z_P0 + Z_P1) / 2]); }
        sweep(W, [[0.009, 0], [0, -0.009], [-0.009, 0], [0, 0.009]], framesPath(pts), { closed: true, crease: 50 });
      }
    }
    const ropes = new THREE.Mesh(W.geometry(), mRope); ropes.name = 'wire-ropes'; ropes.receiveShadow = true;
    root.add(ropes);
  }

  // ── seawall: battered upper wall + stepped revetment ─────────────────────
  const REV = [];                                      // (z, y) profile from the wall top down to the toe
  {
    REV.push([ZW0, YS - 0.06], [15.2, Y_BERM + 0.03], [15.23, Y_BERM], [15.52, Y_BERM]);
    let z = 15.55, y = Y_BERM;
    const steps = [[15.55, -4.82], [16.28, -5.34], [17.01, -5.86], [17.74, -6.38], [18.47, -6.85]];
    for (let i = 0; i < steps.length; i++) {
      const [zs, ys] = steps[i];
      REV.push([zs, y - 0.03], [zs, ys]);
      const zn = i < steps.length - 1 ? steps[i + 1][0] : 19.42;
      if (i < steps.length - 1) REV.push([zn - 0.03, ys]); else REV.push([zn, ys]);
      z = zn; y = ys;
    }
    REV.push([19.42, -7.9]);
    void z;
    const M = new Mesher();
    sweep(M, REV, framesX([XA, -300, -60, 0, 60, 300, XB]), { crease: 20 });
    B.add(M.geometry(), mWall, null, CAST);
    // colliders: wall face (beach side) with the stair corridor left open
    ctx.addCollider({ type: 'box', min: [XA, -9, Z_P1], max: [SX0, -0.45, 19.45] });
    ctx.addCollider({ type: 'box', min: [16.6, -9, Z_P1], max: [XB, -0.45, 19.45] });
  }

  // ── beach stairs (L-shaped: along the wall eastward, then down to the sand) ─
  let stairEndZ = 0;
  {
    const M = new Mesher(), Wk = new Mesher();
    const ZT0 = ZW0 + 0.05, ZT1 = 16.3;                     // flight-1 tread band (z)
    const n1 = Math.round((YS - Y_BERM) / RISE), r1 = (YS - Y_BERM) / n1;
    const x1End = SX1 + (n1 - 1) * RUN;                     // start of the mid landing
    const XL1 = x1End + 1.46;                               // end of the mid landing
    const F2X0 = x1End + 0.06, F2X1 = XL1 - 0.05;           // flight-2 band (x)
    // flight 1 + top/mid landing side polygon in (x, y), extruded across z
    const poly1 = [[SX0, YS]];
    for (let i = 0; i < n1; i++) {
      const x = SX1 + i * RUN, y = YS - (i + 1) * r1;
      poly1.push([x, YS - i * r1], [x, y]);
    }
    poly1.push([XL1, Y_BERM], [XL1, -4.75], [SX0, -4.75]);
    // remove duplicate first point pair
    const p1 = poly1.filter((p, i) => i === 0 || p[0] !== poly1[i - 1][0] || p[1] !== poly1[i - 1][1]);
    M.prism(p1, 'z', ZT0, ZT1, [false, true]);
    M.box((SX0 + SX1) / 2, YS - 0.17, (Z_P0 + ZT0) / 2 + 0.01, SX1 - SX0, 0.34, ZT0 - Z_P0 + 0.02, { skipBottom: true });
    // flight 2 (down toward +z) side polygon in (z, y), extruded across x
    const poly2 = [[ZT1 - 0.02, Y_BERM]];
    let zz = ZT1, yy = Y_BERM, k = 0;
    const treads2 = [];
    for (; k < 40; k++) {
      const yn = yy - RISE;
      poly2.push([zz, yy], [zz, yn]);
      treads2.push([zz, zz + RUN, yn]);
      zz += RUN; yy = yn;
      const zc = zz - RUN / 2;
      if (yy <= beachH((F2X0 + F2X1) / 2, zc) + 0.04) break;
    }
    poly2.push([zz + 0.25, yy], [zz + 0.25, -7.9], [ZT1 - 0.02, -7.9]);
    const p2 = poly2.filter((p, i) => i === 0 || p[0] !== poly2[i - 1][0] || p[1] !== poly2[i - 1][1]);
    M.prism(p2, 'x', F2X0, F2X1);
    stairEndZ = zz;
    B.add(M.geometry(), mWall, null, CAST);
    // walkables: top landing, flight-1 treads, mid landing, flight-2 treads
    Wk.face([SX0, YS, ZT1], [SX1, YS, ZT1], [SX1, YS, Z_P0], [SX0, YS, Z_P0]);
    for (let i = 0; i < n1 - 1; i++) {
      const xa = SX1 + i * RUN, xb = xa + RUN, y = YS - (i + 1) * r1;
      Wk.face([xa, y, ZT1], [xb, y, ZT1], [xb, y, ZT0], [xa, y, ZT0]);
    }
    Wk.face([x1End, Y_BERM, ZT1], [XL1, Y_BERM, ZT1], [XL1, Y_BERM, ZT0], [x1End, Y_BERM, ZT0]);
    for (const [za, zb, y] of treads2) Wk.face([F2X0, y, zb], [F2X1, y, zb], [F2X1, y, za], [F2X0, y, za]);
    walkable(ctx, root, Wk, 'concrete');
    // handrails (galvanized pipe on posts)
    const H = new Mesher();
    const pipe = (a, b, r = 0.024) => {
      const pts = [a, b];
      sweep(H, [[r, 0], [r * 0.5, -r * 0.87], [-r * 0.5, -r * 0.87], [-r, 0], [-r * 0.5, r * 0.87], [r * 0.5, r * 0.87]], framesPathAny(pts), { closed: true, crease: 70 });
    };
    const post = (x, y, z, h = 0.9) => pipe([x, y, z], [x, y + h, z], 0.022);
    const HR = 0.88;
    // top landing west + seaward edge
    for (const z of [Z_P1 + 0.1, 15.7, ZT1 - 0.08]) post(SX0 + 0.06, YS, z);
    pipe([SX0 + 0.06, YS + HR, Z_P1 + 0.1], [SX0 + 0.06, YS + HR, ZT1 - 0.08]);
    pipe([SX0 + 0.06, YS + 0.45, Z_P1 + 0.1], [SX0 + 0.06, YS + 0.45, ZT1 - 0.08]);
    post(SX1, YS, ZT1 - 0.08);
    pipe([SX0 + 0.06, YS + HR, ZT1 - 0.08], [SX1, YS + HR, ZT1 - 0.08]);
    pipe([SX0 + 0.06, YS + 0.45, ZT1 - 0.08], [SX1, YS + 0.45, ZT1 - 0.08]);
    // flight 1 seaward rail
    const nPost1 = Math.ceil((x1End - SX1) / 1.6);
    for (let i = 0; i <= nPost1; i++) { const x = SX1 + (x1End - SX1) * i / nPost1; const y = YS - (x - SX1) / RUN * r1; post(x, y, ZT1 - 0.08); }
    pipe([SX1, YS + HR, ZT1 - 0.08], [x1End, Y_BERM + HR, ZT1 - 0.08]);
    pipe([SX1, YS + 0.45, ZT1 - 0.08], [x1End, Y_BERM + 0.45, ZT1 - 0.08]);
    // mid landing east edge
    post(XL1 - 0.06, Y_BERM, ZT0 + 0.1); post(XL1 - 0.06, Y_BERM, ZT1 - 0.05);
    pipe([XL1 - 0.06, Y_BERM + HR, ZT0 + 0.1], [XL1 - 0.06, Y_BERM + HR, ZT1 - 0.05]);
    // flight 2 both sides
    for (const x of [F2X0 + 0.06, F2X1 - 0.06]) {
      const zEnd = zz - 0.1, yEnd = yy;
      const nP = Math.ceil((zEnd - ZT1) / 1.5);
      for (let i = 0; i <= nP; i++) { const z = ZT1 + (zEnd - ZT1) * i / nP; const y = Y_BERM - Math.max(0, (z - ZT1)) / RUN * RISE; post(x, Math.max(y, yEnd), z); }
      pipe([x, Y_BERM + HR, ZT1], [x, yEnd + HR, zEnd]);
      pipe([x, Y_BERM + 0.45, ZT1], [x, yEnd + 0.45, zEnd]);
    }
    B.add(H.geometry(), mGalv, null, CAST);
    // colliders around the stairs
    ctx.addCollider({ type: 'box', min: [SX0 - 0.25, -4.8, Z_P0], max: [SX0 + 0.02, 1.3, ZT1 + 0.15] });     // landing west edge
    ctx.addCollider({ type: 'box', min: [SX0 - 0.1, -9, ZT1 - 0.02], max: [F2X0, 1.3, 19.45] });             // landing + flight-1 seaward edge, wall below
    ctx.addCollider({ type: 'box', min: [SX1, -4.6, Z_P0], max: [XL1, -0.12, ZT0 - 0.02] });                 // wall behind flight 1
    ctx.addCollider({ type: 'box', min: [XL1 - 0.03, -9, Z_P0], max: [XL1 + 0.2, -3.0, 19.45] });            // mid landing east edge
    ctx.addCollider({ type: 'box', min: [F2X0 - 0.2, -8, ZT1], max: [F2X0 + 0.03, -3.4, zz + 0.2] });        // flight-2 sides
    ctx.addCollider({ type: 'box', min: [F2X1 - 0.03, -8, ZT1], max: [F2X1 + 0.2, -3.4, zz + 0.2] });
    ctx.addCollider({ type: 'box', min: [SX0, -9, Z_P1], max: [XL1, -4.45, ZT1] });                          // mass under flight 1
  }

  // ── beach + sea bed ──────────────────────────────────────────────────────
  {
    const xs = stations(XA, XB, 0.5, 55, 0.12, 60);
    const zsB = [];
    for (let z = S.seawallFootZ; z < 44; z += 0.4) zsB.push(z);
    for (let z = 44; z < 400; z += 0.4 + (z - 44) * 0.15) zsB.push(z);
    zsB.push(400);
    const nx = xs.length, nz = zsB.length;
    const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
    const splitZ = 46;                                       // beach mesh ↔ sea-bed mesh
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = xs[i], z = zsB[j], o = (j * nx + i);
      pos[o * 3] = x; pos[o * 3 + 1] = beachH(x, z); pos[o * 3 + 2] = z; uv[o * 2] = x; uv[o * 2 + 1] = z;
    }
    const mk = (j0, j1) => {
      const idx = [];
      for (let j = j0; j < j1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals();
      return g;
    };
    const jSplit = zsB.findIndex((z) => z >= splitZ);
    const beach = new THREE.Mesh(mk(0, jSplit), mSand); beach.name = 'beach'; beach.receiveShadow = true;
    const bed = new THREE.Mesh(mk(jSplit, nz - 1), mSeaBed); bed.name = 'seabed'; bed.receiveShadow = true;
    root.add(beach, bed);
    // walkable beach (coarser grid), up to just past the waterline
    const W = new Mesher();
    const wx = stations(XA, XB, 1.0, 60, 0.2, 80), wz = [];
    for (let z = S.seawallFootZ; z < 41.6; z += 0.8) wz.push(z); wz.push(41.6);
    const base = W.n;
    for (const z of wz) for (const x of wx) W.v(x, beachH(x, z), z, 0, 1, 0, x, z);
    for (let j = 0; j < wz.length - 1; j++) for (let i = 0; i < wx.length - 1; i++) {
      const a = base + j * wx.length + i, b = a + 1, c = a + wx.length, d = c + 1;
      W.idx.push(a, c, b, b, c, d);
    }
    walkable(ctx, root, W, 'sand');
    ctx.addCollider({ type: 'box', min: [XA, -12, 41.7], max: [XB, -8, 43.0] });
  }

  // ── beach dressing: riprap, blocks, wrack line, driftwood, pebbles ───────
  {
    const r = geom.rng(4242);
    // riprap boulders at the toe (two sections) + a few old concrete blocks
    const boulder = (() => { let g = rockGeometry(geom.rng(5), 2, 0.72); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g); g.computeVertexNormals();
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; })();
    const bl = [];
    for (const [x0, x1, n] of [[-72, -30, 14], [34, 92, 18], [-260, -200, 10], [180, 230, 9]]) {
      for (let i = 0; i < n; i++) {
        const x = x0 + r() * (x1 - x0), z = S.seawallFootZ + 0.35 + Math.pow(r(), 1.6) * 1.9, s = 0.3 + r() * r() * 0.65;
        const g = 0.3 + r() * 0.14;
        bl.push({ p: [x, beachH(x, z) + s * 0.18, z], r: [r() * 6.3, r() * 6.3, r() * 6.3], s: [s * (0.9 + r() * 0.5), s, s * (0.9 + r() * 0.4)], c: [g * 1.05, g, g * 0.92] });
      }
    }
    root.add(instanced(boulder, mStone, bl, { castShadow: true, name: 'riprap' }));
    const blk = new Mesher();
    for (let i = 0; i < 6; i++) {
      const x = 96 + i * 1.6 + r() * 0.5, z = S.seawallFootZ + 0.8 + r() * 1.2;
      blk.box(0, 0, 0, 1.0, 1.0, 1.0);
      const g = blk.geometry();
      B.add(g, mWall, { position: [x, beachH(x, z) + 0.2, z], rotation: [(r() - 0.5) * 0.5, r() * 3, (r() - 0.5) * 0.4] }, CAST);
      blk.pos.length = 0; blk.nor.length = 0; blk.uv.length = 0; blk.idx.length = 0;
    }
    // wrack line (seaweed fragments) along the high-tide line, clustered
    const weed = (() => {
      const M = new Mesher(); const c = M.v(0, 0.004, 0, 0, 1, 0, 0, 0); const ring = [];
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2, rr = 0.6 + r() * 0.5; ring.push(M.v(Math.cos(a) * rr, 0, Math.sin(a) * rr * 0.6, 0, 1, 0, 0, 0)); }
      for (let k = 0; k < 6; k++) M.tri(c, ring[(k + 1) % 6], ring[k]);
      return M.geometry();
    })();
    const wl = [];
    for (let i = 0; i < 1400; i++) {
      const x = -160 + r() * 330;
      if (vnoise1(x * 0.12, 3) < -0.25 && r() < 0.8) continue;
      const zLine = 31.2 + vnoise1(x * 0.05, 8) * 0.8;
      const z = zLine + (r() + r() - 1) * (r() < 0.2 ? 2.5 : 0.6);
      const s = 0.04 + r() * r() * 0.16, t = r();
      const c = t < 0.6 ? [0.12, 0.1, 0.05] : t < 0.85 ? [0.2, 0.17, 0.09] : [0.34, 0.3, 0.2];
      wl.push({ p: [x, beachH(x, z) + 0.003, z], r: [(r() - 0.5) * 0.3, r() * 6.3, (r() - 0.5) * 0.3], s: [s, s, s * (0.5 + r())], c });
    }
    root.add(instanced(weed, mWrack, wl, { name: 'wrack' }));
    // driftwood sticks
    const stick = new THREE.CylinderGeometry(1, 1, 1, 5, 1, false).rotateZ(Math.PI / 2);
    const dw = [];
    for (let i = 0; i < 90; i++) {
      const x = -140 + r() * 300, z = 31.2 + (r() + r() - 1) * 1.6 + (r() < 0.2 ? -6 * r() : 0);
      const L = 0.15 + r() * r() * 1.3, rad = 0.01 + r() * 0.035 * (L > 0.6 ? 1.5 : 1);
      const g = 0.42 + r() * 0.2;
      dw.push({ p: [x, beachH(x, z) + rad * 0.6, z], r: [0, r() * 6.3, (r() - 0.5) * 0.1], s: [L, rad, rad], c: [g, g * 0.93, g * 0.84] });
    }
    root.add(instanced(stick, mWood, dw, { castShadow: true, name: 'driftwood' }));
    // pebbles: scattered, denser on the lower beach and the wrack line
    const peb = rockGeometry(geom.rng(91), 0, 0.6);
    const pl = [];
    for (let i = 0; i < 2600; i++) {
      const x = -90 + r() * 200, u = r();
      const z = u < 0.45 ? 35.5 + r() * 6.5 : u < 0.75 ? 30.5 + r() * 2.0 : S.seawallFootZ + 0.5 + r() * 16;
      if (z > 41.8) continue;
      const s = 0.008 + r() * r() * 0.035, t = r();
      const g = t < 0.6 ? 0.2 + r() * 0.12 : t < 0.9 ? 0.32 + r() * 0.15 : 0.55 + r() * 0.2;
      pl.push({ p: [x, beachH(x, z) + s * 0.2, z], r: [r() * 6.3, r() * 6.3, r() * 6.3], s: [s * (0.8 + r() * 0.5), s, s], c: [g * 1.04, g, g * (0.88 + r() * 0.1)] });
    }
    root.add(instanced(peb, mStone, pl, { name: 'pebbles' }));
  }

  root.add(B.build('south-static'));
  root.traverse((o) => { if (o.isMesh && o.visible) { o.matrixAutoUpdate = false; o.updateMatrix(); } });
  return { root, info: { stairEndZ } };
}

// frames along an arbitrary 3D segment list (for pipes): r ⟂ tangent, u ⟂ both
function framesPathAny(pts) {
  const out = []; let d = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...t) || 1; t = t.map((v) => v / l);
    const ref = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let rr = [t[1] * ref[2] - t[2] * ref[1], t[2] * ref[0] - t[0] * ref[2], t[0] * ref[1] - t[1] * ref[0]];
    const lr = Math.hypot(...rr) || 1; rr = rr.map((v) => v / lr);
    const u = [rr[1] * t[2] - rr[2] * t[1], rr[2] * t[0] - rr[0] * t[2], rr[0] * t[1] - rr[1] * t[0]];
    if (i > 0) d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    out.push({ o: pts[i], r: rr, u, t, d });
  }
  return out;
}
