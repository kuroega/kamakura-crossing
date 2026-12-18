// ─────────────────────────────────────────────────────────────────────────────
//  Helpers shared by props/crossing.js and props/overhead.js
//   • weathered paint / metal / concrete node materials (salt air: rust, salt
//     bloom, grime splash, rain streaks)
//   • wire material with a minimum on-screen width (thin cables stay readable
//     as 0.5–1 px lines against the bright sky instead of dissolving/aliasing)
//   • WireBuffer: fast merged tube builder for hundreds of hanging cables
//   • sign atlas (one canvas → one material for every plate / label)
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three/webgpu';
import {
  positionLocal, positionView, positionWorld, normalLocal, normalView, cameraPosition, uv, texture,
  color, float, vec3, mix, step, fract, smoothstep, clamp, max, abs, sin, length, dot, cross, normalize,
  sign, dFdx, dFdy, mx_fractal_noise_float, mx_noise_float, uniform
} from 'three/tsl';

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
/** Matrix4 from position + Euler (order YXZ) + scale. */
export function T(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz));
}

// ── weathering ──────────────────────────────────────────────────────────────
/**
 * Returns {color, roughness} nodes.  P = position node (metres), H = height above
 * the object's foot (node or null) for ground grime / splash.
 */
export function weather(base, P, o = {}) {
  const seed = o.seed ?? 0;
  const p = P.add(vec3(seed * 13.17, seed * 7.31, seed * 3.77));
  const big = mx_fractal_noise_float(p.mul(o.bigScale ?? 0.9), 3, 2.0, 0.5, 1.0);
  const streak = mx_noise_float(p.mul(vec3(14.0, 0.8, 14.0)));
  let c = base.mul(float(1.0).add(big.mul(o.mottle ?? 0.1)));
  c = c.mul(float(1.0).sub(smoothstep(0.1, 0.7, streak).mul(o.streaks ?? 0.14)));
  let rough = float(o.roughness ?? 0.6).add(big.mul(0.06));
  if (o.H) {
    const g = smoothstep(o.grimeH ?? 0.7, 0.0, o.H).mul(o.grime ?? 0.5);
    c = mix(c, c.mul(0.45).add(vec3(0.03, 0.026, 0.02)), g);
    rough = rough.add(g.mul(0.2));
  }
  if (o.salt) {
    const s = smoothstep(0.25, 0.85, mx_noise_float(p.mul(o.saltScale ?? 2.3).add(vec3(3.1, 0.0, 1.7)))).mul(o.salt);
    c = mix(c, vec3(0.52, 0.51, 0.47), s);
    rough = mix(rough, float(0.9), s);
  }
  if (o.rust) {
    const spot = mx_fractal_noise_float(p.mul(o.rustScale ?? 6.0), 2, 2.0, 0.5, 1.0);
    let r = smoothstep(0.42, 0.72, spot.add(streak.mul(0.25)));
    if (o.H && o.rustLow) r = max(r, smoothstep(0.45, 0.0, o.H).mul(smoothstep(-0.2, 0.4, spot)).mul(o.rustLow));
    r = r.mul(o.rust);
    const rc = mix(vec3(0.15, 0.055, 0.022), vec3(0.34, 0.14, 0.045), big.mul(0.5).add(0.5));
    c = mix(c, rc, r);
    rough = mix(rough, float(0.9), r);
  }
  return { color: c, roughness: clamp(rough, 0.05, 1.0) };
}

/** Weathered painted / metallic surface material. base: hex or vec3 node. */
export function paintMat({ base = 0x888888, P = positionLocal, metalness = 0, name = 'paint', side, ...w } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ metalness });
  m.name = name;
  const b = base && base.isNode ? base : color(base);
  const r = weather(b, P, w);
  m.colorNode = r.color;
  m.roughnessNode = r.roughness;
  if (side !== undefined) m.side = side;
  return m;
}

/** 0/1 bands along a coordinate node. */
export const bands = (coord, period, phase = 0) => step(0.5, fract(coord.div(period).add(phase)));

/** Bump-style normal from a procedural height (screen-space derivatives). */
export function bumpNormal(h, strength = 1.0) {
  const dpdx = dFdx(positionView), dpdy = dFdy(positionView);
  const dhdx = dFdx(h).mul(strength), dhdy = dFdy(h).mul(strength);
  const N = normalView;
  const r1 = cross(dpdy, N), r2 = cross(N, dpdx);
  const det = dot(dpdx, r1);
  const grad = sign(det).mul(r1.mul(dhdx).add(r2.mul(dhdy)));
  return normalize(abs(det).mul(N).sub(grad));
}

// ── wires ───────────────────────────────────────────────────────────────────
/** World radius per metre of distance below which wires are widened (≈ half a pixel). */
export const wireK = uniform(0.00055);
/**
 * Wire material for WireBuffer meshes (object space == world space, uv.y = true radius).
 * Vertices are pushed out along the tube normal so a wire never gets thinner than ~1 px.
 */
export function wireMat({ c = 0x121212, roughness = 0.5, metalness = 0, name = 'wire', colorNode = null } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness, metalness });
  m.name = name;
  m.colorNode = colorNode || color(c);
  const d = length(cameraPosition.sub(positionLocal));
  m.positionNode = positionLocal.add(normalLocal.mul(max(d.mul(wireK).sub(uv().y), 0.0)));
  // Once a wire is ~1 px its cross-section can't be resolved: turn the normal toward the
  // camera and go matte/dielectric, so grazing-angle sky reflections (MSAA attribute
  // extrapolation, TRAA jitter) don't flash along the line and break it into dashes.
  const far = smoothstep(0.55, 1.2, length(cameraPosition.sub(positionWorld)).mul(wireK).div(max(uv().y, 0.001)));
  m.normalNode = normalize(mix(normalView, normalize(positionView.negate()), far));
  m.roughnessNode = mix(float(roughness), float(0.92), far);
  m.metalnessNode = mix(float(metalness), float(0.15), far);
  return m;
}
/** Update wireK from camera fov + drawing-buffer height (call every frame or on resize). */
export function updateWireK(camera, renderer) {
  const hpx = renderer?.domElement?.height || 720;
  const pix = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov || 60) / 2) / hpx;
  wireK.value = 1.1 * pix;   // ≥ ~1.7 px: thinner lines dash out once resolved in HDR against the bright sky
}

const _T = new THREE.Vector3(), _N = new THREE.Vector3(), _B = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0), _ALT = new THREE.Vector3(1, 0, 0);
/** Collects many tubes into one indexed BufferGeometry (position, normal, uv). */
export class WireBuffer {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.idx = []; this.n = 0; }
  /** polyline tube. uvMode 'radius': uv=(arc length, radius)  |  'around': uv=(arc length, angle 0..1) */
  tube(pts, r, radial = 3, uvMode = 'radius') {
    const n = pts.length; if (n < 2) return this;
    const base = this.n;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      _T.subVectors(b, a).normalize();
      _N.crossVectors(_T, Math.abs(_T.y) > 0.9 ? _ALT : _UP).normalize();
      _B.crossVectors(_T, _N).normalize();
      if (i > 0) s += pts[i].distanceTo(pts[i - 1]);
      const p = pts[i];
      for (let j = 0; j < radial; j++) {
        const ph = (j / radial) * Math.PI * 2 + 0.52;
        const cx = Math.cos(ph), sy = Math.sin(ph);
        const nx = _N.x * cx + _B.x * sy, ny = _N.y * cx + _B.y * sy, nz = _N.z * cx + _B.z * sy;
        this.pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
        this.nor.push(nx, ny, nz);
        this.uv.push(s, uvMode === 'radius' ? r : j / radial);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
      const a = base + i * radial + j, b = base + i * radial + (j + 1) % radial, c = a + radial, d = b + radial;
      this.idx.push(a, b, c, b, d, c);
    }
    this.n += n * radial;
    return this;
  }
  /** hanging cable a→b with mid-span sag (parabola) */
  span(a, b, sag, r, seg = 12, radial = 3, uvMode) {
    const pts = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      pts.push(new THREE.Vector3().lerpVectors(a, b, t).setY(a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t)));
    }
    return this.tube(pts, r, radial, uvMode);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
/** points of a parabola-sagged span (for attaching hardware along a wire) */
export function spanPoint(a, b, sag, t, out = new THREE.Vector3()) {
  out.lerpVectors(a, b, t); out.y = a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t); return out;
}

// ── porcelain pin insulator (lathe) ────────────────────────────────────────
let _ins = null;
export function insulatorGeom() {
  if (_ins) return _ins;
  const pr = [[0.0, 0], [0.03, 0], [0.034, 0.02], [0.072, 0.032], [0.066, 0.046], [0.042, 0.052], [0.058, 0.076],
    [0.052, 0.09], [0.034, 0.1], [0.03, 0.128], [0.0, 0.134]].map(([x, y]) => new THREE.Vector2(x, y));
  _ins = new THREE.LatheGeometry(pr, 10);
  return _ins;
}

// ── sign atlas ──────────────────────────────────────────────────────────────
let _atlas = null;
const JP = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic","Meiryo",sans-serif';
export function signAtlas() {
  if (_atlas) return _atlas;
  const S = 1024, rects = {};
  const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, S, S);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const grime = (w, h, k = 1) => {           // dirt specks + edge darkening + faded patches
    for (let i = 0; i < 90 * k; i++) {
      g.fillStyle = `rgba(${40 + rnd() * 40},${35 + rnd() * 30},${25 + rnd() * 20},${0.04 + rnd() * 0.1})`;
      g.beginPath(); g.arc(rnd() * w, rnd() * h, 1 + rnd() * 5 * k, 0, 7); g.fill();
    }
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(60,50,40,0.10)'); gr.addColorStop(0.15, 'rgba(0,0,0,0)');
    gr.addColorStop(0.8, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(70,55,40,0.22)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(40,35,30,0.35)'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, w - 3, h - 3);
  };
  const region = (name, x, y, w, h, fn) => {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); fn(w, h); g.restore();
    rects[name] = [(x + 1) / S, 1 - (y + h - 1) / S, (x + w - 1) / S, 1 - (y + 1) / S];
  };
  const text = (s, x, y, px, col = '#111', weight = 700, align = 'center') => {
    g.fillStyle = col; g.font = `${weight} ${px}px ${JP}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y);
  };
  const vtext = (s, x, y0, px, col = '#111', gap = 1.05) => { [...s].forEach((ch, i) => text(ch, x, y0 + i * px * gap, px, col)); };

  // crossbuck board face (0.9 × 0.15 m): 7 bands, yellow ends
  region('xbuck', 0, 0, 512, 86, (w, h) => {
    for (let i = 0; i < 7; i++) { g.fillStyle = i % 2 ? '#141414' : '#f0b40c'; g.fillRect(i * w / 7, 0, w / 7 + 1, h); }
    grime(w, h, 0.7);
  });
  // plain yellow board back (fallback)
  region('xback', 512, 0, 256, 86, (w, h) => { g.fillStyle = '#e4a50e'; g.fillRect(0, 0, w, h); grime(w, h, 0.6); });
  // 踏切注意 plate
  region('chui', 0, 96, 240, 300, (w, h) => {
    g.fillStyle = '#f2c200'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111'; g.fillRect(10, 10, w - 20, 8); g.fillRect(10, h - 18, w - 20, 8);
    text('踏切', w / 2, 92, 86); text('注意', w / 2, 188, 86);
    text('左右をよく見て', w / 2, 262, 26, '#111', 700);
    grime(w, h);
  });
  // 非常ボタン box face
  region('hijou', 250, 96, 230, 330, (w, h) => {
    g.fillStyle = '#e9e7e0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c81e1e'; g.fillRect(0, 0, w, 64);
    text('非常ボタン', w / 2, 34, 40, '#fff');
    g.fillStyle = '#333'; g.beginPath(); g.arc(w / 2, 150, 54, 0, 7); g.fill();
    g.fillStyle = '#d81c1c'; g.beginPath(); g.arc(w / 2, 150, 42, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(w / 2 - 12, 138, 12, 0, 7); g.fill();
    text('踏切内で異常が', w / 2, 236, 24, '#222', 600); text('おきたときは', w / 2, 266, 24, '#222', 600);
    text('押してください', w / 2, 296, 24, '#222', 600);
    grime(w, h);
  });
  // crossing name plate
  region('name', 490, 96, 530, 120, (w, h) => {
    g.fillStyle = '#f1f0ea'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#1b2f6e'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
    text('鎌倉高校前1号踏切', w / 2, 50, 50, '#111');
    text('第1種　江ノ島電鉄線　1K 935M', w / 2, 94, 24, '#333', 600);
    grime(w, h);
  });
  // danger / high voltage plate
  region('danger', 490, 226, 250, 120, (w, h) => {
    g.fillStyle = '#f2c200'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111'; g.beginPath(); g.moveTo(60, 18); g.lineTo(105, 100); g.lineTo(15, 100); g.closePath(); g.fill();
    g.fillStyle = '#f2c200'; text('!', 60, 70, 56, '#f2c200', 900);
    text('危険', 175, 44, 44); text('高電圧', 175, 92, 34);
    grime(w, h);
  });
  // relay cabinet label
  region('cab', 750, 226, 270, 120, (w, h) => {
    g.fillStyle = '#ecebe6'; g.fillRect(0, 0, w, h);
    text('踏切制御器', w / 2, 42, 40); text('鎌倉高校前1号', w / 2, 88, 28, '#333', 600);
    grime(w, h);
  });
  // utility-pole number plates (vertical)
  const poleTxt = [['七里', '幹', '12'], ['腰越', '支', '7'], ['七里', '西', '23'], ['鎌高', '支', '4'], ['七里', '海', '31'], ['腰越', '幹', '18']];
  poleTxt.forEach((t, i) => region('pole' + i, i * 86, 440, 82, 330, (w, h) => {
    g.fillStyle = '#eceae2'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1d3f8a'; g.fillRect(0, 0, w, 44);
    text('NTT', w / 2, 23, 22, '#fff', 800);
    vtext(t[0], w / 2, 82, 34, '#1d3f8a'); text(t[1], w / 2, 172, 34, '#c01818');
    vtext(t[2], w / 2, 230, 38, '#111', 1.0);
    grime(w, h);
  }));
  // pole advertisement bands (電柱広告)
  const ads = [['#f4cc10', '#111', '内科・小児科', 'この先 80m'], ['#1e7a3c', '#fff', 'はり・きゅう', '整骨院 →'], ['#f2f0e8', '#123a8a', '歯科クリニック', '← 50m']];
  ads.forEach(([bg, fg, a, b], i) => region('ad' + i, 520 + i * 160, 440, 150, 520, (w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    vtext(a, w / 2, 40, 54, fg, 1.02);
    g.fillStyle = '#d42020'; g.fillRect(14, h - 92, w - 28, 70);
    text(b, w / 2, h - 57, 28, '#fff');
    grime(w, h, 1.4);
  }));
  // catenary-pole number plates
  ['電 41', '電 42', '電 43', '電 44'].forEach((s, i) => region('cat' + i, i * 120, 790, 110, 70, (w, h) => {
    g.fillStyle = '#f2f1ec'; g.fillRect(0, 0, w, h); text(s, w / 2, h / 2 + 2, 34, '#111'); grime(w, h, 0.6);
  }));
  // generic grey metal plate
  region('plain', 500, 980, 120, 40, (w, h) => { g.fillStyle = '#9a9c98'; g.fillRect(0, 0, w, h); grime(w, h); });

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0 });
  m.name = 'sign-atlas';
  const n = mx_fractal_noise_float(positionLocal.mul(7.0), 2, 2.0, 0.5, 1.0);
  m.colorNode = texture(tex).rgb.mul(float(0.9).sub(n.mul(0.08)));
  m.roughnessNode = float(0.52).add(n.mul(0.12));
  _atlas = {
    texture: tex, material: m, rects,
    /** plane (facing +Z) of w×h metres mapped to atlas region */
    plane(w, h, name) {
      const r = rects[name] || rects.plain;
      const pg = new THREE.PlaneGeometry(w, h);
      const a = pg.attributes.uv;
      for (let i = 0; i < a.count; i++) a.setXY(i, r[0] + a.getX(i) * (r[2] - r[0]), r[1] + a.getY(i) * (r[3] - r[1]));
      return pg;
    }
  };
  return _atlas;
}

/** Height-above-foot stored in uv.y (lets one merged material know each object's own ground). */
export function withHeightUV(geom, footY = 0) {
  const p = geom.attributes.position, a = geom.attributes.uv;
  for (let i = 0; i < p.count; i++) a.setXY(i, a.getX(i), p.getY(i) - footY);
  return geom;
}
