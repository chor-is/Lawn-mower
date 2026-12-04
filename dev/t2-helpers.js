// T2 browser-test helpers (import via: await import('./dev/t2-helpers.js')). Not published.
const T = window.__tasuan;
window.__errs = [];
window.addEventListener('error', (e) => window.__errs.push('E:' + e.message));
window.addEventListener('unhandledrejection', (e) => window.__errs.push('R:' + e.reason));
const ce = console.error;
console.error = (...a) => { window.__errs.push('C:' + a.map((x) => (x && x.stack) || String(x)).join(' ')); ce(...a); };
const cw = console.warn;
console.warn = (...a) => { window.__errs.push('W:' + a.map((x) => String(x)).join(' ')); cw(...a); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
window.sleep = sleep;
window.go = async (id, t) => {
  location.hash = '#' + id;
  await sleep(1500);
  T.state.playing = false;
  if (t !== undefined) T.state.t = t;
  await sleep(300);
  const ri = T.world.renderer.info;
  return { hash: location.hash, caseId: T.state.caseId, mounted: T.state.mounted, geo: ri.memory.geometries, tex: ri.memory.textures, calls: ri.render.calls, tris: ri.render.triangles, errs: window.__errs.slice() };
};
window.svgPt = (wx, wz) => { const svg = document.querySelector('.mock-svg'); const pt = svg.createSVGPoint(); pt.x = wx; pt.y = wz; const s = pt.matrixTransform(svg.getScreenCTM()); return [s.x, s.y]; };
window.clickAt = (wx, wz) => { const [x, y] = svgPt(wx, wz); const t = document.elementFromPoint(x, y) || document.querySelector('.mock-map'); t.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y })); };
window.lbls = () => [...document.querySelectorAll('.lbl')].filter((e) => e.style.display !== 'none' && e.textContent).map((e) => e.textContent).join(',');
window.hudTxt = () => [...document.querySelectorAll('.ts-hud__row')].map((e) => e.textContent).join('|') + ' banner=' + (document.querySelector('.ts-banner').hidden ? '' : document.querySelector('.ts-banner').textContent);
window.seekClip = async (sec) => {
  const rg = document.querySelector('#panel input[type=range]');
  const pb = document.querySelector('#panel button');
  if (pb.getAttribute('aria-label') === 'หยุดชั่วคราว') pb.click();
  const d = Number(document.querySelector('#panel .clip-time').textContent.split('/')[1].replace(/[^\d.]/g, ''));
  rg.value = String(Math.round((sec / d) * 1000));
  rg.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(300);
  window.scrollTo(0, document.querySelector('#panel canvas').getBoundingClientRect().top + scrollY - 30);
  await sleep(200);
  return document.querySelector('#panel .clip-time').textContent;
};
export default true;
