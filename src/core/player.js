// First-person "body-cam" walker: ground following (triangle grid), circle-vs-shape
// collisions, head bob / torso sway, hand-held micro shake, footstep events.
import * as THREE from 'three/webgpu';
import { groundY, EYE_HEIGHT } from '../config.js';

// ── fast "what is the ground height here" index over walkable triangles ────
class GroundIndex {
  constructor(cell = 4) { this.cell = cell; this.map = new Map(); this.count = 0; }
  key(ix, iz) { return ix * 73856093 ^ iz * 19349663; }
  addMesh(mesh) {
    mesh.updateMatrixWorld(true);
    const g = mesh.geometry, pos = g.attributes.position, idx = g.index;
    const m = mesh.matrixWorld;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const n = idx ? idx.count : pos.count;
    const tag = mesh.userData.surface || mesh.name || '';
    for (let i = 0; i < n; i += 3) {
      const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, ia).applyMatrix4(m); b.fromBufferAttribute(pos, ib).applyMatrix4(m); c.fromBufferAttribute(pos, ic).applyMatrix4(m);
      // skip steep triangles (walls)
      const nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y);
      const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
      const nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      const len = Math.hypot(nx, ny, nz) || 1;
      if (Math.abs(ny / len) < 0.55) continue;
      const tri = [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, tag];
      const x0 = Math.floor(Math.min(a.x, b.x, c.x) / this.cell), x1 = Math.floor(Math.max(a.x, b.x, c.x) / this.cell);
      const z0 = Math.floor(Math.min(a.z, b.z, c.z) / this.cell), z1 = Math.floor(Math.max(a.z, b.z, c.z) / this.cell);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 4000) continue;
      for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
        const k = this.key(ix, iz);
        let arr = this.map.get(k); if (!arr) { arr = []; this.map.set(k, arr); }
        arr.push(tri);
      }
      this.count++;
    }
  }
  /** highest ground ≤ yMax at (x,z) → {y, tag} or null */
  query(x, z, yMax) {
    const arr = this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)));
    if (!arr) return null;
    let best = null;
    for (const t of arr) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = t;
      const v0x = cx - ax, v0z = cz - az, v1x = bx - ax, v1z = bz - az, v2x = x - ax, v2z = z - az;
      const d00 = v0x * v0x + v0z * v0z, d01 = v0x * v1x + v0z * v1z, d11 = v1x * v1x + v1z * v1z;
      const d20 = v2x * v0x + v2z * v0z, d21 = v2x * v1x + v2z * v1z;
      const den = d00 * d11 - d01 * d01; if (Math.abs(den) < 1e-12) continue;
      const v = (d11 * d20 - d01 * d21) / den, w = (d00 * d21 - d01 * d20) / den;
      if (v < -1e-4 || w < -1e-4 || v + w > 1.0001) continue;
      const y = ay + v * (cy - ay) + w * (by - ay);
      if (y <= yMax && (!best || y > best.y)) best = { y, tag: t[9] };
    }
    return best;
  }
}

class ColliderIndex {
  constructor(cell = 8) { this.cell = cell; this.map = new Map(); this.list = []; }
  key(ix, iz) { return ix * 73856093 ^ iz * 19349663; }
  add(s) {
    let minX, maxX, minZ, maxZ;
    if (s.type === 'box') { minX = s.min[0]; maxX = s.max[0]; minZ = s.min[2]; maxZ = s.max[2]; s.y0 = s.min[1]; s.y1 = s.max[1]; }
    else if (s.type === 'obb') { const r = Math.hypot(s.half[0], s.half[2]); minX = s.center[0] - r; maxX = s.center[0] + r; minZ = s.center[2] - r; maxZ = s.center[2] + r; s.y0 = s.center[1] - s.half[1]; s.y1 = s.center[1] + s.half[1]; s.c = Math.cos(s.rotY || 0); s.s = Math.sin(s.rotY || 0); }
    else if (s.type === 'cyl') { minX = s.x - s.r; maxX = s.x + s.r; minZ = s.z - s.r; maxZ = s.z + s.r; }
    else return;
    if ((maxX - minX) * (maxZ - minZ) > 1e6) return;
    this.list.push(s);
    for (let ix = Math.floor(minX / this.cell); ix <= Math.floor(maxX / this.cell); ix++)
      for (let iz = Math.floor(minZ / this.cell); iz <= Math.floor(maxZ / this.cell); iz++) {
        const k = this.key(ix, iz); let a = this.map.get(k); if (!a) { a = []; this.map.set(k, a); } a.push(s);
      }
  }
  near(x, z) { return this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) || []; }
}

export function createPlayer({ camera, dom, views }) {
  const ground = new GroundIndex();
  const colliders = new ColliderIndex();
  const pos = new THREE.Vector3(0, 0, -40);        // feet
  const vel = new THREE.Vector3();
  const look = { yaw: 0, pitch: 0, tyaw: 0, tpitch: 0 };
  const keys = new Set();
  const R = 0.28;
  let phase = 0, bobAmp = 0, lastStep = 0, eyeY = 0, landing = 0;
  let surface = '';
  const listeners = { step: [] };
  const noiseSeed = Math.random() * 100;

  // ── input ────────────────────────────────────────────────────────────────
  const state = { locked: false, dragging: false, enabled: false, sensitivity: 0.0021, lastLook: -1e9 };
  // autopilot (auto-walk): world-space walking direction set each frame by core/autowalk.js
  const auto = { active: false, dir: new THREE.Vector3(), speed: 1.25, onCancel: null };
  const MOVE_KEYS = /^(Key[WASD]|Arrow(Up|Down|Left|Right))$/;
  addEventListener('keydown', (e) => {
    if (!state.enabled) return;
    keys.add(e.code);
    if (auto.active && MOVE_KEYS.test(e.code)) { auto.active = false; auto.onCancel?.(); }
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  document.addEventListener('pointerlockchange', () => { state.locked = document.pointerLockElement === dom; });
  dom.addEventListener('mousedown', (e) => { if (!state.enabled) return; if (!state.locked) state.dragging = true; });
  addEventListener('mouseup', () => { state.dragging = false; });
  addEventListener('mousemove', (e) => {
    if (!state.enabled) return;
    if (state.locked || state.dragging) {
      const k = state.locked ? state.sensitivity : state.sensitivity * 1.4;
      if (e.movementX || e.movementY) state.lastLook = performance.now();
      look.tyaw += e.movementX * k;
      look.tpitch = THREE.MathUtils.clamp(look.tpitch - e.movementY * k, -1.35, 1.35);
    }
  });
  // touch: left half drag = move, right half drag = look
  const touches = new Map();
  dom.addEventListener('touchstart', (e) => { for (const t of e.changedTouches) touches.set(t.identifier, { x: t.clientX, y: t.clientY, sx: t.clientX, sy: t.clientY, left: t.clientX < innerWidth / 2 }); }, { passive: true });
  dom.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      const s = touches.get(t.identifier); if (!s) continue;
      if (!s.left) { state.lastLook = performance.now(); look.tyaw += (t.clientX - s.x) * 0.004; look.tpitch = THREE.MathUtils.clamp(look.tpitch - (t.clientY - s.y) * 0.004, -1.35, 1.35); }
      s.x = t.clientX; s.y = t.clientY;
    }
  }, { passive: true });
  dom.addEventListener('touchend', (e) => { for (const t of e.changedTouches) touches.delete(t.identifier); }, { passive: true });

  function teleport(view) {
    pos.set(view.pos[0], 0, view.pos[2]);
    pos.y = sampleGround(pos.x, pos.z, 1e9)?.y ?? groundY(pos.x, pos.z);
    look.yaw = look.tyaw = THREE.MathUtils.degToRad(view.yaw);
    look.pitch = look.tpitch = THREE.MathUtils.degToRad(view.pitch);
    vel.set(0, 0, 0);
    eyeY = pos.y;
  }

  function sampleGround(x, z, yMax) {
    const hit = ground.query(x, z, yMax);
    if (hit) return hit;
    return null;
  }

  function resolveCollisions(p) {
    const headY = p.y + 1.7, footY = p.y + 0.3;
    for (let iter = 0; iter < 3; iter++) {
      for (const s of colliders.near(p.x, p.z)) {
        if (s.type === 'cyl') {
          if (s.y1 !== undefined && (s.y1 < footY || s.y0 > headY)) continue;
          const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz), m = R + s.r;
          if (d < m && d > 1e-5) { p.x = s.x + dx / d * m; p.z = s.z + dz / d * m; }
        } else {
          if (s.y1 < footY || s.y0 > headY) continue;
          let lx, lz, hx, hz, cx = 0, cz = 0, c = 1, sn = 0;
          if (s.type === 'box') { lx = s.min[0]; hx = s.max[0]; lz = s.min[2]; hz = s.max[2]; }
          else { cx = s.center[0]; cz = s.center[2]; c = s.c; sn = s.s; lx = -s.half[0]; hx = s.half[0]; lz = -s.half[2]; hz = s.half[2]; }
          // to local
          let qx = p.x - cx, qz = p.z - cz;
          if (s.type === 'obb') { const tx = c * qx - sn * qz; qz = sn * qx + c * qz; qx = tx; }
          const nx = Math.max(lx, Math.min(qx, hx)), nz = Math.max(lz, Math.min(qz, hz));
          let dx = qx - nx, dz = qz - nz; let d = Math.hypot(dx, dz);
          if (d >= R) continue;
          if (d < 1e-5) { // inside: push out along the smallest axis
            const pen = [qx - lx, hx - qx, qz - lz, hz - qz]; const i = pen.indexOf(Math.min(...pen));
            dx = [-1, 1, 0, 0][i]; dz = [0, 0, -1, 1][i]; d = 0;
            qx += dx * (pen[i] + R); qz += dz * (pen[i] + R);
          } else { qx = nx + dx / d * R; qz = nz + dz / d * R; }
          if (s.type === 'obb') { const tx = c * qx + sn * qz; qz = -sn * qx + c * qz; qx = tx; }
          p.x = qx + cx; p.z = qz + cz;
        }
      }
    }
  }

  const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _want = new THREE.Vector3(), _np = new THREE.Vector3();
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

  function update(dt, t) {
    dt = Math.min(Math.max(dt, 0), 0.05);   // the first rAF stamp can precede the timer's start → dt < 0
    // smooth look (a little inertia → heavier, body-worn feel)
    const ls = 1 - Math.exp(-dt * 22);
    look.yaw += (look.tyaw - look.yaw) * ls;
    look.pitch += (look.tpitch - look.pitch) * ls;

    const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const s = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    // touch move (left half)
    let tf = 0, ts = 0;
    for (const tc of touches.values()) if (tc.left) { tf = THREE.MathUtils.clamp(-(tc.y - tc.sy) / 60, -1, 1); ts = THREE.MathUtils.clamp((tc.x - tc.sx) / 60, -1, 1); }
    const fwd = f + tf, side = s + ts;
    _fwd.set(-Math.sin(look.yaw), 0, Math.cos(look.yaw));     // yaw 0 → +Z
    _right.set(-Math.cos(look.yaw), 0, -Math.sin(look.yaw));
    const autoOn = auto.active && state.enabled;           // paused (card shown) → stand still
    const speed = autoOn ? auto.speed : (run ? 3.3 : 1.38);
    if (autoOn) {
      _want.set(auto.dir.x, 0, auto.dir.z);
      if (_want.lengthSq() > 1) _want.normalize();
      _want.multiplyScalar(speed);
    } else {
      _want.set(0, 0, 0).addScaledVector(_fwd, fwd).addScaledVector(_right, side);
      if (_want.lengthSq() > 1) _want.normalize();
      _want.multiplyScalar(speed);
    }
    const acc = _want.lengthSq() > 0 ? 7.5 : 9.5;
    vel.x += (_want.x - vel.x) * (1 - Math.exp(-dt * acc));
    vel.z += (_want.z - vel.z) * (1 - Math.exp(-dt * acc));

    _np.set(pos.x + vel.x * dt, pos.y, pos.z + vel.z * dt);
    resolveCollisions(_np);
    // ground: allow stepping up to 0.42 m, falling down any amount
    const g = sampleGround(_np.x, _np.z, pos.y + 0.42);
    let gy, ok = true;
    if (g) { gy = g.y; surface = g.tag; }
    else {
      gy = groundY(_np.x, _np.z);
      surface = 'asphalt';
      if (gy > pos.y + 0.42) ok = false;
    }
    if (ok) {
      const drop = pos.y - gy;
      if (drop > 0.6) landing = Math.min(1, drop * 0.25);
      pos.x = _np.x; pos.z = _np.z; pos.y = gy;
    } else { vel.multiplyScalar(0.2); }

    // ── body-cam motion ───────────────────────────────────────────────────
    const hs = Math.hypot(vel.x, vel.z);
    const moving = hs > 0.12;
    const freq = run ? 2.55 : 1.85;               // steps per second
    phase += dt * freq * Math.PI * (moving ? 1 : 0) * Math.min(1, hs / 1.0);
    bobAmp += ((moving ? Math.min(1, hs / speed) * (run ? 1.7 : 1) : 0) - bobAmp) * (1 - Math.exp(-dt * 6));
    // step event at each foot plant
    const stepIdx = Math.floor(phase / Math.PI);
    if (moving && stepIdx !== lastStep) { lastStep = stepIdx; for (const cb of listeners.step) cb({ surface, run, speed: hs }); }
    // eye height smoothing (stairs / curbs)
    eyeY += (pos.y - eyeY) * (1 - Math.exp(-dt * 14));
    landing *= Math.exp(-dt * 5);

    const bobY = (Math.abs(Math.sin(phase)) - 0.63) * 0.034 * bobAmp - landing * 0.07;
    const swayX = Math.sin(phase * 0.5) * 0.018 * bobAmp;
    const roll = Math.sin(phase * 0.5) * 0.008 * bobAmp;
    const torsoYaw = Math.sin(phase * 0.5) * 0.011 * bobAmp;
    const pitchBob = Math.cos(phase) * 0.006 * bobAmp;
    // hand-held / breathing micro shake (sum of incommensurate sines ≈ smooth noise)
    const n = (a, b, c) => Math.sin(t * a + noiseSeed) * 0.5 + Math.sin(t * b + noiseSeed * 1.7) * 0.3 + Math.sin(t * c + noiseSeed * 2.3) * 0.2;
    const shake = 1 + bobAmp * 1.5;
    const sYaw = n(0.73, 1.91, 4.7) * 0.0022 * shake;
    const sPitch = n(0.61, 2.33, 5.3) * 0.0022 * shake + Math.sin(t * 1.6) * 0.0012;
    const sRoll = n(0.47, 1.37, 3.9) * 0.0018 * shake;

    camera.position.set(pos.x, eyeY + EYE_HEIGHT + bobY, pos.z);
    camera.position.addScaledVector(_right, swayX);
    _e.set(look.pitch + pitchBob + sPitch, Math.PI - look.yaw + torsoYaw + sYaw, roll + sRoll, 'YXZ');
    camera.quaternion.setFromEuler(_e);
  }

  return {
    pos, vel, look, state, ground, colliders, teleport, update, auto,
    onStep(cb) { listeners.step.push(cb); },
    get surface() { return surface; },
    lock() { try { const p = dom.requestPointerLock?.({ unadjustedMovement: false }); if (p && p.catch) p.catch(() => {}); } catch (e) { /* sandboxed: drag-look fallback */ } },
    keys
  };
}
