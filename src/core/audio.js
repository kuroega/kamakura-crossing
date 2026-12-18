// Procedural soundscape — WebAudio only, no samples.
//   surf on Shichirigahama, sea wind + overhead-wire whistle, Route 134 traffic (doppler),
//   black kites, the crossing's electronic bell (two units, spatial), the train
//   (rumble, rolling roar, nose-suspended motor growl, rail-joint clatter, horn, brake squeal),
//   and footsteps that follow the surface under the walker.
import * as THREE from 'three/webgpu';
import { CROSSING, SHORE, R134, TRACK } from '../config.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
let seed = 0x2f6e2b1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

export function createAudio() {
  let ac = null, out = null, started = false, muted = false;
  const N = {}, S = {};
  const L = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3();
  const carVoices = [], trainVoices = [];
  const prevAxles = new Map();
  const bell = { on: false, next: 0 };
  let kiteAt = 0, nextCar = 0;

  // ── building blocks ──────────────────────────────────────────────────────
  function noise(seconds, kind) {
    const sr = ac.sampleRate, len = Math.floor(sr * seconds), fade = 4096;
    const d = new Float32Array(len + fade);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = rnd() * 2 - 1;
      if (kind === 'white') d[i] = w * 0.5;
      else if (kind === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    }
    // seamless loop: cross-fade the extra tail into the head
    const buf = ac.createBuffer(1, len, sr), c = buf.getChannelData(0);
    for (let i = 0; i < len; i++) c[i] = d[i];
    for (let i = 0; i < fade; i++) { const t = i / fade; c[i] = d[i] * t + d[len + i] * (1 - t); }
    return buf;
  }
  const loop = (buf, rate = 1) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(0, rnd() * buf.duration); return s; };
  const biquad = (type, f, q = 0.7) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const gain = (v = 0) => { const g = ac.createGain(); g.gain.value = v; return g; };
  const osc = (type, f) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; return o; };
  function panner(ref = 10, roll = 1, hq = true) {
    const p = ac.createPanner(); p.panningModel = hq ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse';
    p.refDistance = ref; p.rolloffFactor = roll; p.maxDistance = 10000; return p;
  }
  function place(p, x, y, z) { if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z); }
  const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; };
  const setG = (g, v, tc = 0.08) => g.gain.setTargetAtTime(v, ac.currentTime, tc);
  const setF = (p, v, tc = 0.08) => p.setTargetAtTime(v, ac.currentTime, tc);
  /** one-shot filtered noise burst */
  function burst(dest, t0, dur, type, f, q, amp, attack = 0.003) {
    const s = ac.createBufferSource(); s.buffer = N.white;
    const g = gain(0); chain(s, biquad(type, f, q), g, dest);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(amp, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    s.start(t0, rnd() * 1.5, dur + 0.05);
  }
  function thump(dest, t0, f0, f1, dur, amp) {
    const o = osc('sine', f0), g = gain(0); chain(o, g, dest);
    o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(amp, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  // ── persistent beds ──────────────────────────────────────────────────────
  function buildBeds() {
    // surf: low roar + swash hiss from the waterline south of the listener
    S.surfP = panner(24, 1); S.surfP.connect(out);
    S.surfLow = gain(0); S.surfHiss = gain(0);
    chain(loop(N.brown), biquad('lowpass', 460, 0.5), S.surfLow, S.surfP);
    chain(loop(N.pink), biquad('highpass', 1200, 0.5), biquad('lowpass', 7500, 0.5), S.surfHiss, S.surfP);
    // sea wind gusts + the overhead line singing faintly
    S.windG = gain(0); S.windF = biquad('bandpass', 380, 0.45);
    chain(loop(N.pink, 0.9), S.windF, S.windG, out);
    S.wireG = gain(0); S.wireF = biquad('bandpass', 1650, 9);
    chain(loop(N.white), S.wireF, S.wireG, out);
    // distant town / coast road hum
    chain(loop(N.brown, 0.7), biquad('lowpass', 210, 0.6), gain(0.06), out);
    // crossing alarm units
    S.bellNE = panner(9, 0.85); place(S.bellNE, CROSSING.deviceNE.x, 3.0, CROSSING.deviceNE.z); S.bellNE.connect(out);
    S.bellSW = panner(9, 0.85); place(S.bellSW, CROSSING.deviceSW.x, 3.0, CROSSING.deviceSW.z); S.bellSW.connect(out);
    for (let i = 0; i < 6; i++) carVoices.push(makeCar());
    for (let i = 0; i < 2; i++) trainVoices.push(makeTrain());
  }

  // ── Route 134 traffic ────────────────────────────────────────────────────
  function makeCar() {
    const p = panner(7, 1.15); p.connect(out);
    const g = gain(0); g.connect(p);
    const roarF = biquad('bandpass', 700, 0.7);
    chain(loop(N.pink, 0.8 + rnd() * 0.4), roarF, gain(0.9), g);
    const eng = osc('sawtooth', 90), engF = biquad('lowpass', 420, 1.2), engG = gain(0.12);
    chain(eng, engF, engG, g); eng.start();
    return { p, g, roarF, eng, engF, engG, active: false, car: null, x: 0, z: 0, v: 0, kind: 'car', base: 90, vol: 0.8 };
  }
  function setKind(c, kind) {
    c.kind = kind;
    if (kind === 'bike') { c.base = 150 + rnd() * 60; c.engF.frequency.value = 1300; c.engG.gain.value = 0.22; c.vol = 1.0; }
    else if (kind === 'truck' || kind === 'bus') { c.base = 52 + rnd() * 16; c.engF.frequency.value = 260; c.engG.gain.value = 0.2; c.vol = 1.3; }
    else { c.base = 82 + rnd() * 30; c.engF.frequency.value = 420; c.engG.gain.value = 0.1; c.vol = 0.75; }
  }
  function updateCars(dt, traffic) {
    let ext = null;
    try { ext = traffic?.getState?.()?.cars || traffic?.getState?.()?.vehicles || null; } catch (e) { ext = null; }
    if (ext && ext.length) {
      const ranked = ext.map((c) => ({ c, d: Math.hypot(c.x - L.x, (c.z ?? 7) - L.z) })).sort((a, b) => a.d - b.d).slice(0, carVoices.length);
      const want = new Set(ranked.map((r) => r.c));
      for (const v of carVoices) if (v.car && !want.has(v.car)) { v.car = null; v.active = false; }
      for (const r of ranked) {
        if (carVoices.some((v) => v.car === r.c)) continue;
        const v = carVoices.find((vv) => !vv.car); if (!v) break;
        const m = String(r.c.model || r.c.kind || r.c.type || 'car');
        v.car = r.c; v.active = true; setKind(v, /scoot|bike|moto/.test(m) ? 'bike' : /truck|bus|van/.test(m) ? 'truck' : 'car');
      }
      for (const v of carVoices) if (v.car) {
        v.x = v.car.x; v.z = v.car.z ?? 7;
        v.v = v.car.vx ?? (Math.abs(v.car.speed ?? 12) * (v.car.dir ?? 1));
      }
    } else {
      if (ac.currentTime > nextCar) {
        const v = carVoices.find((c) => !c.active);
        if (v) {
          const east = rnd() < 0.5, r = rnd();
          setKind(v, r < 0.14 ? 'bike' : r < 0.26 ? 'truck' : 'car');
          v.v = (east ? 1 : -1) * (11 + rnd() * 5); v.x = east ? -330 : 330;
          v.z = east ? R134.laneEastboundZ : R134.laneWestboundZ; v.active = true;
        }
        nextCar = ac.currentTime + 1.2 + rnd() * 5.5;
      }
      for (const c of carVoices) if (c.active) { c.x += c.v * dt; if (Math.abs(c.x) > 340) c.active = false; }
    }
    for (const c of carVoices) {
      setG(c.g, c.active ? c.vol : 0, 0.25);
      if (!c.active) continue;
      place(c.p, c.x, 0.4, c.z);
      const dx = L.x - c.x, dz = L.z - c.z, d = Math.hypot(dx, dz) + 1e-3;
      const dop = 343 / (343 - clamp((c.v * dx) / d, -60, 60));       // approaching → higher
      setF(c.eng.frequency, c.base * dop * (0.9 + Math.abs(c.v) / 60), 0.05);
      setF(c.roarF.frequency, 620 * dop * (0.8 + Math.abs(c.v) / 40), 0.05);
    }
  }

  // ── the train ────────────────────────────────────────────────────────────
  function makeTrain() {
    const p = panner(10, 1); p.connect(out);
    const rum = gain(0), roar = gain(0), mot = gain(0), sq = gain(0);
    chain(loop(N.brown), biquad('lowpass', 150, 0.7), rum, p);
    const roarF = biquad('bandpass', 850, 0.8); chain(loop(N.pink), roarF, roar, p);
    const m1 = osc('sawtooth', 60), m2 = osc('square', 120), mF = biquad('bandpass', 300, 3);
    m1.connect(mF); chain(m2, gain(0.35), mF); chain(mF, mot, p); m1.start(); m2.start();
    const s1 = osc('sine', 3150); chain(s1, sq, p); s1.start();
    return { p, rum, roar, roarF, mot, mF, m1, m2, sq, s1, prevSpeed: 0, acc: 0, hornArmed: true };
  }
  // Enoden units are 2-car articulated sets (3 bogies); axle offsets from the unit front (m)
  function axleOffsets(len) {
    const units = Math.max(1, Math.round(len / 25.3)), ul = len / units, o = [];
    for (let u = 0; u < units; u++) for (const a of [1.25, 3.15, ul / 2 - 0.95, ul / 2 + 0.95, ul - 3.15, ul - 1.25]) o.push(u * ul + a);
    return o;
  }
  const JOINT = 25, J0 = 6.5;
  function joints(t, key, sp) {
    const ds = Math.sign(t.headX - t.tailX) || 1;
    const now = axleOffsets(t.length || Math.abs(t.headX - t.tailX) || 25).map((o) => t.headX - ds * o);
    const prev = prevAxles.get(key);
    if (prev && prev.length === now.length && sp > 0.3) {
      for (let k = 0; k < now.length; k++) {
        if (Math.abs(now[k] - prev[k]) > 5) continue;
        if (Math.floor((prev[k] - J0) / JOINT) !== Math.floor((now[k] - J0) / JOINT)) jointClick(now[k], sp);
      }
    }
    prevAxles.set(key, now);
  }
  function jointClick(x, sp) {
    const t0 = ac.currentTime + 0.004;
    const p = panner(6, 1, false); place(p, x, 0.3, TRACK.z ?? 0); p.connect(out);
    const amp = clamp(0.25 + sp / 7, 0.2, 1.1) * 0.55;
    burst(p, t0, 0.09, 'bandpass', 900 + rnd() * 600, 1.1, amp);
    thump(p, t0, 95, 45, 0.12, amp * 1.2);
    setTimeout(() => p.disconnect(), 400);
  }
  function blowHorn(x) {
    const t0 = ac.currentTime + 0.02;
    const p = panner(14, 1); place(p, x, 3, TRACK.z ?? 0); p.connect(out);
    const g = gain(0); chain(g, biquad('lowpass', 2200, 0.8), p);
    for (const f of [311, 370]) { const o = osc('sawtooth', f); o.connect(g); o.start(t0); o.stop(t0 + 1.15); }
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.1, t0 + 0.05); g.gain.setValueAtTime(0.1, t0 + 0.85); g.gain.linearRampToValueAtTime(0, t0 + 1.1);
    setTimeout(() => p.disconnect(), 1600);
  }
  function updateTrains(dt, train) {
    let trains = [];
    try { trains = train?.getState?.()?.trains || []; } catch (e) { trains = []; }
    trainVoices.forEach((tv, i) => {
      const t = trains[i];
      if (!t) { for (const g of [tv.rum, tv.roar, tv.mot, tv.sq]) setG(g, 0, 0.3); prevAxles.delete(i); return; }
      const lo = Math.min(t.headX, t.tailX), hi = Math.max(t.headX, t.tailX);
      place(tv.p, clamp(L.x, lo, hi), 1.0, TRACK.z ?? 0);           // nearest point of the train
      const sp = Math.abs(t.speed || 0);
      const acc = (sp - tv.prevSpeed) / Math.max(dt, 1e-3); tv.prevSpeed = sp;
      tv.acc += (acc - tv.acc) * Math.min(1, dt * 3);
      setG(tv.rum, clamp(sp / 5, 0, 1) * 0.9, 0.15);
      setG(tv.roar, Math.pow(clamp(sp / 9, 0, 1), 1.4) * 0.5, 0.15);
      setG(tv.mot, (sp > 0.3 ? clamp(0.25 + tv.acc * 1.2, 0.1, 1) : 0) * 0.2, 0.2);
      const f = 18 + sp * 24;
      setF(tv.m1.frequency, f, 0.1); setF(tv.m2.frequency, f * 2.02, 0.1); setF(tv.mF.frequency, f * 2.5, 0.1);
      setG(tv.sq, tv.acc < -0.25 && sp < 4 && sp > 0.2 ? clamp(-tv.acc, 0, 1) * 0.04 : 0, 0.1);
      setF(tv.s1.frequency, 3050 + Math.sin(ac.currentTime * 23) * 60, 0.02);
      joints(t, i, sp);
      // a short horn on some approaches to the crossing (tourists on the line)
      const ds = Math.sign(t.headX - t.tailX) || 1, dist = Math.abs(t.headX);
      if (dist > 200) tv.hornArmed = true;
      if (tv.hornArmed && t.headX * ds < 0 && dist < 95 && dist > 60) { tv.hornArmed = false; if (rnd() < 0.6) blowHorn(t.headX); }
    });
  }

  // ── crossing alarm (electronic bell, two units slightly out of step) ───────
  const BELL_T = 0.56;
  function strike(dest, t0, f0) {
    const g = gain(0.3); g.connect(dest);
    for (const [r, a, d] of [[1, 1, 0.38], [2.01, 0.36, 0.2], [2.98, 0.22, 0.13], [4.13, 0.12, 0.07], [5.4, 0.06, 0.05]]) {
      const o = osc('sine', f0 * r), og = gain(0); chain(o, og, g);
      og.gain.setValueAtTime(0, t0); og.gain.linearRampToValueAtTime(a, t0 + 0.004); og.gain.exponentialRampToValueAtTime(0.0008, t0 + d * 2.2);
      o.start(t0); o.stop(t0 + d * 2.3);
    }
    burst(g, t0, 0.025, 'highpass', 3000, 0.7, 0.25, 0.001);
  }
  function updateBell(crossing, train) {
    let on = false;
    try { on = crossing?.state ? !!crossing.state.warning : !!train?.crossingDemand?.().warn; } catch (e) { on = false; }
    const now = ac.currentTime;
    if (on && !bell.on) bell.next = now + 0.05;
    bell.on = on;
    if (!on) return;
    while (bell.next < now + 0.12) {
      strike(S.bellNE, bell.next, 742);
      strike(S.bellSW, bell.next + 0.19, 731);
      bell.next += BELL_T;
    }
  }

  // ── black kites (トビ): "piiii — hyorororo" ────────────────────────────────
  function kite() {
    const t0 = ac.currentTime + 0.05;
    const a = rnd() * Math.PI * 2, r = 60 + rnd() * 90;
    const p = panner(30, 1); place(p, L.x + Math.cos(a) * r, L.y + 35 + rnd() * 30, L.z + Math.sin(a) * r); p.connect(out);
    const o = osc('sine', 2300), o2 = osc('sine', 4600), g = gain(0), tr = gain(1);
    chain(o, tr, g, p); chain(o2, gain(0.08), tr);
    const F = o.frequency, F2 = o2.frequency;
    F.setValueAtTime(2300, t0); F.linearRampToValueAtTime(2600, t0 + 0.12); F.exponentialRampToValueAtTime(1900, t0 + 0.68);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.16, t0 + 0.06); g.gain.setValueAtTime(0.16, t0 + 0.52); g.gain.linearRampToValueAtTime(0, t0 + 0.72);
    for (let k = 0; k < 13; k++) {
      const tk = t0 + 0.82 + k * 0.09;
      F.setValueAtTime(1760 - k * 26, tk); F.linearRampToValueAtTime(1450 - k * 26, tk + 0.065);
      tr.gain.setValueAtTime(0.35, tk); tr.gain.linearRampToValueAtTime(1, tk + 0.03); tr.gain.linearRampToValueAtTime(0.35, tk + 0.08);
    }
    g.gain.setValueAtTime(0, t0 + 0.8); g.gain.linearRampToValueAtTime(0.12, t0 + 0.86); g.gain.linearRampToValueAtTime(0.08, t0 + 1.8); g.gain.linearRampToValueAtTime(0, t0 + 2.05);
    F2.setValueAtTime(4600, t0);
    o.start(t0); o2.start(t0); o.stop(t0 + 2.2); o2.stop(t0 + 2.2);
    setTimeout(() => p.disconnect(), 2600);
  }

  // ── footsteps by surface ─────────────────────────────────────────────────
  function footstep({ surface = '', run = false } = {}) {
    if (!started || !ac) return;
    const s = String(surface).toLowerCase();
    const kind = /ballast|gravel/.test(s) ? 'gravel' : /sand|beach/.test(s) ? 'sand' : /steel|metal|grat/.test(s) ? 'metal'
      : /wood|sleeper/.test(s) ? 'wood' : /grass|soil|moss/.test(s) ? 'soft'
      : /sidewalk|paver|concrete|tile|stair|curb|platform|block/.test(s) ? 'hard' : 'asphalt';
    const t0 = ac.currentTime + 0.005, amp = (run ? 0.5 : 0.32) * (0.85 + rnd() * 0.3);
    const sp = ac.createStereoPanner(); sp.pan.value = (rnd() - 0.5) * 0.12; sp.connect(out);
    switch (kind) {
      case 'gravel':
        for (let i = 0; i < 10; i++) burst(sp, t0 + rnd() * 0.15, 0.012 + rnd() * 0.02, 'bandpass', 2200 + rnd() * 3500, 1.4, amp * (0.3 + rnd() * 0.6), 0.001);
        thump(sp, t0, 70, 40, 0.07, amp * 0.4); break;
      case 'sand':
        burst(sp, t0, 0.2, 'lowpass', 700, 0.7, amp * 0.55, 0.02); break;
      case 'metal':
        for (const [f, d] of [[420, 0.25], [1130, 0.16], [2310, 0.09]]) thump(sp, t0, f, f * 0.995, d, amp * 0.25);
        burst(sp, t0, 0.04, 'highpass', 2500, 0.8, amp * 0.5); break;
      case 'wood':
        burst(sp, t0, 0.08, 'bandpass', 520, 2, amp * 0.9); thump(sp, t0, 120, 70, 0.06, amp * 0.5); break;
      case 'soft':
        burst(sp, t0, 0.12, 'highpass', 1800, 0.6, amp * 0.35, 0.01); break;
      case 'hard':
        burst(sp, t0, 0.07, 'bandpass', 2600, 1.0, amp); burst(sp, t0 + 0.05, 0.06, 'highpass', 3000, 0.7, amp * 0.3);
        thump(sp, t0, 90, 50, 0.05, amp * 0.45); break;
      default:
        burst(sp, t0, 0.09, 'bandpass', 1400, 0.9, amp); thump(sp, t0, 80, 45, 0.06, amp * 0.5);
    }
    setTimeout(() => sp.disconnect(), 600);
  }

  // ── per-frame ────────────────────────────────────────────────────────────
  function updateBeds(simT) {
    const now = ac.currentTime;
    place(S.surfP, L.x, -7, SHORE.waterlineZ + 6);
    const ph = (simT / 9.5) % 1, idx = Math.floor(simT / 9.5);
    const amp = 0.75 + 0.25 * Math.sin(idx * 12.9898);
    const crash = sstep(0, 0.06, ph) * Math.exp(-ph * 3.0) * amp;
    const swash = Math.exp(-(((ph - 0.22) / 0.14) ** 2)) * amp;
    setG(S.surfLow, 0.32 + 0.55 * crash, 0.12);
    setG(S.surfHiss, 0.05 + 0.22 * swash + 0.08 * crash, 0.12);
    const gust = clamp(0.5 + 0.5 * Math.sin(simT * 0.11 + Math.sin(simT * 0.37) * 1.7) * (0.6 + 0.4 * Math.sin(simT * 0.053)), 0, 1);
    setG(S.windG, 0.05 + 0.13 * gust, 0.5);
    setF(S.windF.frequency, 260 + 260 * gust, 0.5);
    const nearWire = Math.exp(-Math.abs(L.z - (TRACK.z ?? 0)) / 12);
    setG(S.wireG, 0.012 * gust * gust * (0.3 + nearWire), 0.6);
    setF(S.wireF.frequency, 1500 + 400 * gust, 0.8);
    if (now > kiteAt) { kite(); kiteAt = now + 14 + rnd() * 30; }
  }

  function update(dt, { camera, crossing, train, traffic, simT = 0 } = {}) {
    if (!started || !ac || ac.state === 'closed') return;
    camera.getWorldPosition(L);
    _f.set(0, 0, -1).applyQuaternion(camera.quaternion); _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const l = ac.listener;
    if (l.positionX) {
      l.positionX.value = L.x; l.positionY.value = L.y; l.positionZ.value = L.z;
      l.forwardX.value = _f.x; l.forwardY.value = _f.y; l.forwardZ.value = _f.z;
      l.upX.value = _u.x; l.upY.value = _u.y; l.upZ.value = _u.z;
    } else { l.setPosition(L.x, L.y, L.z); l.setOrientation(_f.x, _f.y, _f.z, _u.x, _u.y, _u.z); }
    updateBeds(simT);
    updateBell(crossing, train);
    updateTrains(dt, train);
    updateCars(dt, traffic);
  }

  /** Must be called from a click handler (autoplay policy). Never throws. */
  function start() {
    if (started) { ac?.resume?.().catch?.(() => {}); return true; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
      ac = new AC({ latencyHint: 'interactive' });
      const r = ac.resume?.(); if (r && r.catch) r.catch(() => {});
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
      out = gain(muted ? 0 : 0.85); chain(out, comp, ac.destination);
      N.white = noise(2, 'white'); N.pink = noise(5, 'pink'); N.brown = noise(6, 'brown');
      buildBeds();
      kiteAt = ac.currentTime + 5 + rnd() * 8;
      started = true;
      return true;
    } catch (e) { console.warn('[audio] unavailable:', e?.message); return false; }
  }

  return {
    start, update, footstep,
    toggleMute() { muted = !muted; if (out) setG(out, muted ? 0 : 0.85, 0.05); return muted; },
    get started() { return started; }, get muted() { return muted; }
  };
}
