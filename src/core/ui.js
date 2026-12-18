// DOM overlay: loading progress, start card, body-cam HUD, toasts. All text is fixed in index.html;
// this only toggles classes and fills numbers.
const $ = (id) => document.getElementById(id);

export function createUI({ shot = false } = {}) {
  const root = document.documentElement;
  if (shot) root.classList.add('shot');
  const bar = $('bar'), step = $('step'), load = $('load'), card = $('card'), go = $('go'), autoBtn = $('auto');
  const hud = $('hud'), clock = $('clock'), geo = $('geo'), stats = $('stats'), toastEl = $('toast');
  let app = null, hudOn = true, toastT = 0;

  // Body-cam clock: starts at 16:21 local scene time and runs in real time.
  const t0 = performance.now();
  const base = new Date(2026, 11, 16, 16, 21, 7);
  const pad = (n) => String(n).padStart(2, '0');
  function tick() {
    const d = new Date(base.getTime() + (performance.now() - t0));
    clock.textContent = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}  ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  setInterval(tick, 250); tick();

  // "歩き始める": manual walking with pointer lock. "自動で散歩する": watch the auto-walk; no pointer
  // lock, so the cursor stays free (drag still looks around, Esc pauses).
  function begin(auto = false) {
    card.hidden = true; root.classList.add('live');
    app?.begin({ lock: !auto, auto });
  }
  go.addEventListener('click', () => begin(false));
  autoBtn.addEventListener('click', () => begin(true));
  for (const b of document.querySelectorAll('[data-q]')) {
    b.addEventListener('click', () => app?.setQuality(b.dataset.q));
  }
  // Leaving pointer lock (Esc) pauses and shows the card; if lock was refused
  // (sandboxed frame) the drag-look fallback keeps going and Esc pauses instead.
  let hadLock = false;
  function pause() { card.hidden = false; root.classList.remove('live'); app?.pause(); go.focus({ preventScroll: true }); }
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) hadLock = true;
    else if (hadLock && root.classList.contains('live')) { hadLock = false; pause(); }
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && root.classList.contains('live') && !document.pointerLockElement) pause();
    if (e.code === 'Enter' && !card.hidden && load.hidden) begin(document.activeElement === autoBtn);
  });

  return {
    progress(label, f) { step.textContent = label; bar.style.width = `${Math.round(f * 100)}%`; },
    ready(a) {
      app = a; load.hidden = true;
      if (shot) { card.hidden = true; root.classList.add('live'); return; }
      card.hidden = false; go.disabled = false; autoBtn.disabled = false; go.focus({ preventScroll: true });
      const q = a.quality; for (const b of document.querySelectorAll('[data-q]')) b.setAttribute('aria-pressed', String(b.dataset.q === q));
    },
    error(msg) { load.hidden = false; step.textContent = msg; root.classList.add('failed'); },
    setHud({ fps, backend, quality, pos, scale = 1 }) {
      // pseudo-GPS from local metres (crossing ≈ 35.3066 N, 139.5002 E; x → west, z → south)
      // world axes: +X ≈ bearing 95° (east), +Z ≈ bearing 185° (south) — see config.bearingToWorld
      const east = 0.9962 * pos.x - 0.0872 * pos.z, north = -0.0872 * pos.x - 0.9962 * pos.z;
      const lat = 35.30660 + north / 111000, lon = 139.50020 + east / 90800;
      geo.textContent = `N ${lat.toFixed(5)}  E ${lon.toFixed(5)}`;
      stats.textContent = `${backend} · ${quality}${scale < 0.995 ? ` ${Math.round(scale * 100)}%` : ''} · ${fps.toFixed(0)} fps`;
    },
    toggleHud() { hudOn = !hudOn; hud.hidden = !hudOn; },
    toast(msg) {
      toastEl.textContent = msg; toastEl.hidden = false; clearTimeout(toastT);
      toastT = setTimeout(() => { toastEl.hidden = true; }, Math.max(1400, msg.length * 130));
    }
  };
}
