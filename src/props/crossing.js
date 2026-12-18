// ─────────────────────────────────────────────────────────────────────────────
//  鎌倉高校前1号踏切 — crossing equipment
//  Two type-1 warning devices (警報機) with barrier machines (遮断機):
//   NE corner (faces north, toward traffic coming down the slope) and
//   SW corner (faces south, toward traffic coming from Route 134).
//  Each: foundation, yellow/black pole, crossbuck (踏切警標), two vertically stacked
//  double-sided LED lamp units on pipe brackets (alternating flash), direction
//  indicator (方向指示器), bell / 全方位型警報灯 / horn, emergency button,
//  plates, barrier machine with a 7.2 m main arm (遮断かん) + short sidewalk arm.
//  Also: crossing relay cabinets with a small pipe fence at the NW corner.
//
//  API: build(ctx) → { root, update(dt,t), setWarning(active, dir), state, bells }
//       state = { warning, arm (0 up … 1 down), lampPhase (0..1), lampA, lampB, dir }
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import {
  positionLocal, positionGeometry, uv, texture, color, float, vec3, mix, step, fract, smoothstep, clamp,
  length, uniform, mx_fractal_noise_float, sin
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { T, paintMat, weather, bands, signAtlas, withHeightUV } from './crossing/shared.js';

const LAMP_PERIOD = 1.2;          // 50 flashes / min
const DELAY_DOWN = 3.5, DUR_DOWN = 7.0, DELAY_UP = 1.5, DUR_UP = 5.0;
const LAMP_ON = 24, LAMP_IDLE = 0.018, ARROW_ON = 16;

export async function build(ctx) {
  const { cfg, geom, mat } = ctx;
  const C = cfg.CROSSING;
  const root = new THREE.Group(); root.name = 'crossing';
  const B = new geom.Batcher({ castShadow: true, receiveShadow: true });
  const atlas = signAtlas();

  // ── materials ────────────────────────────────────────────────────────────
  const H = uv().y;   // height above the object's own foot (see withHeightUV)
  const poleMat = (() => {
    const b = bands(positionLocal.y, 0.4, 0.13);
    const base = mix(color(0xeeb00c), color(0x1b1b1a), b);
    const m = new THREE.MeshStandardNodeMaterial(); m.name = 'xing-pole';
    const w = weather(base, positionLocal, { H, grime: 0.55, grimeH: 0.55, salt: 0.16, saltScale: 3.2, rust: 0.2, rustScale: 7, rustLow: 0.9, roughness: 0.5, mottle: 0.08 });
    m.colorNode = w.color; m.roughnessNode = w.roughness; return m;
  })();
  const housingMat = (() => {
    const P = positionLocal;
    const b = bands(P.y.add(P.x.add(P.z).mul(0.8)), 0.24);
    const base = mix(color(0xefb30d), color(0x1b1b1a), b);
    const m = new THREE.MeshStandardNodeMaterial(); m.name = 'xing-housing';
    const w = weather(base, P, { H, grime: 0.45, grimeH: 0.9, salt: 0.2, rust: 0.14, rustScale: 8, roughness: 0.45 });
    m.colorNode = w.color; m.roughnessNode = w.roughness; return m;
  })();
  const blackMat = paintMat({ base: 0x1d1d1c, roughness: 0.55, salt: 0.24, saltScale: 4.5, rust: 0.1, name: 'xing-black' });
  const blackDS = paintMat({ base: 0x1d1d1c, roughness: 0.55, salt: 0.2, saltScale: 4.5, rust: 0.1, name: 'xing-black-ds', side: THREE.DoubleSide });
  const yellowMat = paintMat({ base: 0xe0a20f, roughness: 0.5, salt: 0.12, rust: 0.06, name: 'xing-yellow' });
  const greyMat = paintMat({ base: 0x8b908f, roughness: 0.45, salt: 0.12, rust: 0.18, name: 'xing-grey' });
  const whiteBox = paintMat({ base: 0xd6d4cc, roughness: 0.5, salt: 0.06, rust: 0.12, rustScale: 9, name: 'xing-white' });
  const cabGrey = paintMat({ base: 0x8e9494, roughness: 0.55, H, grime: 0.6, grimeH: 0.5, salt: 0.16, rust: 0.24, rustLow: 0.7, name: 'cab-grey' });
  const cabBrown = paintMat({ base: 0x6d5946, roughness: 0.6, H, grime: 0.5, grimeH: 0.5, salt: 0.12, rust: 0.2, rustLow: 0.6, name: 'cab-brown' });
  const steel = mat('steel-galvanized');
  const concrete = mat('concrete');

  // LED lamp lenses — two phases (upper lamps = A, lower lamps = B)
  const uA = uniform(0), uB = uniform(0);
  const lensMat = (u, name) => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.14, metalness: 0 }); m.name = name;
    const q = uv();
    const cell = fract(q.mul(11.0)).sub(0.5);
    const led = smoothstep(0.38, 0.16, length(cell));
    const disc = smoothstep(0.5, 0.44, length(q.sub(0.5)));
    const glow = led.mul(0.7).add(0.3).mul(disc.mul(0.85).add(0.15));
    m.colorNode = mix(color(0x1e0403), color(0x4a0c07), led.mul(0.7));
    m.emissiveNode = vec3(1.0, 0.075, 0.012).mul(glow.mul(u.mul(LAMP_ON).add(LAMP_IDLE)));
    return m;
  };
  const lensA = lensMat(uA, 'lamp-A'), lensB = lensMat(uB, 'lamp-B');

  // direction indicator arrows (LED dot-matrix, orange)
  const arrowTex = geom.canvasTexture(240, 140, (g, w, h) => {
    g.fillStyle = '#060606'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 7; r++) for (let c = 0; c < 12; c++) {
      const on = (r >= 2 && r <= 4 && c <= 6) || (c >= 6 && c <= 11 - Math.abs(r - 3) * 1.67);
      const x = 10 + c * 20 + 10 - 10, y = 10 + r * 20;
      g.fillStyle = on ? '#ffffff' : '#1a1a1a';
      g.beginPath(); g.arc(x + 10, y + 10, on ? 7.5 : 4, 0, 7); g.fill();
    }
  });
  const uArrP = uniform(0), uArrN = uniform(0);
  const arrowMat = (u, name) => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.3 }); m.name = name;
    const t = texture(arrowTex).r;
    m.colorNode = mix(vec3(0.012), vec3(0.1, 0.065, 0.03), t);
    m.emissiveNode = vec3(1.0, 0.38, 0.05).mul(t.mul(t).mul(u.mul(ARROW_ON)));
    return m;
  };
  const arrowPos = arrowMat(uArrP, 'arrow+x'), arrowNeg = arrowMat(uArrN, 'arrow-x');

  // ── reusable geometry ───────────────────────────────────────────────────
  const cylZ = (r, len, seg = 16, open = false) => new THREE.CylinderGeometry(r, r, len, seg, 1, open).rotateX(Math.PI / 2);
  const box = (w, h, d) => geom.boxGeometryMeters(w, h, d);
  const lensGeo = (() => {
    const R = 0.32, th = Math.asin(0.136 / R);
    const g = new THREE.SphereGeometry(R, 22, 3, 0, Math.PI * 2, 0, th).rotateX(Math.PI / 2);
    g.translate(0, 0, -R * Math.cos(th));
    const p = g.attributes.position, a = g.attributes.uv;
    for (let i = 0; i < p.count; i++) a.setXY(i, p.getX(i) / 0.272 + 0.5, p.getY(i) / 0.272 + 0.5);
    return g;
  })();
  const hoodGeo = new THREE.CylinderGeometry(0.205, 0.205, 0.2, 12, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, 0, 0.1);
  const housingGeo = cylZ(0.2, 0.16, 20);
  const boardGeo = box(0.9, 0.15, 0.02);
  const boardFace = atlas.plane(0.9, 0.15, 'xbuck');

  // ── device builder (local frame: +X → road, +Z → approach / lamp fronts) ──
  const arms = [];          // {pivot, mat, uTheta, uBounce, side, L, sag, dev}
  const lights = [];
  const devices = [];
  function device({ x, z, rotY, top, name }) {
    const baseY = cfg.groundY(x, z);
    const M = T(x, baseY, z, 0, rotY, 0);
    const add = (g, m, local, opts) => B.add(g, m, local ? M.clone().multiply(local) : M, opts);
    const dev = { name, x, z, baseY, rotY, M };
    devices.push(dev);

    // foundation + flange + pole
    add(box(0.98, 0.5, 0.64), concrete, T(0.2, -0.15, 0.1));
    add(new THREE.CylinderGeometry(0.125, 0.13, 0.035, 16), blackMat, T(0, 0.118, 0));
    add(withHeightUV(new THREE.CylinderGeometry(0.076, 0.076, 4.42, 18, 1, true).translate(0, 2.31, 0)), poleMat);
    add(new THREE.CylinderGeometry(0.085, 0.08, 0.05, 16), blackMat, T(0, 4.545, 0));

    // crossbuck (front striped, back plain yellow) + mounting block
    add(box(0.13, 0.13, 0.05), blackMat, T(0, 4.0, 0.082));
    add(boardGeo, yellowMat, T(0, 4.0, 0.11, 0, 0, Math.PI / 4));
    add(boardFace, atlas.material, T(0, 4.0, 0.1206, 0, 0, Math.PI / 4), { castShadow: false });
    add(boardGeo, yellowMat, T(0, 4.0, 0.134, 0, 0, -Math.PI / 4));
    add(boardFace, atlas.material, T(0, 4.0, 0.1446, 0, 0, -Math.PI / 4), { castShadow: false });
    add(cylZ(0.022, 0.03, 8), steel, T(0, 4.0, 0.16));

    // lamp units: upper (A) & lower (B), double sided, on pipe brackets away from the road
    for (const [ly, lm] of [[3.3, lensA], [2.8, lensB]]) {
      const lx = -0.46;
      add(new THREE.CylinderGeometry(0.088, 0.088, 0.1, 16), blackMat, T(0, ly, 0));
      add(geom.cylinderBetween(new THREE.Vector3(-0.07, ly, 0), new THREE.Vector3(-0.27, ly, 0), 0.024, 0.024, 8), blackMat);
      add(geom.cylinderBetween(new THREE.Vector3(-0.07, ly + 0.02, 0.0), new THREE.Vector3(-0.3, ly + 0.16, 0.0), 0.012, 0.012, 6), blackMat);
      add(housingGeo, blackMat, T(lx, ly, 0));
      for (const s of [1, -1]) {
        const ry = s > 0 ? 0 : Math.PI;
        add(lensGeo, lm, T(lx, ly, s * 0.08, 0, ry, 0), { castShadow: false });
        add(hoodGeo, blackDS, T(lx, ly, s * 0.08, 0, ry, 0));
      }
    }

    // direction indicator (front)
    add(box(0.56, 0.2, 0.14), blackMat, T(0, 2.3, 0.146));
    add(box(0.6, 0.012, 0.1), blackMat, T(0, 2.405, 0.24, -0.12, 0, 0));
    const arrowR = atlasless(0.24, 0.14, false), arrowL = atlasless(0.24, 0.14, true);
    const rightIsPosX = Math.cos(rotY) > 0;          // local +X == world +X ?
    add(arrowR, rightIsPosX ? arrowPos : arrowNeg, T(0.135, 2.3, 0.2172), { castShadow: false });
    add(arrowL, rightIsPosX ? arrowNeg : arrowPos, T(-0.135, 2.3, 0.2172), { castShadow: false });

    // emergency button box, 踏切注意 plate (front), crossing name plate (back)
    add(box(0.2, 0.3, 0.1), whiteBox, T(0, 1.32, 0.126));
    add(atlas.plane(0.19, 0.27, 'hijou'), atlas.material, T(0, 1.32, 0.1765), { castShadow: false });
    add(box(0.25, 0.31, 0.008), steel, T(0, 1.78, 0.08));
    add(atlas.plane(0.24, 0.3, 'chui'), atlas.material, T(0, 1.78, 0.0845), { castShadow: false });
    add(box(0.42, 0.105, 0.008), steel, T(0, 2.02, -0.08));
    add(atlas.plane(0.41, 0.094, 'name'), atlas.material, T(0, 2.02, -0.0845, 0, Math.PI, 0), { castShadow: false });
    for (const by of [1.66, 1.9, 2.02]) add(new THREE.CylinderGeometry(0.079, 0.079, 0.018, 16, 1, true), steel, T(0, by, 0));

    // top equipment
    if (top === 'bell') {           // electronic bell (電子警報音発生器)
      add(new THREE.CylinderGeometry(0.11, 0.115, 0.15, 18), greyMat, T(0, 4.645, 0));
      add(new THREE.CylinderGeometry(0.03, 0.118, 0.075, 18), greyMat, T(0, 4.757, 0));
      add(new THREE.CylinderGeometry(0.12, 0.12, 0.02, 18), blackMat, T(0, 4.58, 0));
    } else {                        // 全方位型警報灯 + horn speaker
      add(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 18), blackMat, T(0, 4.59, 0));
      const omni = new THREE.CylinderGeometry(0.115, 0.115, 0.2, 26, 1, true);
      const ua = omni.attributes.uv; for (let i = 0; i < ua.count; i++) ua.setXY(i, ua.getX(i) * 2.66, ua.getY(i) * 0.74);
      add(omni, lensA, T(0, 4.71, 0), { castShadow: false });
      add(new THREE.CylinderGeometry(0.135, 0.13, 0.05, 18), blackMat, T(0, 4.835, 0));
      add(new THREE.CylinderGeometry(0.02, 0.135, 0.07, 18), blackMat, T(0, 4.895, 0));
      add(new THREE.CylinderGeometry(0.1, 0.026, 0.22, 16, 1, true), blackDS, T(-0.27, 3.74, -0.03, 0, 0, Math.PI / 2 + 0.25));
      add(box(0.1, 0.1, 0.1), blackMat, T(-0.13, 3.71, -0.03));
      add(geom.cylinderBetween(new THREE.Vector3(-0.05, 3.71, -0.03), new THREE.Vector3(-0.12, 3.71, -0.03), 0.018, 0.018, 6), blackMat);
    }

    // barrier machine (遮断機)
    add(withHeightUV(new RoundedBoxGeometry(0.34, 0.64, 0.3, 2, 0.045), -0.88), housingMat, T(0.37, 0.88, 0.12));
    add(box(0.37, 0.04, 0.33), blackMat, T(0.37, 1.22, 0.12));
    add(box(0.17, 0.06, 0.08), blackMat, T(0.135, 0.72, 0.03));
    add(box(0.17, 0.06, 0.08), blackMat, T(0.135, 1.06, 0.03));
    add(new THREE.CylinderGeometry(0.05, 0.06, 0.46, 12), blackMat, T(0.37, 0.33, 0.12));
    add(cylZ(0.062, 0.05, 16), blackMat, T(0.44, 0.86, 0.295));
    add(cylZ(0.045, 0.085, 14), blackMat, T(0.27, 0.86, -0.07));
    add(atlas.plane(0.12, 0.04, 'plain'), atlas.material, T(0.37, 1.1, 0.2705), { castShadow: false });

    // arms
    arms.push(makeArm(dev, { px: 0.44, py: 0.86, pz: 0.365, L: C.armLength, r0: 0.046, r1: 0.029, side: 1, sag: 0.13, tags: true }));
    arms.push(makeArm(dev, { px: 0.27, py: 0.86, pz: -0.15, L: 2.0, r0: 0.033, r1: 0.024, side: -1, sag: 0.015 }));

    // red point light that follows the lit lamp
    const pl = new THREE.PointLight(0xff2a12, 0, 10, 2);
    pl.castShadow = false;
    root.add(pl);
    lights.push({ light: pl, dev });

    // colliders
    ctx.addCollider({ type: 'cyl', x, z, r: 0.12, y0: baseY, y1: baseY + 4.8 });
    const hc = new THREE.Vector3(0.37, 0.75, 0.12).applyMatrix4(M);
    ctx.addCollider({ type: 'obb', center: [hc.x, hc.y, hc.z], half: [0.2, 0.75, 0.18], rotY });
    return dev;
  }

  // plane for the arrow texture, optionally mirrored horizontally
  function atlasless(w, h, mirror) {
    const g = new THREE.PlaneGeometry(w, h);
    if (mirror) { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setX(i, 1 - a.getX(i)); }
    return g;
  }

  // ── barrier arm (dynamic) ────────────────────────────────────────────────
  function makeArm(dev, { px, py, pz, L, r0, r1, side, sag, tags = false }) {
    const parts = [];
    const tube = new THREE.CylinderGeometry(r1, r0, L - 0.22, 10, 30, false).translate(0, 0.22 + (L - 0.22) / 2, 0);
    parts.push([tube, 0]);
    const big = side > 0;
    parts.push([new THREE.BoxGeometry(big ? 0.1 : 0.08, big ? 0.62 : 0.4, big ? 0.1 : 0.08).translate(0, big ? 0.03 : 0.05, 0), 1]);
    parts.push([new THREE.CylinderGeometry(big ? 0.075 : 0.05, big ? 0.075 : 0.05, big ? 0.22 : 0.15, 12).translate(0, big ? -0.31 : -0.22, 0), 1]);
    parts.push([new THREE.CylinderGeometry(r1 * 1.18, r1 * 1.18, 0.06, 10).translate(0, L + 0.02, 0), 1]);
    for (const [g, f] of parts) { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, f, 0); }
    const g = mergeGeometries(parts.map((p) => p[0]), false);

    const uTheta = uniform(0), uBounce = uniform(0);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.42 });
    m.name = 'barrier-arm';
    const pg = positionGeometry;
    const stripe = bands(pg.y, 0.6, 0.25);
    let c = mix(color(0xf2b60c), color(0x171716), stripe);
    const n = mx_fractal_noise_float(pg.mul(vec3(9.0, 0.6, 9.0)).add(dev.x), 2, 2.0, 0.5, 1.0);
    c = c.mul(float(0.95).sub(n.mul(0.07)));
    c = mix(c, vec3(0.012), uv().x);
    m.colorNode = c;
    m.roughnessNode = float(0.4).add(n.mul(0.06)).add(uv().x.mul(0.15));
    const xi = clamp(pg.y.div(L), 0.0, 1.0);
    const f = xi.mul(xi).mul(float(6.0).sub(xi.mul(4.0)).add(xi.mul(xi))).div(3.0);
    m.positionNode = pg.add(vec3(f.mul(sin(uTheta).mul(sag).add(uBounce)).mul(side), 0, 0));

    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'arm';
    const pivot = new THREE.Group();
    pivot.position.set(px, py, pz).applyMatrix4(dev.M);
    pivot.rotation.y = dev.rotY;
    const spin = new THREE.Group();          // rotation about the device-local Z axis
    spin.add(mesh);
    pivot.add(spin);
    root.add(pivot);
    return { pivot, spin, mesh, uTheta, uBounce, side, L, sag, tags, dev };
  }

  // hanging tags near the main-arm tips (instanced, re-posed every frame)
  const tagGeo = new THREE.BoxGeometry(0.045, 0.22, 0.006).translate(0, -0.12, 0);
  const tagS = [5.75, 6.3, 6.85];
  const tagMesh = new THREE.InstancedMesh(tagGeo, mat('stripes-yb', { period: 0.11 }), 6);
  tagMesh.castShadow = false; tagMesh.frustumCulled = false; tagMesh.name = 'arm-tags';
  root.add(tagMesh);

  // ── build both devices ───────────────────────────────────────────────────
  device({ x: C.deviceNE.x, z: C.deviceNE.z, rotY: Math.PI, top: 'bell', name: 'NE' });
  device({ x: C.deviceSW.x, z: C.deviceSW.z, rotY: 0, top: 'omni', name: 'SW' });

  // ── relay cabinets + pipe fence (NW corner, north of the track) ─────────
  {
    const padTop = cfg.slopeY(-4.4) + 0.19;
    B.add(box(0.92, 0.76, 2.12), concrete, T(-5.5, padTop - 0.38, -4.4));
    const cab = (cz, w, h, d, m, seed) => {
      const x = -5.475, y = padTop;
      B.add(withHeightUV(box(d, h, w).translate(0, h / 2, 0)), m, T(x, y, cz));
      B.add(withHeightUV(box(d + 0.07, 0.05, w + 0.07), -(h + 0.025)), m, T(x + 0.01, y + h + 0.025, cz, 0, 0, -0.06));
      B.add(box(0.012, h - 0.12, 0.012), blackMat, T(x + d / 2 + 0.002, y + h / 2, cz), { castShadow: false });
      B.add(box(0.012, 0.012, w - 0.08), blackMat, T(x + d / 2 + 0.002, y + 0.08, cz), { castShadow: false });
      for (const s of [-1, 1]) B.add(box(0.03, 0.12, 0.025), steel, T(x + d / 2 + 0.015, y + h * 0.55, cz + s * 0.06));
      for (let i = 0; i < 5; i++) for (const s of [-1, 1]) B.add(withHeightUV(box(d * 0.6, 0.012, 0.02), -(h * 0.62 + i * 0.045)), m, T(x, y + h * 0.62 + i * 0.045, cz + s * (w / 2 + 0.006), s * 0.5, 0, 0), { castShadow: false });
      B.add(atlas.plane(0.22, 0.1, seed ? 'cab' : 'danger'), atlas.material, T(x + d / 2 + 0.003, y + h * 0.78, cz, 0, Math.PI / 2, 0), { castShadow: false });
      for (const s of [-0.12, 0.12]) B.add(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), blackMat, T(x - 0.15, y - 0.12, cz + s));
    };
    cab(-3.95, 0.85, 1.55, 0.55, cabGrey, 1);
    cab(-4.88, 0.72, 1.35, 0.55, cabBrown, 0);
    // fence: posts + two rails on N, W, S sides (east side open toward the sidewalk)
    const fx0 = -6.18, fx1 = -4.98, fz0 = -5.66, fz1 = -3.14, fy = cfg.slopeY(-4.4) + 0.15;
    const posts = [[fx1, fz0], [fx0, fz0], [fx0, -4.4], [fx0, fz1], [fx1, fz1]];
    for (const [px, pz] of posts) B.add(new THREE.CylinderGeometry(0.024, 0.024, 1.15, 8).translate(0, 0.575, 0), steel, T(px, fy - 0.05, pz));
    for (const ry of [0.5, 1.02]) {
      const seg = (a, b) => B.add(geom.cylinderBetween(new THREE.Vector3(a[0], fy + ry, a[1]), new THREE.Vector3(b[0], fy + ry, b[1]), 0.019, 0.019, 6), steel);
      seg([fx1, fz0], [fx0, fz0]); seg([fx0, fz0], [fx0, fz1]); seg([fx0, fz1], [fx1, fz1]);
    }
    ctx.addCollider({ type: 'box', min: [fx0 - 0.05, fy - 0.3, fz0 - 0.05], max: [fx1 + 0.05, fy + 1.9, fz1 + 0.05] });
  }

  root.add(B.build('crossing'));

  // ── state machine ───────────────────────────────────────────────────────
  const state = { warning: false, arm: 0, lampPhase: 0, lampA: 0, lampB: 0, dir: 0, lampsOn: false };
  let warnClock = 0, releaseClock = 0, u = 0, flashT = 0, bounceT = 99, bounceAmp = 0;
  function setWarning(active, dir = 0) {
    active = !!active;
    if (active) {
      if (!state.warning) {
        state.warning = true;
        warnClock = u > 0.001 ? DELAY_DOWN : 0;         // re-trigger while rising → go down at once
        if (!state.lampsOn) { flashT = 0; state.lampsOn = true; }
      }
      if (dir) state.dir = Math.sign(dir);
    } else if (state.warning) {
      state.warning = false; releaseClock = 0;
    }
  }
  const ease = (x) => x * x * (3 - 2 * x);
  const sq = (p, a, b) => smooth01((p - a) / 0.035) * (1 - smooth01((p - b) / 0.035));
  const smooth01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);
  const _ax = new THREE.Vector3(1, 0, 0), _ay = new THREE.Vector3(0, 1, 0);
  let tt = 0;

  function update(dt) {
    tt += dt;
    // arm motion
    if (state.warning) {
      warnClock += dt;
      if (warnClock >= DELAY_DOWN && u < 1) { u = Math.min(1, u + dt / DUR_DOWN); if (u >= 1) { bounceT = 0; bounceAmp = 0.06; } }
    } else if (state.lampsOn) {
      releaseClock += dt;
      if (releaseClock >= DELAY_UP && u > 0) { u = Math.max(0, u - dt / DUR_UP); if (u <= 0) { bounceT = 0; bounceAmp = -0.012; } }
      if (releaseClock >= DELAY_UP && u <= 0) { state.lampsOn = false; state.dir = 0; }
    }
    bounceT += dt;
    const bounce = bounceAmp * Math.exp(-bounceT / 0.45) * Math.sin(bounceT * Math.PI * 2 * 1.7);
    const a = ease(u);
    state.arm = a;
    const theta = a * Math.PI / 2;
    for (const A of arms) {
      const th = theta + (A.side > 0 ? bounce * 0.12 : 0);
      A.spin.rotation.z = -A.side * th;
      A.uTheta.value = th;
      A.uBounce.value = A.side > 0 ? bounce : 0;
    }
    // lamps
    if (state.lampsOn) flashT += dt;
    const ph = state.lampsOn ? (flashT % LAMP_PERIOD) / LAMP_PERIOD : 0;
    state.lampPhase = ph;
    const la = state.lampsOn ? sq(ph, 0.0, 0.5) + sq(ph, 1.0, 1.5) : 0;
    const lb = state.lampsOn ? sq(ph, 0.5, 1.0) : 0;
    state.lampA = la; state.lampB = lb;
    uA.value = la; uB.value = lb;
    uArrP.value = state.lampsOn && state.dir > 0 ? 1 : 0;
    uArrN.value = state.lampsOn && state.dir < 0 ? 1 : 0;
    for (const { light, dev } of lights) {
      const upper = la >= lb;
      _v.set(-0.5, upper ? 3.3 : 2.8, 1.0).applyMatrix4(dev.M);
      light.position.copy(_v);
      light.intensity = 2.2 * Math.max(la, lb);
    }
    // hanging tags at the main-arm tips
    let k = 0;
    for (const A of arms) {
      if (!A.tags) continue;
      const th = A.spin.rotation.z;   // = -theta
      for (let i = 0; i < tagS.length; i++) {
        const s = tagS[i], xi = s / A.L;
        const f = xi * xi * (6 - 4 * xi + xi * xi) / 3;
        const dx = f * (Math.sin(A.uTheta.value) * A.sag + A.uBounce.value);
        // point (dx, s, 0) in spin space → device-local (rotation about Z by th) → world
        const lx = dx * Math.cos(th) - s * Math.sin(th), ly = dx * Math.sin(th) + s * Math.cos(th);
        _v.set(lx, ly, 0).applyQuaternion(_q.setFromAxisAngle(_ay, A.dev.rotY)).add(A.pivot.position);
        const swing = 0.1 * Math.sin(tt * 2.3 + i * 1.7 + A.dev.x) + bounce * 2.5;
        _q2.setFromAxisAngle(_ax, swing);
        _m.compose(_v, _q.clone().multiply(_q2), _one);
        tagMesh.setMatrixAt(k++, _m);
      }
    }
    tagMesh.instanceMatrix.needsUpdate = true;
  }

  // dev harness: ?warn=1[&dir=±1] starts with the warning active
  if (ctx.params?.get('warn') === '1') setWarning(true, Number(ctx.params.get('dir') || -1));
  update(0);

  const bells = devices.map((d) => new THREE.Vector3(0, 4.6, 0).applyMatrix4(d.M));
  return { root, update, setWarning, state, bells, devices };
}
