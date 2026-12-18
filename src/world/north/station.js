// ─────────────────────────────────────────────────────────────────────────────
//  north/station.js — Kamakura-Kōkō-mae platform (north side of the track):
//  concrete platform with edge stones, white edge line and yellow tactile strip,
//  a steel shelter with a metal roof, benches, back mesh fence, lamp posts,
//  station-name board, and the entrance (ramp, IC-card gate posts, small roof)
//  at the west end.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { V, C, boxMM, quad, cyl, grid, cell4 } from './kit.js';

export function buildStation(ctx, K, B, laneY) {
  const { cfg } = ctx;
  const { M, mats, DEC } = K;
  const st = cfg.TRACK.station;
  const x0 = st.xMin, x1 = st.xMax, zB = st.platformZ0, zF = st.platformZ1, yP = st.platformY;
  const walk = [], cols = [];
  const conc = M('concrete'), steel = M('paint-gray'), white = M('paint-white-metal');

  // platform body + surface
  B.add(boxMM(x0, -0.7, zB, x1, yP - 0.06, zF - 0.06), conc, C(0.82));
  B.add(boxMM(x0, yP - 0.06, zB, x1, yP, zF - 0.42), M('paver'), C(1.08, 1.06, 1.0));
  B.add(boxMM(x0, yP - 0.16, zF - 0.42, x1, yP, zF + 0.04), conc, C(1.25, 1.24, 1.2));            // edge stones (lip)
  B.add(boxMM(x0, -0.7, zF - 0.4, x1, yP - 0.16, zF - 0.06), conc, C(0.55));                        // shadowed recess under the lip
  B.add(boxMM(x0, yP, zF - 0.34, x1, yP + 0.004, zF - 0.24), white, C(1.0), false);                  // white edge line
  B.add(boxMM(x0 + 0.5, yP, zF - 1.25, x1 - 0.5, yP + 0.006, zF - 0.95), M('paint-yellow'), C(1.0), false); // tactile strip
  for (let x = x0 + 1; x < x1 - 1; x += 7.5) B.add(quad(V(x, yP + 0.008, zF - 0.5), V(x + 5, yP + 0.008, zF - 0.5), V(x + 5, yP + 0.008, zF - 2.4), V(x, yP + 0.008, zF - 2.4), cell4(DEC.dirt)), mats.decal, C(0.55), false);
  walk.push(boxMM(x0, yP - 0.05, zB, x1, yP, zF));

  // shelter (x ∈ [−200, −168])
  const sx0 = -201, sx1 = -167, yr0 = yP + 3.05, yr1 = yP + 3.3;
  for (let x = sx0 + 1; x <= sx1 - 1; x += 4) {
    B.add(boxMM(x - 0.08, yP, -4.18, x + 0.08, yr0, -4.02), steel, C(0.75));
    B.add(boxMM(x - 0.06, yr0 - 0.25, -4.25, x + 0.06, yr0 - 0.05, -1.95), steel, C(0.75));
    cols.push({ type: 'box', min: [x - 0.12, yP, -4.22], max: [x + 0.12, yr0, -3.98] });
  }
  B.add(quad(V(sx0, yr1, -1.85), V(sx1, yr1, -1.85), V(sx1, yr0, -4.55), V(sx0, yr0, -4.55)), M('roof-metal', { side: THREE.DoubleSide }), C(0.95));
  B.add(boxMM(sx0, yr1 - 0.22, -1.92, sx1, yr1 + 0.02, -1.82), white, C(0.95));
  const tube = new THREE.MeshStandardNodeMaterial({ color: 0xf2f4f0, emissive: 0xe8f0ff, emissiveIntensity: 1.6, roughness: 0.4 }); tube.name = 'north-station-tube'; tube.vertexColors = true;
  const lampM = new THREE.MeshStandardNodeMaterial({ color: 0xf5f0e0, emissive: 0xfff1d8, emissiveIntensity: 2.2, roughness: 0.4 }); lampM.name = 'north-station-lamp'; lampM.vertexColors = true;
  const scrM = new THREE.MeshStandardNodeMaterial({ color: 0x223344, emissive: 0x3a7fd0, emissiveIntensity: 1.2, roughness: 0.3 }); scrM.name = 'north-station-screen'; scrM.vertexColors = true;
  for (let x = sx0 + 3; x < sx1 - 2; x += 6) {   // fluorescent fixtures (dim, on)
    B.add(boxMM(x - 0.6, yr0 - 0.12, -3.1, x + 0.6, yr0 - 0.06, -3.0), tube, C(1), false);
  }
  // benches
  for (const x of [-196, -189, -182, -175]) {
    for (const dx of [-0.7, 0.7]) B.add(boxMM(x + dx - 0.03, yP, -4.0, x + dx + 0.03, yP + 0.42, -3.6), steel, C(0.6));
    B.add(boxMM(x - 0.9, yP + 0.42, -4.02, x + 0.9, yP + 0.46, -3.58), M('plastic-gray'), C(0.55, 0.75, 1.1));
    B.add(boxMM(x - 0.9, yP + 0.5, -4.08, x + 0.9, yP + 0.85, -4.03), M('plastic-gray'), C(0.55, 0.75, 1.1));
  }
  // back fence + end fences (mesh)
  const fence = (ax, az, bx, bz, y0, h) => {
    const L = Math.hypot(bx - ax, bz - az);
    B.add(quad(V(ax, y0 + 0.05, az), V(bx, y0 + 0.05, bz), V(bx, y0 + h, bz), V(ax, y0 + h, az), [0, 0, L / 0.06, (h - 0.05) / 0.06]), mats.mesh, C(0.85), false);
    const n = Math.max(1, Math.round(L / 2.2));
    for (let k = 0; k <= n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; B.add(cyl(x, y0, z, 0.03, 0.03, h + 0.05, 6), M('steel-galvanized'), C(0.85), false); }
    B.add(segBoxLine(ax, az, bx, bz, y0 + h, 0.034), M('steel-galvanized'), C(0.85), false);
  };
  const segBoxLine = (ax, az, bx, bz, y, r) => { const g = new THREE.CylinderGeometry(r, r, Math.hypot(bx - ax, bz - az), 6, 1, true); g.rotateZ(Math.PI / 2); g.rotateY(-Math.atan2(bz - az, bx - ax)); g.translate((ax + bx) / 2, y, (az + bz) / 2); return g; };
  fence(x0 + 8, zB + 0.05, x1, zB + 0.05, yP, 1.25);
  fence(x1 - 0.05, zB, x1 - 0.05, zF - 0.6, yP, 1.1);
  cols.push({ type: 'box', min: [x0, yP, zB - 0.1], max: [x1, yP + 1.5, zB + 0.12] }, { type: 'box', min: [x1 - 0.15, yP, zB], max: [x1 + 0.1, yP + 1.5, zF - 0.5] });

  // lamp posts
  for (let x = x0 + 6; x < x1; x += 13) {
    if (x > sx0 - 1 && x < sx1 + 1) continue;
    B.add(cyl(x, yP, zB + 0.35, 0.07, 0.055, 3.9, 8), steel, C(0.7));
    B.add(boxMM(x - 0.12, yP + 3.85, zB + 0.35, x + 0.12, yP + 3.95, zB + 1.1), steel, C(0.7));
    B.add(boxMM(x - 0.1, yP + 3.8, zB + 0.8, x + 0.1, yP + 3.85, zB + 1.08), lampM, C(1), false);
  }
  // station name board (faces the track)
  const bx = -186;
  for (const dx of [-0.75, 0.75]) B.add(cyl(bx + dx, yP, -3.85, 0.045, 0.045, 2.6, 8), white, C(0.9));
  B.add(boxMM(bx - 0.85, yP + 1.82, -3.9, bx + 0.85, yP + 2.48, -3.82), white, C(0.95));
  B.add(quad(V(bx - 0.82, yP + 1.85, -3.815), V(bx + 0.82, yP + 1.85, -3.815), V(bx + 0.82, yP + 2.45, -3.815), V(bx - 0.82, yP + 2.45, -3.815), [0, 0, 1, 1]), mats.sign, null, false);

  // west entrance: plaza, ramp, gate posts, small roof
  const ly = laneY(-228, -5);
  const ramp = grid(1, 6, (i, j) => { const x = -232 + 10 * (j / 6); return [x, ly + (yP - ly) * (j / 6), i ? -4.45 : -2.35, x, i]; }, new THREE.Vector3(0, 1, 0));
  B.add(ramp, M('paver'), C(1.02)); walk.push(ramp);
  B.add(boxMM(-232, -0.6, -4.45, -222, ly - 0.02, -2.35), conc, C(0.8));
  for (const z of [-4.5, -2.3]) {
    B.add(new THREE.BufferGeometry().copy(grid(1, 6, (i, j) => { const x = -232 + 10 * (j / 6); return [x, i ? ly + (yP - ly) * (j / 6) + 0.12 : ly - 0.3, z, x, i]; }, new THREE.Vector3(0, 0, z < -3 ? -1 : 1))), conc, C(0.9));
    B.add(segBoxLine(-232, z, -222, z, 0, 0.022).translate(0, 0, 0).applyMatrix4(new THREE.Matrix4().makeShear(0, 0, (yP - ly) / 10, 0, 0, 0).setPosition(0, ly + 0.9 + (232 * (yP - ly) / 10), 0)), M('steel-galvanized'), C(0.9), false);
  }
  for (const z of [-3.7, -2.75]) {
    B.add(boxMM(-219.3, yP, z - 0.12, -218.8, yP + 1.0, z + 0.12), M('plastic-gray'), C(1.3, 1.3, 1.35));
    B.add(boxMM(-219.25, yP + 1.0, z - 0.1, -218.85, yP + 1.03, z + 0.1), scrM, C(1), false);
  }
  B.add(boxMM(-224, yP + 2.75, -4.6, -214, yP + 2.9, -1.95), M('roof-metal'), C(0.85));
  for (const [x, z] of [[-223.6, -4.4], [-214.4, -4.4], [-223.6, -2.1], [-214.4, -2.1]]) B.add(cyl(x, yP, z, 0.06, 0.06, 2.75, 8), white, C(0.9));
  // timetable / notice board
  B.add(boxMM(-226.5, 0.3, -6.9, -224.5, 2.0, -6.8), white, C(0.9));
  B.add(quad(V(-226.4, 0.95, -6.79), V(-224.6, 0.95, -6.79), V(-224.6, 1.9, -6.79), V(-226.4, 1.9, -6.79), cell4(7)), mats.win, C(1.6), false);

  return { walk, cols };
}
