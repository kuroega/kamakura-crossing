// Auto-walk (自動散歩): the body-cam route of the brief — from the top of the slope down to the
// crossing (stopping to look both ways, waiting while the barriers are down and watching the
// train), over the track, along the Route 134 shoulder to the zebra crossing (waiting for a gap
// in the traffic), across to the sea-side sidewalk, and finally turning to Enoshima.
// Moving the mouse looks around freely for a moment; any movement key hands control back.
import * as THREE from 'three/webgpu';

const DEG = Math.PI / 180;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (dx, dz) => Math.atan2(-dx, dz);            // player convention: yaw 0 → +Z, +yaw turns right (→ −X)

export function createAutoWalk({ player, cfg, crossing = null, train = null, traffic = null, toast = () => {} }) {
  const R = cfg.R134, cwX = -9.0;                         // zebra across Route 134 (markings: x −11…−7)
  const route = [
    { p: [-0.9, -46] },
    { p: [-1.5, -32] },
    { p: [-1.7, -14] },
    { p: [-1.7, -7.7], gate: 'rail' },                    // stop line: look both ways, wait for the barriers
    { p: [-1.6, -2.4] },
    { p: [-1.7, 2.85] },
    { p: [-3.3, 3.75] },                                  // past the SW warning post, onto the shoulder
    { p: [cwX + 0.1, 3.8], gate: 'road' },                // wait for a gap in both lanes
    { p: [cwX, R.southSidewalk[0] + 0.75] },
    { p: [cwX - 3.4, 13.2], end: true }
  ];
  const s = { on: false, i: 0, wait: 0, glance: 0, stuck: 0, lastPos: new THREE.Vector3(), ending: 0, clear: 0 };
  player.auto.onCancel = () => { s.on = false; toast('手動で歩いています（P で自動散歩）'); };

  const enoshima = cfg.GEO.enoshima;
  const pos = player.pos, look = player.look;

  function start() {
    player.teleport({ pos: [route[0].p[0], null, route[0].p[1]], yaw: 4, pitch: -3 });
    Object.assign(s, { on: true, i: 1, wait: 0, glance: 0, stuck: 0, ending: 0, clear: 0 });
    s.lastPos.copy(pos);
    player.auto.active = true;
    toast(`自動で散歩中 — ${document.pointerLockElement ? 'マウス' : 'ドラッグ'}で見回し、WASD で手動に戻ります`);
  }
  function stop() { s.on = false; player.auto.active = false; player.auto.dir.set(0, 0, 0); }

  // nearest point of a train that is close to the crossing (for the gaze)
  function trainTarget() {
    const st = train?.getState?.().trains || [];
    let best = null, bd = 1e9;
    for (const tr of st) {
      const lo = Math.min(tr.headX, tr.tailX), hi = Math.max(tr.headX, tr.tailX);
      const x = THREE.MathUtils.clamp(pos.x, lo, hi), d = Math.abs(x - pos.x);
      if (d < 140 && d < bd) { bd = d; best = { x: lo === hi ? tr.headX : (tr.dir > 0 ? Math.min(hi, x + 14) : Math.max(lo, x - 14)), d }; }
    }
    return best;
  }
  // Route 134: is it safe to start across the zebra at cwX? (eastbound lane first, then westbound)
  function roadClear() {
    const vs = traffic?.getState?.().vehicles || [];
    for (const v of vs) {
      const sp = Math.max(Math.abs(v.speed || 0), 1.5);
      const d = v.dir > 0 ? cwX - v.x : v.x - cwX;         // distance still to drive to the zebra
      if (d < -4.5) continue;                              // already past
      if (d < 6) return false;                             // on or right at the zebra
      if (d / sp < (v.dir > 0 ? 6.5 : 9.5)) return false;
    }
    return true;
  }

  function update(dt, t) {
    if (!s.on || !player.auto.active) { if (s.on && !player.auto.active) s.on = false; return; }
    if (!player.state.enabled) { player.auto.dir.set(0, 0, 0); return; }   // paused: hold timers and position
    const wp = route[s.i];
    const dx = wp.p[0] - pos.x, dz = wp.p[1] - pos.z, dist = Math.hypot(dx, dz);
    let walk = true, gazeYaw = yawTo(dx, dz), gazePitch = pos.z < -9 ? -3.5 * DEG : -1 * DEG;
    const freeLook = performance.now() - player.state.lastLook < 2500;

    if (dist < 0.45) {
      if (wp.gate === 'rail') {
        const blocked = crossing?.state && (crossing.state.warning || crossing.state.arm > 0.02);
        s.wait += dt;
        walk = false;
        const tt = trainTarget();
        if (tt) gazeYaw = yawTo(tt.x - pos.x, 0.0 - pos.z);
        else gazeYaw = yawTo(0, 1) + Math.sin(s.wait * 2.1) * 55 * DEG;   // 左右確認
        gazePitch = 0;
        if (!blocked && s.wait > 2.6) { s.i++; s.wait = 0; }
      } else if (wp.gate === 'road') {
        s.wait += dt; walk = false;
        s.clear = roadClear() ? s.clear + dt : 0;
        // right first (traffic keeps left: the near lane comes from −X), then left, then right again
        const ph = Math.floor(s.wait / 1.5) % 3;
        gazeYaw = yawTo(0, 1) + (ph === 1 ? -72 : 72) * DEG; gazePitch = 0;
        if ((s.clear > 1.2 && s.wait > 3.2) || s.wait > 45) { s.i++; s.wait = 0; s.clear = 0; }
      } else if (wp.end) {
        walk = false; s.ending += dt;
        gazeYaw = yawTo(enoshima.x - pos.x, enoshima.z - pos.z) + Math.sin(s.ending * 0.25) * 10 * DEG;
        gazePitch = 1 * DEG;
        if (s.ending > 26) { stop(); toast('散歩はここまで。WASD で自由に歩けます'); }
      } else { s.i++; walk = false; }
    } else {
      // natural head motion while walking; glance at a passing train
      gazeYaw += (Math.sin(t * 0.61) * 4 + Math.sin(t * 0.23 + 1.3) * 3) * DEG;
      const tt = trainTarget();
      if (tt && tt.d < 60 && Math.abs(pos.z) < 16) {
        const ty = yawTo(tt.x - pos.x, -pos.z);
        if (Math.abs(wrap(ty - gazeYaw)) < 80 * DEG) gazeYaw = ty;
      }
    }

    // walking direction (independent of the gaze); unstick if a prop blocks the line
    if (walk && dist > 1e-3) player.auto.dir.set(dx / dist, 0, dz / dist); else player.auto.dir.set(0, 0, 0);
    if (walk) {
      s.stuck = pos.distanceTo(s.lastPos) < 0.004 ? s.stuck + dt : 0;
      if (s.stuck > 2.0 && dist > 0.05) { pos.x += dx / dist * 0.6 + dz / dist * 0.25; pos.z += dz / dist * 0.6 - dx / dist * 0.25; s.stuck = 0; }
    }
    s.lastPos.copy(pos);

    // turn the head toward the gaze target at a human rate
    if (!freeLook) {
      const k = 1 - Math.exp(-dt * 2.2);
      look.tyaw = look.tyaw + wrap(gazeYaw - look.tyaw) * k;
      look.tpitch += (gazePitch - look.tpitch) * k;
    }
  }

  return { start, stop, update, toggle() { if (s.on) { stop(); toast('自動散歩を止めました'); } else start(); }, get active() { return s.on; } };
}
