// ─────────────────────────────────────────────────────────────────────────────
//  Parked city bicycles (ママチャリ) and 50 cc scooters — procedural, local frame:
//  forward = +X, ground y = 0, centre between the wheels at x = 0.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { vcolor, vc } from './common.js';

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
function tube(geom, a, b, r, seg = 6) { return geom.cylinderBetween(a, b, r, r, seg, false); }

/** returns [{ g, m }] parts for one bicycle */
export function bicycleParts(geom, M, { frame = 0xc0c4c8, rnd }) {
  const P = [];
  const paint = (g, hex = frame) => P.push({ g: vcolor(g, hex), m: M.paintVC });
  const chrome = (g) => P.push({ g: vc(g, 0.2, 0.2, 0.2), m: M.chrome });
  const rubber = (g) => P.push({ g: vc(g, 0, 0.3, 0), m: M.rubber });
  for (const wx of [-0.53, 0.53]) {
    rubber(new THREE.TorusGeometry(0.31, 0.022, 6, 30).translate(wx, 0.33, 0));
    chrome(new THREE.TorusGeometry(0.29, 0.009, 4, 30).translate(wx, 0.33, 0));
    chrome(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 8).rotateX(Math.PI / 2).translate(wx, 0.33, 0));
    for (let k = 0; k < 6; k++) chrome(new THREE.BoxGeometry(0.0035, 0.57, 0.0035).rotateZ(k * Math.PI / 6).translate(wx, 0.33, (k % 2 ? 0.012 : -0.012)));
    const fender = new THREE.TorusGeometry(0.35, 0.02, 3, 14, Math.PI * 0.85).scale(1, 1, 2.4).rotateZ(wx > 0 ? Math.PI * 0.08 : Math.PI * 0.07).translate(wx, 0.33, 0);
    paint(fender, frame);
  }
  const fr = 0.018;
  paint(tube(geom, V(0.42, 0.6), V(0.38, 0.8), fr * 1.2));                // head tube
  paint(tube(geom, V(0.41, 0.64), V(0.1, 0.3), fr * 1.3));                // down tube (step-through)
  paint(tube(geom, V(0.1, 0.3), V(-0.1, 0.27), fr * 1.3));
  paint(tube(geom, V(-0.1, 0.27), V(-0.22, 0.74), fr * 1.15));            // seat tube
  for (const s of [-1, 1]) {
    paint(tube(geom, V(-0.1, 0.27, s * 0.035), V(-0.53, 0.33, s * 0.06), fr * 0.7));
    paint(tube(geom, V(-0.21, 0.7, s * 0.03), V(-0.53, 0.33, s * 0.06), fr * 0.65));
    chrome(tube(geom, V(0.4, 0.66, s * 0.03), V(0.53, 0.33, s * 0.055), fr * 0.75));
  }
  chrome(tube(geom, V(0.38, 0.8), V(0.36, 0.98), 0.012));
  const hb = [V(0.27, 0.98, -0.29), V(0.36, 0.99, -0.12), V(0.38, 0.99, 0), V(0.36, 0.99, 0.12), V(0.27, 0.98, 0.29)];
  for (let i = 0; i < hb.length - 1; i++) chrome(tube(geom, hb[i], hb[i + 1], 0.011));
  for (const s of [-1, 1]) rubber(tube(geom, V(0.27, 0.98, s * 0.29), V(0.22, 0.975, s * 0.33), 0.016));
  chrome(tube(geom, V(-0.22, 0.74), V(-0.24, 0.81), 0.013));
  rubber(new THREE.BoxGeometry(0.26, 0.07, 0.17).translate(-0.25, 0.84, 0));
  // rear carrier
  chrome(new THREE.BoxGeometry(0.38, 0.012, 0.14).translate(-0.5, 0.71, 0));
  for (const s of [-1, 1]) chrome(tube(geom, V(-0.62, 0.71, s * 0.06), V(-0.53, 0.33, s * 0.06), 0.006));
  // chain guard, kick stand, lamp
  paint(new THREE.BoxGeometry(0.46, 0.09, 0.012).translate(-0.31, 0.3, 0.075), frame);
  chrome(tube(geom, V(-0.48, 0.3, 0.07), V(-0.6, 0.0, 0.16), 0.008));
  chrome(new THREE.CylinderGeometry(0.035, 0.03, 0.07, 8).rotateZ(Math.PI / 2).translate(0.5, 0.7, 0));
  // front basket (wire)
  const bx = 0.56, by = 0.86, bw = 0.34, bh = 0.24, bd = 0.32;
  const c = [];
  for (const yy of [by - bh / 2, by + bh / 2]) {
    c.push([V(bx - bw / 2, yy, -bd / 2), V(bx + bw / 2, yy, -bd / 2)], [V(bx - bw / 2, yy, bd / 2), V(bx + bw / 2, yy, bd / 2)],
      [V(bx - bw / 2, yy, -bd / 2), V(bx - bw / 2, yy, bd / 2)], [V(bx + bw / 2, yy, -bd / 2), V(bx + bw / 2, yy, bd / 2)]);
  }
  for (let k = 0; k <= 6; k++) {
    const t = -bd / 2 + bd * k / 6;
    c.push([V(bx - bw / 2, by - bh / 2, t), V(bx - bw / 2, by + bh / 2, t)], [V(bx + bw / 2, by - bh / 2, t), V(bx + bw / 2, by + bh / 2, t)]);
  }
  for (let k = 1; k < 4; k++) { const t = bx - bw / 2 + bw * k / 4; c.push([V(t, by - bh / 2, -bd / 2), V(t, by + bh / 2, -bd / 2)], [V(t, by - bh / 2, bd / 2), V(t, by + bh / 2, bd / 2)]); }
  for (const [a, b] of c) chrome(tube(geom, a, b, 0.0035, 3));
  chrome(new THREE.BoxGeometry(bw, 0.004, bd).translate(bx, by - bh / 2, 0));
  if (rnd() < 0.5) P.push({ g: vcolor(new THREE.BoxGeometry(0.22, 0.12, 0.2).translate(bx, by - 0.05, 0.02), 0xe8e2d0), m: M.paintVC }); // bag in basket
  return P;
}

export function scooterParts(geom, M, { body = 0xf0eee6, accent = 0x222222, rnd }) {
  const P = [];
  const paint = (g, hex) => P.push({ g: vcolor(g, hex), m: M.paintVC });
  const chrome = (g) => P.push({ g: vc(g, 0.2, 0.2, 0.2), m: M.chrome });
  const rubber = (g) => P.push({ g: vc(g, 0, 0.3, 0), m: M.rubber });
  for (const wx of [-0.6, 0.6]) {
    rubber(new THREE.TorusGeometry(0.17, 0.05, 8, 24).scale(1, 1, 1.1).translate(wx, 0.215, 0));
    chrome(new THREE.CylinderGeometry(0.12, 0.12, 0.09, 16).rotateX(Math.PI / 2).translate(wx, 0.215, 0));
  }
  paint(new THREE.BoxGeometry(0.55, 0.06, 0.3).translate(0.08, 0.27, 0), 0x2a2a2a);                          // floorboard
  paint(new THREE.BoxGeometry(0.12, 0.58, 0.38).rotateZ(-0.25).translate(0.43, 0.55, 0), body);              // leg shield
  paint(new THREE.SphereGeometry(0.5, 16, 10).scale(0.5, 0.42, 0.36).translate(0.52, 0.42, 0), body);        // front fender cowl
  paint(new THREE.BoxGeometry(0.2, 0.18, 0.3).rotateZ(-0.3).translate(0.53, 0.93, 0), body);                 // head cowl
  P.push({ g: vcolor(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 14).rotateZ(Math.PI / 2).translate(0.64, 0.95, 0), 0xfaf6e8), m: M.paintVC });
  paint(new THREE.SphereGeometry(0.5, 18, 12).scale(0.95, 0.5, 0.36).translate(-0.33, 0.5, 0), body);        // rear body
  paint(new THREE.BoxGeometry(0.62, 0.08, 0.3).translate(-0.3, 0.76, 0), accent);                             // seat
  paint(new THREE.BoxGeometry(0.62, 0.03, 0.26).translate(-0.3, 0.72, 0), 0x3a3a3a);
  chrome(tube(geom, V(0.47, 0.8), V(0.6, 0.22), 0.022));
  chrome(tube(geom, V(0.48, 1.02, -0.31), V(0.48, 1.02, 0.31), 0.012));
  for (const s of [-1, 1]) {
    rubber(tube(geom, V(0.48, 1.02, s * 0.25), V(0.48, 1.02, s * 0.33), 0.018));
    chrome(tube(geom, V(0.47, 1.02, s * 0.2), V(0.42, 1.24, s * 0.26), 0.005));
    chrome(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 12).rotateZ(Math.PI / 2).translate(0.42, 1.26, s * 0.27));
  }
  P.push({ g: vcolor(new THREE.BoxGeometry(0.04, 0.05, 0.12).translate(-0.8, 0.55, 0), 0xb8141c), m: M.paintVC }); // tail lamp
  chrome(tube(geom, V(-0.62, 0.32, 0.12), V(-0.15, 0.3, 0.14), 0.025));                                         // muffler
  if (rnd() < 0.6) paint(new THREE.BoxGeometry(0.36, 0.3, 0.38).translate(-0.62, 0.97, 0), rnd() < 0.5 ? 0xe9e6dc : 0x2a2b2e); // top box
  chrome(tube(geom, V(-0.15, 0.25, 0.12), V(-0.22, 0.0, 0.2), 0.009));                                          // side stand
  return P;
}
