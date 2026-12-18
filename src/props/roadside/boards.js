// ─────────────────────────────────────────────────────────────────────────────
//  Boards & panels drawn on canvas: crossing manners boards (multilingual),
//  tourist / residential maps, bus timetable, recycling labels, vending machine.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import { texture, uv, float, vec3, max } from 'three/tsl';
import { Atlas, makeCanvas, canvasToTexture, weatherRegion, FONT_JP, FONT_EN, FONT_KR, FONT_CN } from './common.js';

const RED = '#d0202a', BLACK = '#1a1a1a', WHITE = '#f6f5f0';

function fit(g, txt, x, y, maxW, font, color, { align = 'center', base = 'middle' } = {}) {
  g.font = font;
  const w = g.measureText(txt).width;
  const k = w > maxW ? maxW / w : 1;
  g.save(); g.translate(x, y); g.scale(k, 1);
  g.fillStyle = color; g.textAlign = align; g.textBaseline = base; g.fillText(txt, 0, 0);
  g.restore();
}
function noEntryIcon(g, cx, cy, r, draw) {        // red circle + slash over a black pictogram
  g.fillStyle = WHITE; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
  g.save(); g.translate(cx, cy); draw(g, r); g.restore();
  g.strokeStyle = RED; g.lineWidth = r * 0.16;
  g.beginPath(); g.arc(cx, cy, r * 0.9, 0, 7); g.stroke();
  g.beginPath(); g.moveTo(cx - r * 0.64, cy - r * 0.64); g.lineTo(cx + r * 0.64, cy + r * 0.64); g.stroke();
}
function person(g, r, pose = 0) {
  g.fillStyle = BLACK; g.strokeStyle = BLACK; g.lineCap = 'round'; g.lineWidth = r * 0.16;
  g.beginPath(); g.arc(0, -r * 0.5, r * 0.13, 0, 7); g.fill();
  g.beginPath(); g.moveTo(0, -r * 0.33); g.lineTo(-r * 0.03, r * 0.1); g.lineTo(-r * 0.22, r * 0.5); g.moveTo(-r * 0.03, r * 0.1); g.lineTo(r * 0.2, r * 0.48); g.stroke();
  g.beginPath(); g.moveTo(0, -r * 0.25); g.lineTo(pose ? r * 0.3 : -r * 0.25, pose ? -r * 0.32 : r * 0.02); g.moveTo(0, -r * 0.25); g.lineTo(r * 0.24, r * 0.0); g.stroke();
  if (pose) { g.fillRect(r * 0.24, -r * 0.42, r * 0.18, r * 0.13); }
}
function rails(g, r) {
  g.strokeStyle = BLACK; g.lineWidth = r * 0.06;
  g.beginPath(); g.moveTo(-r * 0.8, r * 0.62); g.lineTo(r * 0.8, r * 0.62); g.moveTo(-r * 0.8, r * 0.76); g.lineTo(r * 0.8, r * 0.76); g.stroke();
}

export function buildBoardAtlas(rnd) {
  const A = new Atlas(2048, 2048, '#bdbdb8');
  const Wt = (g, x, y, w, h, o) => weatherRegion(g, x, y, w, h, rnd, o);

  // multilingual manners board (0.8 × 0.75 m)
  A.add('manners', 880, 820, (g, x, y, w, h) => {
    g.fillStyle = WHITE; g.fillRect(x, y, w, h);
    fit(g, '安全に楽しく見学するために', x + w / 2, y + 52, w * 0.9, `800 50px ${FONT_JP}`, BLACK);
    fit(g, 'Please follow the rules for a safe visit', x + w / 2, y + 102, w * 0.9, `700 34px ${FONT_EN}`, BLACK);
    fit(g, '请遵守规则，注意安全', x + w / 2, y + 142, w * 0.9, `600 30px ${FONT_CN}`, '#333');
    fit(g, '안전을 위해 규칙을 지켜 주세요', x + w / 2, y + 180, w * 0.9, `600 30px ${FONT_KR}`, '#333');
    const rows = [
      ['#1f7f8f', '線路内に立ち入らないでください', 'Do not enter the railway tracks', '请勿进入铁轨  선로에 들어가지 마세요', (gg, r) => { person(gg, r); rails(gg, r); }],
      ['#b5602a', '踏切内で立ち止まらないでください', 'Do not stop on the level crossing', '请勿在道口停留  건널목에서 멈추지 마세요', (gg, r) => { person(gg, r, 1); rails(gg, r); }],
      ['#3f8a3a', '車道に出て撮影しないでください', 'Do not step into the road to take photos', '请勿在车道上拍照  차도에서 촬영하지 마세요', (gg, r) => person(gg, r, 1)]
    ];
    rows.forEach(([col, jp, en, cnkr, icon], i) => {
      const ry = y + 215 + i * 196;
      g.fillStyle = col; g.fillRect(x + 20, ry, w - 40, 180);
      noEntryIcon(g, x + 112, ry + 90, 72, icon);
      fit(g, jp, x + 210, ry + 52, w - 250, `800 40px ${FONT_JP}`, '#fff', { align: 'left' });
      fit(g, en, x + 210, ry + 100, w - 250, `600 30px ${FONT_EN}`, '#fff', { align: 'left' });
      fit(g, cnkr, x + 210, ry + 145, w - 250, `500 26px ${FONT_CN}`, '#f0f0e8', { align: 'left' });
    });
    Wt(g, x, y, w, h, { fade: 0.08, dirt: 0.5, rust: 0.3, streaks: 0.4 });
  });
  // tourist map (1.2 × 0.9 m)
  A.add('tmap', 960, 720, (g, x, y, w, h) => {
    g.fillStyle = '#2e6b3e'; g.fillRect(x, y, w, h);
    fit(g, '観光案内図  Sightseeing Map', x + w / 2, y + 40, w * 0.9, `800 44px ${FONT_JP}`, '#fff');
    const mx = x + 24, my = y + 80, mw = w - 48, mh = h - 104;
    g.fillStyle = '#efe9d8'; g.fillRect(mx, my, mw, mh);
    // sea
    g.fillStyle = '#8fc3dd'; g.beginPath(); g.moveTo(mx, my + mh * 0.62);
    for (let i = 0; i <= 20; i++) g.lineTo(mx + mw * i / 20, my + mh * (0.62 + 0.05 * Math.sin(i * 0.7) + (i > 13 ? 0.06 : 0)));
    g.lineTo(mx + mw, my + mh); g.lineTo(mx, my + mh); g.closePath(); g.fill();
    g.fillStyle = '#e8d7a2'; g.beginPath(); g.ellipse(mx + mw * 0.12, my + mh * 0.82, mw * 0.07, mh * 0.06, 0, 0, 7); g.fill();   // Enoshima
    // hills / blocks
    g.fillStyle = '#c9dcb5'; for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(mx + mw * (0.1 + i * 0.13), my + mh * 0.18, mw * 0.09, mh * 0.12, 0, 0, 7); g.fill(); }
    g.fillStyle = '#ddd3bf'; for (let i = 0; i < 40; i++) g.fillRect(mx + rnd() * mw * 0.95, my + mh * (0.28 + rnd() * 0.22), 16 + rnd() * 30, 10 + rnd() * 18);
    // Route 134 + Enoden
    g.strokeStyle = '#f2c94c'; g.lineWidth = 12; g.beginPath(); g.moveTo(mx, my + mh * 0.58); g.bezierCurveTo(mx + mw * 0.4, my + mh * 0.55, mx + mw * 0.6, my + mh * 0.6, mx + mw, my + mh * 0.66); g.stroke();
    g.strokeStyle = '#2b5f3a'; g.lineWidth = 6; g.setLineDash([18, 8]); g.beginPath(); g.moveTo(mx, my + mh * 0.52); g.bezierCurveTo(mx + mw * 0.4, my + mh * 0.5, mx + mw * 0.6, my + mh * 0.54, mx + mw, my + mh * 0.6); g.stroke(); g.setLineDash([]);
    g.strokeStyle = '#ffffff'; g.lineWidth = 5; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(mx + mw * (0.12 + i * 0.15), my + mh * 0.53); g.lineTo(mx + mw * (0.1 + i * 0.16), my + mh * 0.2); g.stroke(); }
    const lab = (t, u, v, s = 24, c = BLACK) => fit(g, t, mx + mw * u, my + mh * v, 260, `700 ${s}px ${FONT_JP}`, c);
    lab('江の島', 0.12, 0.92); lab('腰越', 0.18, 0.45); lab('鎌倉高校前駅', 0.36, 0.45); lab('七里ヶ浜', 0.72, 0.47); lab('相模湾  Sagami Bay', 0.6, 0.85, 26, '#2c5d7a');
    lab('国道134号', 0.84, 0.7, 22, '#7a5a10');
    g.fillStyle = RED; g.beginPath(); g.arc(mx + mw * 0.47, my + mh * 0.55, 14, 0, 7); g.fill();
    fit(g, '現在地 You are here', mx + mw * 0.47, my + mh * 0.62, 280, `800 24px ${FONT_JP}`, RED);
    Wt(g, x, y, w, h, { fade: 0.14, dirt: 0.4, rust: 0.2, streaks: 0.4 });
  });
  // vertical red board 「車両通り抜け出来ません」
  A.add('nothru', 160, 800, (g, x, y, w, h) => {
    g.fillStyle = WHITE; g.fillRect(x, y, w, h);
    g.strokeStyle = RED; g.lineWidth = 7; g.strokeRect(x + 8, y + 8, w - 16, h - 16);
    g.fillStyle = RED; g.beginPath(); g.arc(x + w / 2, y + 58, 36, 0, 7); g.fill();
    fit(g, '注意', x + w / 2, y + 60, 54, `900 27px ${FONT_JP}`, '#fff');
    [...'車両通り抜け出来ません'].forEach((c, i) => fit(g, c, x + w / 2, y + 128 + i * 61, w * 0.72, `900 56px ${FONT_JP}`, RED));
    Wt(g, x, y, w, h, { fade: 0.1, dirt: 0.6, rust: 0.4 });
  });
  // residential map (beige)
  A.add('rmap', 800, 720, (g, x, y, w, h) => {
    g.fillStyle = '#d9cfb2'; g.fillRect(x, y, w, h);
    fit(g, '住居表示案内図  七里ガ浜東', x + w / 2, y + 40, w * 0.9, `800 40px ${FONT_JP}`, '#3a3020');
    const mx = x + 22, my = y + 76, mw = w - 44, mh = h - 98;
    g.fillStyle = '#efe7cf'; g.fillRect(mx, my, mw, mh);
    g.strokeStyle = '#ffffff'; g.lineWidth = 9;
    for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(mx, my + mh * (0.12 + i * 0.16) + rnd() * 10); g.lineTo(mx + mw, my + mh * (0.1 + i * 0.17)); g.stroke(); }
    for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(mx + mw * (0.1 + i * 0.17), my); g.lineTo(mx + mw * (0.12 + i * 0.16), my + mh); g.stroke(); }
    g.fillStyle = '#5a4a30';
    for (let i = 0; i < 30; i++) fit(g, String(1 + Math.floor(rnd() * 30)), mx + rnd() * mw, my + rnd() * mh, 60, `600 20px ${FONT_EN}`, '#5a4a30');
    g.fillStyle = '#7fb1cc'; g.fillRect(mx, my + mh * 0.86, mw, mh * 0.14);
    g.fillStyle = RED; g.beginPath(); g.arc(mx + mw * 0.55, my + mh * 0.72, 12, 0, 7); g.fill();
    Wt(g, x, y, w, h, { fade: 0.18, dirt: 0.5, rust: 0.2, streaks: 0.6 });
  });
  // 踏切内で立ち止まらないで (0.6 × 0.62)
  A.add('nostop', 600, 620, (g, x, y, w, h) => {
    g.fillStyle = WHITE; g.fillRect(x, y, w, h);
    g.fillStyle = RED; g.fillRect(x, y, w, 120);
    fit(g, '危険  DANGER', x + w / 2, y + 62, w * 0.9, `900 64px ${FONT_JP}`, '#fff');
    fit(g, '踏切内で', x + w / 2, y + 190, w * 0.9, `900 68px ${FONT_JP}`, RED);
    fit(g, '立ち止まらないで', x + w / 2, y + 270, w * 0.92, `900 66px ${FONT_JP}`, RED);
    fit(g, 'ください', x + w / 2, y + 345, w * 0.9, `800 50px ${FONT_JP}`, BLACK);
    fit(g, 'Do not stop on the crossing', x + w / 2, y + 430, w * 0.9, `700 36px ${FONT_EN}`, BLACK);
    fit(g, '请勿在道口内停留', x + w / 2, y + 490, w * 0.9, `600 34px ${FONT_CN}`, '#333');
    fit(g, '건널목 안에서 멈추지 마십시오', x + w / 2, y + 550, w * 0.9, `600 32px ${FONT_KR}`, '#333');
    Wt(g, x, y, w, h, { fade: 0.1, dirt: 0.5, rust: 0.45 });
  });
  // 線路内立入禁止 (0.45 × 0.6)
  A.add('noentry', 420, 560, (g, x, y, w, h) => {
    g.fillStyle = WHITE; g.fillRect(x, y, w, h);
    noEntryIcon(g, x + w / 2, y + 160, 120, (gg, r) => person(gg, r));
    fit(g, '線路内', x + w / 2, y + 345, w * 0.8, `900 74px ${FONT_JP}`, BLACK);
    fit(g, '立入禁止', x + w / 2, y + 430, w * 0.86, `900 78px ${FONT_JP}`, RED);
    fit(g, 'KEEP OUT', x + w / 2, y + 505, w * 0.7, `800 40px ${FONT_EN}`, BLACK);
    Wt(g, x, y, w, h, { fade: 0.12, dirt: 0.6, rust: 0.5 });
  });
  // photo manners (yellow)
  A.add('photo', 640, 440, (g, x, y, w, h) => {
    g.fillStyle = '#f4d010'; g.fillRect(x, y, w, h);
    g.strokeStyle = BLACK; g.lineWidth = 10; g.strokeRect(x + 14, y + 14, w - 28, h - 28);
    g.fillStyle = BLACK; g.beginPath(); g.roundRect(x + 50, y + 140, 150, 100, 14); g.fill(); g.fillRect(x + 90, y + 122, 50, 24);
    g.fillStyle = '#f4d010'; g.beginPath(); g.arc(x + 125, y + 190, 32, 0, 7); g.fill(); g.fillStyle = BLACK; g.beginPath(); g.arc(x + 125, y + 190, 20, 0, 7); g.fill();
    fit(g, '撮影は歩道から', x + 420, y + 120, 380, `900 56px ${FONT_JP}`, BLACK);
    fit(g, 'お願いします', x + 420, y + 190, 380, `800 46px ${FONT_JP}`, BLACK);
    fit(g, 'Please take photos', x + 420, y + 275, 380, `700 36px ${FONT_EN}`, BLACK);
    fit(g, 'from the sidewalk', x + 420, y + 322, 380, `700 36px ${FONT_EN}`, BLACK);
    Wt(g, x, y, w, h, { fade: 0.12, fadeCol: '255,252,230', dirt: 0.5, rust: 0.4 });
  });
  // bus timetable
  A.add('timetable', 300, 420, (g, x, y, w, h) => {
    g.fillStyle = '#f2f2ee'; g.fillRect(x, y, w, h);
    g.fillStyle = '#1b6a45'; g.fillRect(x, y, w, 54);
    fit(g, '時刻表  鎌倉高校前', x + w / 2, y + 28, w * 0.9, `800 26px ${FONT_JP}`, '#fff');
    g.fillStyle = '#333';
    for (let i = 0; i < 15; i++) {
      const ry = y + 64 + i * 23;
      g.fillStyle = i % 2 ? '#e4e4de' : '#f2f2ee'; g.fillRect(x + 6, ry, w - 12, 22);
      fit(g, String(6 + i), x + 22, ry + 12, 30, `700 16px ${FONT_EN}`, '#222');
      let mins = ''; for (let k = 0; k < 2 + Math.floor(rnd() * 3); k++) mins += String(Math.floor(rnd() * 6)) + String(Math.floor(rnd() * 10)) + '  ';
      fit(g, mins, x + 50, ry + 12, w - 60, `500 15px ${FONT_EN}`, '#222', { align: 'left' });
    }
    Wt(g, x, y, w, h, { fade: 0.1, dirt: 0.4, rust: 0.1 });
  });
  // recycling labels
  A.add('recyc1', 240, 300, (g, x, y, w, h) => {
    g.fillStyle = '#1d5aa6'; g.fillRect(x, y, w, h);
    g.fillStyle = '#0d0d0d'; g.beginPath(); g.arc(x + w / 2, y + 90, 50, 0, 7); g.fill();
    fit(g, 'かん', x + w / 2, y + 190, w * 0.8, `900 56px ${FONT_JP}`, '#fff');
    fit(g, 'CANS', x + w / 2, y + 250, w * 0.8, `700 32px ${FONT_EN}`, '#fff');
    Wt(g, x, y, w, h, { fade: 0.12, dirt: 0.7, rust: 0.2 });
  });
  A.add('recyc2', 240, 300, (g, x, y, w, h) => {
    g.fillStyle = '#e0731c'; g.fillRect(x, y, w, h);
    g.fillStyle = '#0d0d0d'; g.beginPath(); g.arc(x + w / 2, y + 90, 50, 0, 7); g.fill();
    fit(g, 'ペットボトル', x + w / 2, y + 190, w * 0.86, `900 40px ${FONT_JP}`, '#fff');
    fit(g, 'BOTTLES', x + w / 2, y + 250, w * 0.8, `700 30px ${FONT_EN}`, '#fff');
    Wt(g, x, y, w, h, { fade: 0.12, dirt: 0.7, rust: 0.2 });
  });
  // "no bicycle parking" plate on the track fence near the parked bikes
  A.add('nobike', 420, 300, (g, x, y, w, h) => {
    g.fillStyle = WHITE; g.fillRect(x, y, w, h);
    g.strokeStyle = RED; g.lineWidth = 10; g.strokeRect(x + 12, y + 12, w - 24, h - 24);
    fit(g, 'ここに自転車を', x + w / 2, y + 80, w * 0.86, `900 50px ${FONT_JP}`, RED);
    fit(g, '置かないでください', x + w / 2, y + 145, w * 0.86, `900 46px ${FONT_JP}`, RED);
    fit(g, 'No bicycle parking', x + w / 2, y + 215, w * 0.8, `700 30px ${FONT_EN}`, BLACK);
    fit(g, '鎌倉市', x + w / 2, y + 262, w * 0.5, `700 26px ${FONT_JP}`, BLACK);
    Wt(g, x, y, w, h, { fade: 0.14, dirt: 0.6, rust: 0.6 });
  });
  const tex = A.texture({ srgb: true, anisotropy: 8 });
  const material = new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.55, metalness: 0 });
  material.name = 'rs-boards';
  return { cells: A.cells, material };
}

/** Vending machine front: colour map + emissive mask → one material (uv 0..1 on the front quad). */
export function buildVendingMaterial(rnd) {
  const Wd = 512, Hd = 940;
  const { c, g } = makeCanvas(Wd, Hd);
  const { c: ce, g: ge } = makeCanvas(Wd, Hd);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, Wd, Hd);
  // body front
  g.fillStyle = '#e9e7e1'; g.fillRect(0, 0, Wd, Hd);
  g.fillStyle = '#1f4f9c'; g.fillRect(0, 0, Wd, 56);
  fit(g, 'つめた〜い  あったか〜い', Wd / 2, 30, Wd * 0.86, `800 30px ${FONT_JP}`, '#fff');
  // display window
  const wx = 26, wy = 70, ww = Wd - 52, wh = 470;
  g.fillStyle = '#dfe6ea'; g.fillRect(wx, wy, ww, wh);
  ge.fillStyle = '#aab2b6'; ge.fillRect(wx, wy, ww, wh);
  const cols = ['#c8202c', '#1d4fa0', '#f2f2f2', '#2e8b3e', '#f0b400', '#6b3a1e', '#111', '#e86a1c', '#7fb8e0', '#d8d0b0'];
  for (let r = 0; r < 3; r++) {
    const ry = wy + 18 + r * 150;
    g.fillStyle = '#9aa3a8'; g.fillRect(wx + 8, ry + 112, ww - 16, 6);
    for (let k = 0; k < 8; k++) {
      const cx = wx + 22 + k * 56, col = cols[Math.floor(rnd() * cols.length)], tall = rnd() < 0.5;
      const bh = tall ? 100 : 70, bw = tall ? 30 : 34;
      g.fillStyle = col; g.beginPath(); g.roundRect(cx, ry + 112 - bh, bw, bh, tall ? 8 : 4); g.fill();
      ge.fillStyle = '#2a2a2a'; ge.beginPath(); ge.roundRect(cx, ry + 112 - bh, bw, bh, tall ? 8 : 4); ge.fill();
      g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(cx + 4, ry + 112 - bh * 0.7, bw - 8, bh * 0.28);
      if (tall) { g.fillStyle = '#ddd'; g.fillRect(cx + 9, ry + 112 - bh - 10, 12, 12); }
      g.fillStyle = '#222'; g.fillRect(cx - 2, ry + 120, 40, 14);
      fit(g, ['¥130', '¥150', '¥160', '¥180'][Math.floor(rnd() * 4)], cx + 18, ry + 128, 38, `700 12px ${FONT_EN}`, '#ffd23a');
      ge.fillStyle = '#ffd040'; ge.fillRect(cx - 2, ry + 120, 40, 14);
      g.fillStyle = rnd() < 0.85 ? '#2a7ad8' : '#d82a2a'; g.fillRect(cx + 6, ry + 137, 24, 8);
      ge.fillStyle = '#3080ff'; ge.fillRect(cx + 6, ry + 137, 24, 8);
    }
  }
  // payment panel
  g.fillStyle = '#c9c7c0'; g.fillRect(wx, 560, ww, 150);
  g.fillStyle = '#1a1a1a'; g.fillRect(wx + 30, 585, 120, 60); g.fillStyle = '#33ff88'; g.fillRect(wx + 40, 600, 100, 28);
  ge.fillStyle = '#20ff80'; ge.fillRect(wx + 40, 600, 100, 28);
  g.fillStyle = '#2a2a2a'; g.fillRect(wx + 200, 585, 70, 18); g.fillRect(wx + 300, 580, 110, 40); g.fillRect(wx + 330, 640, 60, 50);
  fit(g, '1000円札', wx + 355, 632, 100, `600 14px ${FONT_JP}`, '#222');
  // product bay
  g.fillStyle = '#0c0c0c'; g.fillRect(wx + 40, 740, ww - 80, 120);
  g.fillStyle = 'rgba(120,130,140,0.5)'; g.fillRect(wx + 40, 740, ww - 80, 52);
  fit(g, '取出口', Wd / 2, 885, 120, `700 20px ${FONT_JP}`, '#333');
  g.fillStyle = '#555'; g.fillRect(0, Hd - 30, Wd, 30);
  weatherRegion(g, 0, 0, Wd, Hd, rnd, { fade: 0.04, dirt: 0.6, rust: 0.25, streaks: 0.3 });
  const map = canvasToTexture(c), emi = canvasToTexture(ce);
  const m = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.32, metalness: 0 });
  m.name = 'rs-vending-front';
  m.emissiveNode = texture(emi, uv()).rgb.mul(float(1.5));
  return m;
}
