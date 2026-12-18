// ─────────────────────────────────────────────────────────────────────────────
//  Cast-iron covers (manholes, hydrant, valves) and steel gratings — canvas atlas,
//  flush with the road surface (follow slopeY), one material.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { texture, uv, float, vec3, mix, smoothstep, dot, clamp } from 'three/tsl';
import { Atlas, surfY, surfNormal, vc, FONT_JP } from './common.js';

function ironBase(g, cx, cy, r, rnd) {
  g.fillStyle = '#2a2826'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
  g.strokeStyle = '#4a4744'; g.lineWidth = r * 0.07; g.beginPath(); g.arc(cx, cy, r * 0.95, 0, 7); g.stroke();
  g.strokeStyle = '#121110'; g.lineWidth = r * 0.025; g.beginPath(); g.arc(cx, cy, r * 0.9, 0, 7); g.stroke();
}
function grime(g, x, y, w, h, rnd, n = 300) {
  for (let i = 0; i < n; i++) {
    const a = 0.05 + rnd() * 0.12, br = rnd() < 0.5;
    g.fillStyle = br ? `rgba(110,62,28,${a})` : `rgba(10,10,10,${a})`;
    g.beginPath(); g.arc(x + rnd() * w, y + rnd() * h, 1 + rnd() * 6, 0, 7); g.fill();
  }
}

export function buildIron(rnd) {
  const A = new Atlas(1024, 1024, '#2a2826');
  // sewer manhole: concentric rings + radial petals + anti-slip dots, 「おすい」
  A.add('mh1', 508, 508, (g, x, y, w, h) => {
    const cx = x + w / 2, cy = y + h / 2, r = w / 2 - 2;
    ironBase(g, cx, cy, r, rnd);
    g.fillStyle = '#5b5752';
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2;
      g.save(); g.translate(cx, cy); g.rotate(a);
      g.beginPath(); g.ellipse(r * 0.55, 0, r * 0.26, r * 0.07, 0, 0, 7); g.fill(); g.restore();
    }
    for (let ring = 0.3; ring < 0.86; ring += 0.09) for (let k = 0; k < 60 * ring; k++) {
      const a = k / (60 * ring) * Math.PI * 2 + ring * 3;
      g.fillStyle = '#67625c'; g.beginPath(); g.arc(cx + Math.cos(a) * r * ring, cy + Math.sin(a) * r * ring, r * 0.016, 0, 7); g.fill();
    }
    g.fillStyle = '#3a3734'; g.beginPath(); g.arc(cx, cy, r * 0.24, 0, 7); g.fill();
    g.fillStyle = '#6e6962'; g.font = `900 ${r * 0.16}px ${FONT_JP}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('おすい', cx, cy - r * 0.04); g.font = `700 ${r * 0.07}px ${FONT_JP}`; g.fillText('鎌倉市', cx, cy + r * 0.12);
    grime(g, x, y, w, h, rnd);
  });
  // water / storm manhole: diamond checker
  A.add('mh2', 508, 508, (g, x, y, w, h) => {
    const cx = x + w / 2, cy = y + h / 2, r = w / 2 - 2;
    ironBase(g, cx, cy, r, rnd);
    g.save(); g.beginPath(); g.arc(cx, cy, r * 0.86, 0, 7); g.clip();
    g.translate(cx, cy); g.rotate(Math.PI / 4);
    for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
      g.fillStyle = (i + j) % 2 ? '#5e5a55' : '#34312e';
      g.fillRect(i * r * 0.1, j * r * 0.1, r * 0.085, r * 0.085);
    }
    g.restore();
    g.fillStyle = '#2f2c2a'; g.beginPath(); g.arc(cx, cy, r * 0.2, 0, 7); g.fill();
    g.fillStyle = '#6e6962'; g.font = `900 ${r * 0.14}px ${FONT_JP}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('雨水', cx, cy);
    grime(g, x, y, w, h, rnd);
  });
  // grating panel 1.0 m × 0.25 m (bars along the long axis every ~30 mm)
  A.add('grate', 1016, 254, (g, x, y, w, h) => {
    g.fillStyle = '#050505'; g.fillRect(x, y, w, h);
    g.fillStyle = '#76736d';
    g.fillRect(x, y, w, 10); g.fillRect(x, y + h - 10, w, 10); g.fillRect(x, y, 10, h); g.fillRect(x + w - 10, y, 10, h);
    for (let i = 0; i < 9; i++) g.fillRect(x + 10 + i * (w - 20) / 8 - 3, y, 6, h);       // cross bars
    for (let k = 0; k < 9; k++) g.fillRect(x, y + 10 + k * (h - 20) / 8 - 3, w, 6);       // bearing bars
    grime(g, x, y, w, h, rnd, 500);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(95,70,40,${0.2 + rnd() * 0.3})`; g.fillRect(x + rnd() * w, y + 12 + rnd() * (h - 24), 8 + rnd() * 30, 5); }
  });
  // hydrant cover (yellow paint, worn)
  A.add('hyd', 252, 252, (g, x, y, w, h) => {
    const cx = x + w / 2, cy = y + h / 2, r = w / 2 - 2;
    ironBase(g, cx, cy, r, rnd);
    g.fillStyle = '#b8901c'; g.beginPath(); g.arc(cx, cy, r * 0.84, 0, 7); g.fill();
    g.fillStyle = '#2a2826'; g.font = `900 ${r * 0.32}px ${FONT_JP}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('消火栓', cx, cy);
    grime(g, x, y, w, h, rnd, 260);
  });
  // small valve cover (square)
  A.add('valve', 252, 252, (g, x, y, w, h) => {
    g.fillStyle = '#2c2a27'; g.fillRect(x, y, w, h);
    g.fillStyle = '#5a5651';
    for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) if ((i + j) % 2) g.fillRect(x + 16 + i * 22, y + 16 + j * 22, 16, 16);
    g.fillStyle = '#6e6962'; g.font = `900 34px ${FONT_JP}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('仕切弁', x + w / 2, y + h / 2);
    grime(g, x, y, w, h, rnd, 160);
  });
  const tex = A.texture({ srgb: true, anisotropy: 8 });
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = 'rs-iron';
  const t = texture(tex, uv());
  const lum = dot(t.rgb, vec3(0.3, 0.55, 0.15));
  const shine = smoothstep(0.03, 0.12, lum);                  // raised, tyre-polished metal
  const rust = clamp(t.r.sub(t.b).mul(6), 0, 1);
  m.colorNode = t.rgb;
  m.roughnessNode = mix(float(0.88), float(0.38), shine).add(rust.mul(0.3));
  m.metalnessNode = mix(float(0.15), float(0.75), shine).mul(float(1).sub(rust));
  return { cells: A.cells, material: m };
}

const _n = new THREE.Vector3(), _q = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
function remapUV(g, cell) {
  const a = g.attributes.uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, cell.u0 + a.getX(i) * (cell.u1 - cell.u0), cell.v0 + a.getY(i) * (cell.v1 - cell.v0));
  return g;
}
/** flush cover: round (r) or rect (w × d), rotation yaw, at (x,z) following the surface */
export function addCover(B, M, cells, { x, z, r = 0, w = 0, d = 0, cell, yaw = 0, lift = 0.003, y = null }) {
  const g = r ? new THREE.CircleGeometry(r, 36) : new THREE.PlaneGeometry(w, d);
  remapUV(g, cells[cell]);
  g.rotateX(-Math.PI / 2).rotateY(yaw);
  vc(g, 0, 0, 0);
  surfNormal(x, z, _n);
  _q.setFromUnitVectors(_Y, _n);
  _m.compose(_p.set(x, (y ?? surfY(x, z)) + lift, z), _q, _s);
  B.add(g, M.iron, _m.clone(), { castShadow: false });
}
/** row of 1 m grating panels between (x0,z0) and (x1,z1), width wd */
export function addGrating(B, M, cells, x0, z0, x1, z1, wd) {
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 1.0)), yaw = Math.atan2(x1 - x0, z1 - z0) - Math.PI / 2;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    addCover(B, M, cells, { x, z, w: L / n - 0.006, d: wd, cell: 'grate', yaw: -yaw });
  }
}
