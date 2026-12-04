// T3 browser-test helper (dev only, not published). Usage in the page: await import('/dev/t3-helper.js')
window.__errs = [];
const oe = console.error; console.error = (...a) => { __errs.push(a.map(String).join(' ')); oe.apply(console, a); };
const ow = console.warn; console.warn = (...a) => { __errs.push('W:' + a.map(String).join(' ')); ow.apply(console, a); };
addEventListener('error', (e) => __errs.push('E:' + e.message));
addEventListener('unhandledrejection', (e) => __errs.push('R:' + e.reason));
window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
document.dispatchEvent(new Event('visibilitychange')); // the pane reports the page as hidden at load
window.shot = async (t) => {
  const S = __tasuan.state; S.playing = false; S.t = t;
  document.querySelector('#viewport').scrollIntoView();
  await sleep(350);
  return { t, hud: document.querySelector('.ts-hud').innerText.replace(/\n/g, ' | '), banner: document.querySelector('.ts-banner').hidden ? null : document.querySelector('.ts-banner').innerText };
};
window.go = async (h) => {
  location.hash = h; await sleep(1300);
  return { h, errs: __errs.slice(), mem: JSON.stringify(__tasuan.world.renderer.info.memory) };
};
window.labels = () => [...document.querySelectorAll('.lbl')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.innerText);
export default true;
window.rc = async (h, ts) => {
  const r = await go(h); const out = [];
  for (const t of ts) out.push(await shot(t));
  const info = __tasuan.world.renderer.info;
  return { r, cap: document.querySelector('.ts-caption').innerText, clip: (document.querySelector('#panel')?.innerText || '').split('\n')[0], out, calls: info.render.calls, tris: info.render.triangles };
};
