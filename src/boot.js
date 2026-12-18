import { createUI } from './core/ui.js';

const P = new URLSearchParams(location.search);
const ui = createUI({ shot: P.get('shot') === '1' && P.get('hud') !== '1' });
window.__ui = ui;
// published page: a new version reloads open pages; claude.hot hands back the walker's place
const hot = window.claude?.hot;
window.__hotData = await new Promise((res) => {
  if (!hot?.ready) return res(hot?.data ?? {});
  let done = false;
  const fin = (d) => { if (!done) { done = true; res(d ?? {}); } };
  try { hot.ready(fin); } catch (e) { fin({}); }
  setTimeout(() => fin({}), 1500);
});
try {
  const gl2 = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; } })();
  if (!('gpu' in navigator) && !gl2) throw new Error('このブラウザは WebGPU / WebGL2 に対応していません');
  const { start } = await import('./main.js');
  await start(ui);
} catch (e) {
  console.error(e);
  ui.error('起動できませんでした：' + (e?.message || e));
  window.__failed = true;
}
