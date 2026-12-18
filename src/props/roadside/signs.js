// ─────────────────────────────────────────────────────────────────────────────
//  Japanese road-sign faces (canvas atlas) + plate / post assemblies.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import {
  Atlas, SHAPES, pathPts, shapeGeo, weatherRegion, setVC, vc, vcPost, groundAt,
  FONT_JP, FONT_EN, FONT_DIN, ringCyl } from './common.js';

const S = 504;
const BLUE = '#1f56a6', RED = '#c8202c', WHITE = '#f4f2ec', YEL = '#f2be0a', BLACK = '#161616', GREEN = '#1b6a45';

function textFit(g, txt, x, y, maxW, font, size, color, { align = 'center', base = 'middle', sx = 1 } = {}) {
  g.font = `${font.replace('{s}', size)}`;
  const w = g.measureText(txt).width * sx;
  const k = w > maxW ? maxW / w : 1;
  g.save(); g.translate(x, y); g.scale(sx * k, 1);
  g.fillStyle = color; g.textAlign = align; g.textBaseline = base; g.fillText(txt, 0, 0);
  g.restore();
}
const centroidInset = (pts, cx, cy, k) => pts.map(([u, v]) => [cx + (u - cx) * k, cy + (v - cy) * k]);

export function buildSignAtlas(rnd) {
  const A = new Atlas(2048, 2048, '#d8d8d4');
  const W = (g, x, y, w, h, o) => weatherRegion(g, x, y, w, h, rnd, o);

  // 止まれ (330-A) — inverted triangle, red, white border, 止まれ / STOP
  A.add('tomare', S, S, (g, x, y, w, h) => {
    g.fillStyle = WHITE; g.fillRect(x, y, w, h);
    const pts = SHAPES.triDown();
    g.fillStyle = WHITE; pathPts(g, pts, x, y, w, h); g.fill();
    g.fillStyle = '#c4242c'; pathPts(g, centroidInset(pts, 0, 0.144, 0.84), x, y, w, h); g.fill();
    textFit(g, '止まれ', x + w / 2, y + h * 0.34, w * 0.52, `900 {s}px ${FONT_JP}`, 104, WHITE);
    textFit(g, 'STOP', x + w / 2, y + h * 0.5, w * 0.26, `700 {s}px ${FONT_EN}`, 50, WHITE);
    W(g, x, y, w, h, { fade: 0.16, fadeCol: '255,215,195', dirt: 0.6, rust: 0.5, bolts: [[x + w * 0.5, y + h * 0.2], [x + w * 0.5, y + h * 0.64]] });
  });
  // 横断歩道 (407-A) — blue square, white triangle, pedestrians on a zebra
  A.add('oudan', S, S, (g, x, y, w, h) => {
    g.fillStyle = BLUE; g.fillRect(x, y, w, h);
    g.strokeStyle = WHITE; g.lineWidth = w * 0.018; pathPts(g, SHAPES.square(), x, y, w, h, 0.06); g.stroke();
    g.fillStyle = WHITE; pathPts(g, [[-0.4, -0.33], [0.4, -0.33], [0, 0.38]], x, y, w, h); g.fill();
    g.fillStyle = BLACK;
    for (let i = 0; i < 4; i++) g.fillRect(x + w * (0.27 + i * 0.125), y + h * 0.72, w * 0.07, h * 0.06);
    const fig = (cx, top, s, dir) => {             // simple walking figure
      g.lineCap = 'round'; g.strokeStyle = BLACK; g.lineWidth = w * 0.045 * s;
      g.beginPath(); g.arc(x + w * cx, y + h * top, w * 0.038 * s, 0, 7); g.fill();
      const nx = x + w * cx, ny = y + h * (top + 0.07 * s), hy = y + h * (top + 0.25 * s);
      g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx - dir * w * 0.01, hy); g.stroke();
      g.beginPath(); g.moveTo(nx - dir * w * 0.01, hy); g.lineTo(nx + dir * w * 0.06 * s, y + h * (top + 0.4 * s)); g.stroke();
      g.beginPath(); g.moveTo(nx - dir * w * 0.01, hy); g.lineTo(nx - dir * w * 0.06 * s, y + h * (top + 0.4 * s)); g.stroke();
      g.beginPath(); g.moveTo(nx, ny + h * 0.02); g.lineTo(nx + dir * w * 0.07 * s, y + h * (top + 0.17 * s)); g.stroke();
    };
    fig(0.46, 0.3, 1.0, -1); fig(0.585, 0.43, 0.68, -1);
    g.lineWidth = w * 0.025; g.beginPath(); g.moveTo(x + w * 0.5, y + h * 0.47); g.lineTo(x + w * 0.56, y + h * 0.53); g.stroke();
    W(g, x, y, w, h, { fade: 0.14, dirt: 0.5, rust: 0.4 });
  });
  // 駐車禁止 (316) — blue disc, red ring + slash
  A.add('chusha', S, S, (g, x, y, w, h) => {
    g.fillStyle = RED; g.fillRect(x, y, w, h);
    g.fillStyle = '#2059ad'; g.beginPath(); g.arc(x + w / 2, y + h / 2, w * 0.41, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(x + w / 2, y + h / 2, w * 0.41, 0, 7); g.clip();
    g.translate(x + w / 2, y + h / 2); g.rotate(Math.PI / 4); g.fillStyle = RED; g.fillRect(-w * 0.5, -w * 0.04, w, w * 0.08); g.restore();
    W(g, x, y, w, h, { fade: 0.2, fadeCol: '255,220,205', dirt: 0.5, rust: 0.35 });
  });
  // 踏切あり (211) — yellow diamond, electric car
  A.add('fumikiri', S, S, (g, x, y, w, h) => {
    g.fillStyle = BLACK; g.fillRect(x, y, w, h);
    g.fillStyle = YEL; pathPts(g, SHAPES.diamond(), x, y, w, h); g.fill();
    g.strokeStyle = BLACK; g.lineWidth = w * 0.022; pathPts(g, SHAPES.diamond(), x, y, w, h, 0.1); g.stroke();
    const cx = x + w / 2, cy = y + h * 0.53, bw = w * 0.42, bh = h * 0.16;
    g.fillStyle = BLACK;
    g.beginPath(); g.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, w * 0.03); g.fill();
    g.fillStyle = YEL;
    for (let i = 0; i < 4; i++) g.fillRect(cx - bw / 2 + w * (0.035 + i * 0.09), cy - bh * 0.3, w * 0.055, bh * 0.32);
    g.fillStyle = BLACK;
    for (const s of [-1, 1]) { g.beginPath(); g.arc(cx + s * bw * 0.3, cy + bh * 0.62, w * 0.032, 0, 7); g.fill(); }
    g.fillRect(cx - bw * 0.62, cy + bh * 0.85, bw * 1.24, h * 0.014);
    g.strokeStyle = BLACK; g.lineWidth = w * 0.012;
    g.beginPath(); g.moveTo(cx - w * 0.06, cy - bh / 2); g.lineTo(cx, cy - bh / 2 - h * 0.08); g.lineTo(cx + w * 0.06, cy - bh / 2);
    g.moveTo(cx - w * 0.07, cy - bh / 2 - h * 0.08); g.lineTo(cx + w * 0.07, cy - bh / 2 - h * 0.08); g.stroke();
    W(g, x, y, w, h, { fade: 0.12, fadeCol: '255,250,225', dirt: 0.7, rust: 0.6 });
  });
  // 最高速度 30 (323)
  A.add('limit30', S, S, (g, x, y, w, h) => {
    g.fillStyle = RED; g.fillRect(x, y, w, h);
    g.fillStyle = WHITE; g.beginPath(); g.arc(x + w / 2, y + h / 2, w * 0.39, 0, 7); g.fill();
    textFit(g, '30', x + w / 2, y + h * 0.53, w * 0.56, `700 {s}px ${FONT_DIN}`, 260, '#1d4f9e', { sx: 0.82 });
    W(g, x, y, w, h, { fade: 0.15, fadeCol: '255,225,215', dirt: 0.5, rust: 0.35 });
  });
  // 国道134号 (118-A) route shield
  A.add('r134', S, S, (g, x, y, w, h) => {
    g.fillStyle = WHITE; g.fillRect(x, y, w, h);
    g.fillStyle = BLUE; pathPts(g, SHAPES.shield(), x, y, w, h); g.fill();
    g.strokeStyle = WHITE; g.lineWidth = w * 0.02; pathPts(g, SHAPES.shield(), x, y, w, h, 0.08); g.stroke();
    textFit(g, '134', x + w / 2, y + h * 0.42, w * 0.7, `700 {s}px ${FONT_DIN}`, 230, WHITE, { sx: 0.9 });
    W(g, x, y, w, h, { fade: 0.12, dirt: 0.5, rust: 0.3 });
  });
  // 大型貨物自動車等通行止め (305)
  A.add('truckNo', S, S, (g, x, y, w, h) => {
    g.fillStyle = RED; g.fillRect(x, y, w, h);
    g.fillStyle = WHITE; g.beginPath(); g.arc(x + w / 2, y + h / 2, w * 0.39, 0, 7); g.fill();
    g.fillStyle = BLACK;
    g.fillRect(x + w * 0.3, y + h * 0.38, w * 0.3, h * 0.2);
    g.beginPath(); g.moveTo(x + w * 0.61, y + h * 0.58); g.lineTo(x + w * 0.61, y + h * 0.42); g.lineTo(x + w * 0.69, y + h * 0.42);
    g.lineTo(x + w * 0.73, y + h * 0.5); g.lineTo(x + w * 0.73, y + h * 0.58); g.closePath(); g.fill();
    for (const ux of [0.36, 0.47, 0.67]) { g.beginPath(); g.arc(x + w * ux, y + h * 0.61, w * 0.035, 0, 7); g.fill(); }
    W(g, x, y, w, h, { fade: 0.15, dirt: 0.5, rust: 0.4 });
  });
  // pentagon board (railway-side) とまれ みよ
  A.add('pent', S, S, (g, x, y, w, h) => {
    g.fillStyle = WHITE; g.fillRect(x, y, w, h);
    g.save(); pathPts(g, SHAPES.triUpPent(), x, y, w, h); g.clip();
    g.fillStyle = RED; g.fillRect(x, y, w, h * 0.42);
    g.restore();
    g.strokeStyle = RED; g.lineWidth = w * 0.03; pathPts(g, SHAPES.triUpPent(), x, y, w, h, 0.03); g.stroke();
    textFit(g, '踏切', x + w / 2, y + h * 0.3, w * 0.36, `900 {s}px ${FONT_JP}`, 90, WHITE);
    textFit(g, 'とまれ', x + w / 2, y + h * 0.56, w * 0.7, `900 {s}px ${FONT_JP}`, 110, RED);
    textFit(g, 'みよ', x + w / 2, y + h * 0.78, w * 0.5, `900 {s}px ${FONT_JP}`, 110, BLACK);
    W(g, x, y, w, h, { fade: 0.1, dirt: 0.7, rust: 0.5 });
  });
  // bus stop head (round, double-sided)
  A.add('bus', S, S, (g, x, y, w, h) => {
    g.fillStyle = GREEN; g.fillRect(x, y, w, h);
    g.fillStyle = WHITE; g.beginPath(); g.arc(x + w / 2, y + h / 2, w * 0.43, 0, 7); g.fill();
    g.fillStyle = GREEN; g.beginPath(); g.roundRect(x + w * 0.3, y + h * 0.13, w * 0.4, h * 0.2, w * 0.03); g.fill();
    g.fillStyle = WHITE; for (let i = 0; i < 3; i++) g.fillRect(x + w * (0.33 + i * 0.115), y + h * 0.16, w * 0.09, h * 0.07);
    g.fillStyle = GREEN; for (const s of [0.38, 0.62]) { g.beginPath(); g.arc(x + w * s, y + h * 0.335, w * 0.03, 0, 7); g.fill(); }
    textFit(g, '鎌倉高校前', x + w / 2, y + h * 0.5, w * 0.74, `800 {s}px ${FONT_JP}`, 84, BLACK);
    textFit(g, 'Kamakura Kōkō-mae', x + w / 2, y + h * 0.62, w * 0.66, `600 {s}px ${FONT_EN}`, 34, BLACK);
    textFit(g, 'バスのりば  Bus Stop', x + w / 2, y + h * 0.73, w * 0.56, `600 {s}px ${FONT_JP}`, 28, GREEN);
    W(g, x, y, w, h, { fade: 0.1, dirt: 0.4, rust: 0.2 });
  });
  // 消火栓 sign (red, vertical)
  A.add('hydrant', 336, S, (g, x, y, w, h) => {
    g.fillStyle = '#c3242b'; g.fillRect(x, y, w, h);
    g.strokeStyle = WHITE; g.lineWidth = 8; g.strokeRect(x + 14, y + 14, w - 28, h - 28);
    g.fillStyle = WHITE; g.beginPath(); g.arc(x + w / 2, y + h * 0.2, w * 0.2, 0, 7); g.fill();
    textFit(g, '消', x + w / 2, y + h * 0.205, w * 0.3, `900 {s}px ${FONT_JP}`, 80, '#c3242b');
    ['消', '火', '栓'].forEach((c, i) => textFit(g, c, x + w / 2, y + h * (0.45 + i * 0.16), w * 0.6, `900 {s}px ${FONT_JP}`, 92, WHITE));
    W(g, x, y, w, h, { fade: 0.2, fadeCol: '255,215,200', dirt: 0.5, rust: 0.4 });
  });
  // direction board (108-A style), facing south-bound drivers at the junction
  A.add('dir', 2 * S, S, (g, x, y, w, h) => {
    g.fillStyle = '#1e54a2'; g.fillRect(x, y, w, h);
    g.strokeStyle = WHITE; g.lineWidth = h * 0.02; g.beginPath(); g.roundRect(x + h * 0.04, y + h * 0.04, w - h * 0.08, h - h * 0.08, h * 0.04); g.stroke();
    g.strokeStyle = WHITE; g.lineWidth = h * 0.06; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(x + w * 0.14, y + h * 0.6); g.lineTo(x + w * 0.86, y + h * 0.6); g.moveTo(x + w * 0.5, y + h * 0.6); g.lineTo(x + w * 0.5, y + h * 0.9); g.stroke();
    g.fillStyle = WHITE;
    for (const s of [-1, 1]) {
      const tx = x + w * (0.5 + s * 0.42);
      g.beginPath(); g.moveTo(tx + s * h * 0.07, y + h * 0.6); g.lineTo(tx - s * h * 0.06, y + h * 0.49); g.lineTo(tx - s * h * 0.06, y + h * 0.71); g.closePath(); g.fill();
    }
    textFit(g, '鎌倉', x + w * 0.26, y + h * 0.25, w * 0.3, `800 {s}px ${FONT_JP}`, 120, WHITE);
    textFit(g, 'Kamakura', x + w * 0.26, y + h * 0.43, w * 0.3, `600 {s}px ${FONT_EN}`, 46, WHITE);
    textFit(g, '藤沢', x + w * 0.74, y + h * 0.25, w * 0.3, `800 {s}px ${FONT_JP}`, 120, WHITE);
    textFit(g, 'Fujisawa', x + w * 0.74, y + h * 0.43, w * 0.3, `600 {s}px ${FONT_EN}`, 46, WHITE);
    textFit(g, '江の島 Enoshima', x + w * 0.74, y + h * 0.8, w * 0.36, `700 {s}px ${FONT_JP}`, 48, WHITE);
    textFit(g, '七里ヶ浜 Shichirigahama', x + w * 0.26, y + h * 0.8, w * 0.4, `700 {s}px ${FONT_JP}`, 44, WHITE);
    for (const s of [-1, 1]) {                       // small 134 shields
      const sx = x + w * (0.5 + s * 0.17), sy = y + h * 0.39, sw = h * 0.17;
      g.fillStyle = WHITE; pathPts(g, SHAPES.shield(), sx - sw / 2, sy - sw / 2, sw, sw); g.fill();
      g.fillStyle = '#1e54a2'; pathPts(g, SHAPES.shield(), sx - sw / 2, sy - sw / 2, sw, sw, 0.12); g.fill();
      textFit(g, '134', sx, sy - sw * 0.06, sw * 0.7, `700 {s}px ${FONT_DIN}`, 60, WHITE);
    }
    W(g, x, y, w, h, { fade: 0.12, dirt: 0.5, rust: 0.45 });
  });
  // supplementary plates (補助標識)
  const plate = (name, lines) => A.add(name, S, 168, (g, x, y, w, h) => {
    g.fillStyle = WHITE; g.fillRect(x, y, w, h);
    g.strokeStyle = '#2c2c2c'; g.lineWidth = 5; g.strokeRect(x + 10, y + 10, w - 20, h - 20);
    lines(g, x, y, w, h);
    W(g, x, y, w, h, { fade: 0.08, dirt: 0.6, rust: 0.5 });
  });
  plate('p820', (g, x, y, w, h) => textFit(g, '8 - 20', x + w / 2, y + h * 0.54, w * 0.7, `700 {s}px ${FONT_DIN}`, 110, BLACK));
  plate('p60', (g, x, y, w, h) => textFit(g, 'この先 60m', x + w / 2, y + h * 0.54, w * 0.82, `800 {s}px ${FONT_JP}`, 84, BLACK));
  plate('pTruck', (g, x, y, w, h) => textFit(g, '大型等', x + w / 2, y + h * 0.54, w * 0.6, `800 {s}px ${FONT_JP}`, 90, BLACK));
  // curve-mirror pole plate (vertical)
  A.add('mplate', 128, S, (g, x, y, w, h) => {
    g.fillStyle = WHITE; g.fillRect(x, y, w, h);
    ['と', 'ま', 'れ'].forEach((c, i) => textFit(g, c, x + w / 2, y + h * (0.1 + i * 0.13), w * 0.8, `900 {s}px ${FONT_JP}`, 70, RED));
    ['左', '右', '確', '認'].forEach((c, i) => textFit(g, c, x + w / 2, y + h * (0.5 + i * 0.11), w * 0.7, `800 {s}px ${FONT_JP}`, 54, BLACK));
    W(g, x, y, w, h, { fade: 0.1, dirt: 0.7, rust: 0.5 });
  });
  // generic aluminium back label (sticker / maintenance number)
  A.add('back', 256, 256, (g, x, y, w, h) => {
    g.fillStyle = '#a3a5a2'; g.fillRect(x, y, w, h);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? 60 : 230},${rnd() < 0.5 ? 60 : 230},${rnd() < 0.5 ? 60 : 230},0.06)`; g.fillRect(x + rnd() * w, y + rnd() * h, 2 + rnd() * 30, 1); }
  });
  const tex = A.texture({ srgb: true, anisotropy: 8 });
  const material = new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.42, metalness: 0 });
  material.name = 'rs-signface';
  return { cells: A.cells, material, tex };
}

// ── assemblies ───────────────────────────────────────────────────────────
/** side walls of a flat plate outline (normalised pts scaled w × h), thickness d centred on z = 0 */
export function edgeBand(pts, w, h, d) {
  const P = [], N = [], I = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [u0, v0] = pts[i], [u1, v1] = pts[(i + 1) % n];
    const x0 = u0 * w, y0 = v0 * h, x1 = u1 * w, y1 = v1 * h;
    let nx = y1 - y0, ny = -(x1 - x0); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    const b = P.length / 3;
    P.push(x0, y0, -d / 2, x1, y1, -d / 2, x1, y1, d / 2, x0, y0, d / 2);
    for (let k = 0; k < 4; k++) N.push(nx, ny, 0);
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}
const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _m = new THREE.Matrix4(), _Y = new THREE.Vector3(0, 1, 0);
export const TF = (x, y, z, yaw = 0) => _m.clone().compose(_p.set(x, y, z), _q.setFromAxisAngle(_Y, yaw), _s);

/** galvanised post (pipe) with cap; returns the ground y. */
export function addPost(ctx, B, M, x, z, h, { r = 0.0305, y0 = null, collide = true, mat = null } = {}) {
  const gy = y0 ?? groundAt(x, z);
  const g = ringCyl(r, h, { yb: -0.12, radial: 12 });
  vcPost(g, h, { foot: 0.3, top: 0.1, rust: 0.75, base: 0.18, chalk: 0.8 });
  B.add(g, mat || M.galv, TF(x, gy, z));
  const cap = new THREE.SphereGeometry(r * 1.12, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, h, 0);
  vc(cap, 0.55, 0.3, 0.6);
  B.add(cap, mat || M.galv, TF(x, gy, z));
  if (collide) ctx.addCollider({ type: 'cyl', x, z, r: r + 0.03, y0: gy - 0.1, y1: gy + h });
  return gy;
}

/**
 * Sign plate mounted in front of a post.
 *  o = { cell, pts (normalised shape), w, h, x, z (post axis), y (plate centre), yaw (face normal angle),
 *        r (post radius), back: 'galv' | cellName (double-sided), bars: true }
 */
export function addPlate(B, M, cells, o) {
  const r = o.r ?? 0.0305, off = r + 0.03;
  const nx = Math.sin(o.yaw), nz = Math.cos(o.yaw);
  const cx = o.x + nx * off, cz = o.z + nz * off;
  const T = TF(cx, o.y, cz, o.yaw);
  const face = shapeGeo(o.pts, o.w, o.h, cells[o.cell]).translate(0, 0, 0.002);
  vc(face, 0, 0, 0);
  B.add(face, M.sign, T);
  if (o.back && o.back !== 'galv') {
    const bf = shapeGeo(o.pts, o.w, o.h, cells[o.back]).translate(0, 0, 0.002).rotateY(Math.PI);
    vc(bf, 0, 0, 0);
    B.add(bf, M.sign, T);
  } else {
    const bk = shapeGeo(o.pts, o.w, o.h, cells.back).rotateY(Math.PI).translate(0, 0, -0.002);
    setVC(bk, (x, y) => { const e = Math.hypot(x / o.w, y / o.h); return [0.3 + 0.5 * e, 0.3, 0.75]; });
    B.add(bk, M.galv, T);
    // edge band (plate thickness) so grazing views do not show a paper-thin sign
    const ring = edgeBand(o.pts, o.w, o.h, 0.004);
    vc(ring, 0.55, 0.3, 0.6);
    B.add(ring, M.galv, T, { castShadow: true });
  }
  if (o.bars !== false) {
    // back stiffeners + clamp bands (r21: two horizontal rails)
    for (const fy of [0.24, -0.24]) {
      const bw = Math.min(o.w * 0.8, o.w * (o.barW?.(fy) ?? 0.8));
      const bar = new THREE.BoxGeometry(bw, 0.03, 0.018).translate(0, fy * o.h, -0.013);
      vc(bar, 0.6, 0.35, 0.7);
      B.add(bar, M.galv, T);
      const band = new THREE.CylinderGeometry(r + 0.006, r + 0.006, 0.035, 12, 1, true).translate(0, 0, 0);
      vc(band, 0.75, 0.4, 0.5);
      B.add(band, M.galv, TF(o.x, o.y + fy * o.h, o.z));
      const lug = new THREE.BoxGeometry(0.05, 0.03, off - 0.004).translate(0, fy * o.h, -off / 2);
      vc(lug, 0.7, 0.35, 0.6);
      B.add(lug, M.galv, T);
    }
  }
}
