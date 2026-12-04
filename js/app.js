// app.js: registry, router, mount lifecycle, clock, toolbar, caption, panel, HUD, theme events (ARCHITECTURE 6.14).
//
// NOTES on choices made where the contract is loose:
// - store.js, world.js and player.js are imported dynamically inside boot() so that a missing / broken
//   dependency degrades to a Thai message instead of a blank page.
// - Dev/test hook: window.__tasuanRegistryOverride = { 'p1-1': () => import('...') } (set before this module
//   runs) replaces registry loaders. window.__tasuan exposes live state for QA.
// - ctx.registerMower(mower, { labels: true }) optional 2nd arg: tells the toolbar the module already switched
//   part labels on, so the "ป้ายชิ้นส่วน" toggle starts in the right state.
// - "camera reset": module.resetView() if it exists, otherwise world.restoreView() (never both).
// - hud.clear() clears the rows AND the banner.

const REGISTRY = [
  { part: 'p1', id: 'p1-1', nav: '1 ขับสแกน', title: 'ขับรีโมทสแกนสวน', load: () => import('./part1/p1-1-scan.js') },
  { part: 'p1', id: 'p1-2', nav: '2 ยืนยันต้นไม้', title: 'ยืนยันต้นไม้ในแอป', load: () => import('./part1/p1-2-verify.js') },
  { part: 'p1', id: 'p1-3', nav: '3 เขตแดง', title: 'กำหนดเขตห้ามเข้า', load: () => import('./part1/p1-3-zones.js') },
  { part: 'p1', id: 'p1-4', nav: '4 ระยะปลูก', title: 'กรอกระยะปลูก', load: () => import('./part1/p1-4-spacing.js') },
  { part: 'p1', id: 'p1-5', nav: '5 แผนที่', title: 'แผนที่สุดท้าย', load: () => import('./part1/p1-5-final.js') },
  { part: 'p2', id: 'p2-1', nav: '1 จุดเริ่ม UWB', title: 'จุดเริ่มด้วยบีคอน UWB', load: () => import('./part2/p2-1-uwb.js') },
  { part: 'p2', id: 'p2-2', nav: '2 ตัดฟันปลา', title: 'เส้นทางตัดแบบฟันปลา', load: () => import('./part2/p2-2-coverage.js') },
  { part: 'p2', id: 'p2-3', nav: '3 ถึงจริงไหม', title: 'รู้ได้ยังไงว่าถึงจุดจริง', load: () => import('./part2/p2-3-arrival.js') },
  { part: 'p2', id: 'p2-4', nav: '4 แดดแรง', title: 'แดดแรงรบกวน LiDAR', load: () => import('./part2/p2-4-glare.js') },
  { part: 'p2', id: 'p2-5', nav: '5 กล้องหน้า', title: 'กล้องหน้า: สิ่งมีชีวิตและสิ่งกีดขวาง', load: () => import('./part2/p2-5-frontcam.js') },
  { part: 'p2', id: 'p2-6', nav: '6 กันชน', title: 'ชนแล้วหยุด ขยับออกข้าง', load: () => import('./part2/p2-6-bump.js') },
  { part: 'p2', id: 'p2-7', nav: '7 รวม 4 เซนเซอร์', title: '4 เซนเซอร์ช่วยกันแก้ค่าคลาด', load: () => import('./part2/p2-7-fusion.js') },
  { part: 'p2', id: 'p2-8', nav: '8 กลับจุดเริ่ม', title: 'กลับจุดเริ่มและยืนยันด้วย UWB', load: () => import('./part2/p2-8-return.js') },
];

const DEFAULT_HASH = 'p1-1-a';
const MSG = {
  loading: 'กำลังโหลดฉาก 3 มิติ…',
  missing: 'ส่วนนี้ยังไม่พร้อม',
  nogl: 'อุปกรณ์นี้แสดงภาพ 3 มิติไม่ได้',
};
const LABEL = {
  play: 'เล่น',
  pause: 'หยุดชั่วคราว',
  replay: 'เล่นซ้ำ',
  resetView: 'มุมกล้องเริ่มต้น',
  partLabels: 'ป้ายชิ้นส่วน',
};

const $ = (sel, root = document) => root.querySelector(sel);
const matches = (q) => (window.matchMedia ? window.matchMedia(q).matches : false);
const reducedMotion = () => matches('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state = {
  world: null,
  store: null,
  createClipFn: null,
  icons: {},
  sub: null,          // current registry entry
  mod: null,          // loaded sub-part module (default export)
  mounted: false,
  caseId: null,
  caseDef: null,
  t: 0,
  playing: false,
  duration: null,
  loop: false,
  clips: [],
  mowers: [],
  labelsOn: false,
  navPart: null,
  active: true,       // viewport on screen (document visibility is handled by the browser: rAF stops when hidden)
  inView: true,
  raf: 0,
  last: 0,
  queue: Promise.resolve(),
  updateFailed: false,
  renderFailed: false,
};

// ---------------------------------------------------------------------------
// DOM handles
// ---------------------------------------------------------------------------
const el = {
  parts: $('.ts-parts'),
  subtabs: $('.ts-subtabs'),
  title: $('.ts-title'),
  cases: $('.ts-cases'),
  stage: $('.ts-stage'),
  viewport: $('#viewport'),
  loading: $('.ts-loading'),
  progress: $('.ts-progress'),
  bar: $('.ts-progress > i'),
  caption: $('.ts-caption'),
  panel: $('#panel'),
  hud: null,
  banner: null,
  toolbar: null,
  btnPlay: null,
  btnReplay: null,
  btnView: null,
  btnLabels: null,
};

// ---------------------------------------------------------------------------
// HUD + banner (ctx.hud)
// ---------------------------------------------------------------------------
const hudRows = [];
let bannerKey = '';

const hud = {
  // rows: [{ label, value, tone }]; diffed so it is safe to call every frame
  set(rows) {
    rows = rows || [];
    while (hudRows.length > rows.length) hudRows.pop().el.remove();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const hasValue = r.value !== undefined && r.value !== null && r.value !== '';
      const key = `${r.label}\u0001${hasValue ? r.value : ''}\u0001${r.tone || ''}`;
      let row = hudRows[i];
      if (!row) {
        const rowEl = document.createElement('div');
        const lab = document.createElement('span');
        lab.className = 'ts-hud__label';
        const val = document.createElement('span');
        val.className = 'ts-hud__value';
        rowEl.append(lab, val);
        el.hud.appendChild(rowEl);
        row = { el: rowEl, lab, val, key: null };
        hudRows[i] = row;
      }
      if (row.key !== key) {
        row.key = key;
        row.el.className = 'ts-hud__row' + (hasValue ? '' : ' ts-hud__row--solo') + (r.tone ? ` ts-hud__row--${r.tone}` : '');
        row.lab.textContent = r.label;
        row.val.textContent = hasValue ? String(r.value) : '';
        row.val.hidden = !hasValue;
      }
    }
    el.hud.hidden = rows.length === 0;
  },
  banner(text, tone = 'info') {
    if (text === null || text === undefined || text === '') {
      if (bannerKey !== '') { bannerKey = ''; el.banner.hidden = true; }
      return;
    }
    const key = `${tone}\u0001${text}`;
    if (key === bannerKey) return;
    bannerKey = key;
    el.banner.className = `ts-banner ts-banner--${tone}`;
    el.banner.textContent = text;
    el.banner.hidden = false;
    // restart the pop-in animation
    el.banner.style.animation = 'none';
    void el.banner.offsetWidth;
    el.banner.style.animation = '';
  },
  clear() {
    hud.set([]);
    hud.banner(null);
  },
};

// ---------------------------------------------------------------------------
// Viewport chrome: HUD, banner, toolbar
// ---------------------------------------------------------------------------
function makeButton(iconHtml, label) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ts-btn';
  b.setAttribute('aria-label', label);
  b.title = label;
  b.innerHTML = `${iconHtml || ''}<span class="ts-btn__label">${label}</span>`;
  return b;
}

function buildChrome() {
  el.hud = document.createElement('div');
  el.hud.className = 'ts-hud';
  el.hud.hidden = true;
  el.banner = document.createElement('div');
  el.banner.className = 'ts-banner';
  el.banner.setAttribute('role', 'status');
  el.banner.hidden = true;
  el.toolbar = document.createElement('div');
  el.toolbar.className = 'ts-toolbar';
  el.toolbar.setAttribute('role', 'toolbar');
  el.toolbar.setAttribute('aria-label', 'ควบคุมภาพ 3 มิติ');
  el.btnPlay = makeButton(state.icons.pause, LABEL.pause);
  el.btnReplay = makeButton(state.icons.replay, LABEL.replay);
  el.btnView = makeButton(state.icons.camera, LABEL.resetView);
  el.btnLabels = makeButton(state.icons.tag, LABEL.partLabels);
  el.btnLabels.setAttribute('aria-pressed', 'false');
  el.toolbar.append(el.btnPlay, el.btnReplay, el.btnView, el.btnLabels);
  el.viewport.append(el.hud, el.banner, el.toolbar);

  el.btnPlay.addEventListener('click', togglePlay);
  el.btnReplay.addEventListener('click', replay);
  el.btnView.addEventListener('click', resetView);
  el.btnLabels.addEventListener('click', togglePartLabels);
  updateToolbar();
}

function updateToolbar() {
  if (!el.toolbar) return;
  const interactive = state.duration === null;
  const ready = state.mounted;
  el.btnPlay.hidden = interactive || !ready;
  el.btnReplay.hidden = interactive || !ready;
  el.btnView.hidden = !ready;
  el.btnLabels.hidden = state.mowers.length === 0;
  el.toolbar.hidden = !ready;
  const label = state.playing ? LABEL.pause : LABEL.play;
  const icon = state.playing ? state.icons.pause : state.icons.play;
  el.btnPlay.setAttribute('aria-label', label);
  el.btnPlay.title = label;
  el.btnPlay.innerHTML = `${icon || ''}<span class="ts-btn__label">${label}</span>`;
  el.btnLabels.setAttribute('aria-pressed', String(state.labelsOn));
}

function showMsg(kind) {
  el.loading.textContent = MSG[kind];
  el.loading.dataset.kind = kind;
  el.loading.hidden = false;
}
function hideMsg() { el.loading.hidden = true; }

// ---------------------------------------------------------------------------
// Toolbar actions
// ---------------------------------------------------------------------------
function togglePlay() {
  if (!state.mounted || state.duration === null) return;
  if (!state.playing && state.t >= state.duration) { replay(); return; }
  state.playing = !state.playing;
  // clips next to the 3D view follow the toolbar (no time-lock: clip and case lengths differ on purpose)
  for (const c of state.clips) { try { if (state.playing) c.play(); else c.pause(); } catch (_) { /* clip may be destroyed */ } }
  updateToolbar();
}

function replay() {
  const mod = state.mod;
  if (!mod || !state.mounted || state.duration === null) return;
  hud.clear();
  state.t = 0;
  state.playing = true;
  state.updateFailed = false;
  try { mod.setCase(state.caseId, { replay: true }); } catch (err) { console.error('[app] setCase(replay) failed', err); }
  for (const c of state.clips) { try { c.replay(); } catch (_) { /* clip may be destroyed */ } }
  safeUpdate(0, 0);
  setProgress(0);
  updateToolbar();
}

function resetView() {
  if (!state.world || !state.mounted) return;
  try {
    if (state.mod && typeof state.mod.resetView === 'function') state.mod.resetView();
    else state.world.restoreView();
  } catch (err) { console.error('[app] resetView failed', err); }
}

function togglePartLabels() {
  state.labelsOn = !state.labelsOn;
  for (const m of state.mowers) {
    try { m.showPartLabels(state.world, state.labelsOn); } catch (err) { console.error('[app] showPartLabels failed', err); }
  }
  updateToolbar();
}

// ---------------------------------------------------------------------------
// Navigation UI
// ---------------------------------------------------------------------------
function navigateTo(id) { location.hash = '#' + id; }

function roving(container, selector) {
  container.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const tabs = Array.from(container.querySelectorAll(selector));
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    let n = i;
    if (e.key === 'ArrowRight') n = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') n = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') n = 0;
    else n = tabs.length - 1;
    e.preventDefault();
    tabs[n].focus();
    tabs[n].click();
  });
}

function buildSubtabs(part) {
  el.subtabs.replaceChildren();
  for (const r of REGISTRY.filter((x) => x.part === part)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ts-tab';
    b.setAttribute('role', 'tab');
    b.dataset.id = r.id;
    b.textContent = r.nav;
    b.addEventListener('click', () => navigateTo(r.id));
    el.subtabs.appendChild(b);
  }
  state.navPart = part;
}

function renderNav(sub) {
  for (const b of el.parts.querySelectorAll('.ts-part')) {
    const on = b.dataset.part === sub.part;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  if (state.navPart !== sub.part) buildSubtabs(sub.part);
  let active = null;
  for (const b of el.subtabs.querySelectorAll('.ts-tab')) {
    const on = b.dataset.id === sub.id;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on) active = b;
  }
  el.title.textContent = sub.title;
  if (active) {
    // scroll the tab row horizontally only (scrollIntoView would also scroll the page)
    const c = el.subtabs;
    const left = active.offsetLeft - (c.clientWidth - active.offsetWidth) / 2;
    c.scrollTo({ left: Math.max(0, left), behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
}

function renderCases(cases) {
  el.cases.replaceChildren();
  if (!cases) return;
  for (const c of cases) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ts-chip';
    b.dataset.id = c.id;
    b.setAttribute('aria-pressed', 'false');
    b.textContent = c.title;
    b.addEventListener('click', () => navigateTo(`${state.sub.id}-${c.id}`));
    el.cases.appendChild(b);
  }
}

function markChip(caseId) {
  for (const b of el.cases.querySelectorAll('.ts-chip')) {
    b.setAttribute('aria-pressed', String(b.dataset.id === caseId));
  }
}

function setPanelVisible(kind) {
  const show = !!kind && kind !== 'none';
  el.panel.hidden = !show;
  el.stage.classList.toggle('ts-stage--nopanel', !show);
}

let lastProgress = -1;
function setProgress(k) {
  if (k !== 0 && k !== 1 && Math.abs(k - lastProgress) < 0.0005) return;
  if (k === lastProgress) return;
  lastProgress = k;
  el.bar.style.transform = `scaleX(${k})`;
}

// ---------------------------------------------------------------------------
// Scene lifecycle
// ---------------------------------------------------------------------------
function destroyClips() {
  for (const c of state.clips.splice(0)) { try { c.destroy(); } catch (_) { /* ignore */ } }
}

// Everything a sub-part leaves behind (after unmount): 3D objects, lights, labels, HUD, panel.
function clearScene() {
  const w = state.world;
  if (w) {
    try { w.follow(null); w.autoOrbit(null); w.clearRoot(); w.resetLights(); } catch (err) { console.error('[app] clearScene failed', err); }
  }
  destroyClips();
  el.panel.replaceChildren();
  hud.clear();
  state.mowers = [];
  state.labelsOn = false;
  state.duration = null;
  state.playing = false;
  state.t = 0;
  setProgress(0);
}

function makeCtx() {
  const world = state.world;
  return {
    THREE: world.THREE,
    world,
    store: state.store,
    panelEl: el.panel,
    createClip(spec) {
      if (!state.createClipFn) throw new Error('clip player is not available');
      const p = state.createClipFn(el.panel, spec);
      state.clips.push(p);
      return p;
    },
    hud,
    registerMower(mower, opts = {}) {
      state.mowers.push(mower);
      if (opts && opts.labels) state.labelsOn = true;
      else if (state.labelsOn) { try { mower.showPartLabels(world, true); } catch (_) { /* ignore */ } }
      updateToolbar();
    },
    navigate: navigateTo,
    env: {
      isMobile: world.isMobile,
      get reducedMotion() { return reducedMotion(); },
    },
  };
}

function safeUpdate(t, dt) {
  if (!state.mounted || !state.mod) return;
  try {
    state.mod.update(t, dt);
  } catch (err) {
    if (!state.updateFailed) { state.updateFailed = true; console.error('[app] update() failed', err); }
  }
}

function resolveCase(cases, wanted) {
  return cases.find((c) => c.id === wanted) || cases[0];
}

function syncHash(subId, caseId) {
  const want = `#${subId}-${caseId}`;
  if (location.hash !== want) history.replaceState(null, '', want);
}

// Start (or switch to) a case of the mounted sub-part.
function startCase(caseId) {
  const mod = state.mod;
  const c = resolveCase(mod.cases, caseId);
  state.caseId = c.id;
  state.caseDef = c;
  state.duration = typeof c.duration === 'number' ? c.duration : null;
  state.loop = !!c.loop;
  state.t = 0;
  state.playing = state.duration !== null && !reducedMotion();
  // reduced motion: open non-looping cases on their end frame (t = 0 is often an empty scene)
  if (reducedMotion() && state.duration !== null && !c.loop) state.t = state.duration;
  state.updateFailed = false;

  hud.clear();
  destroyClips();
  el.panel.replaceChildren();
  setPanelVisible(state.mounted ? c.panel : 'none'); // nothing to show in the panel when the scene is not mounted

  el.caption.textContent = c.caption || '';
  markChip(c.id);
  el.progress.classList.toggle('is-off', state.duration === null);
  setProgress(0);

  if (state.mounted) {
    if (state.world) { state.world.follow(null); state.world.autoOrbit(null); }
    try { mod.setCase(c.id, { replay: false }); } catch (err) { console.error('[app] setCase failed', err); }
    safeUpdate(state.t, 0);
  }
  if (state.duration !== null) setProgress(Math.min(1, state.t / state.duration));
  updateToolbar();
  syncHash(state.sub.id, c.id);
}

async function switchSub(sub, wantedCase) {
  // 1. tear down the previous sub-part
  state.playing = false;
  if (state.mod && state.mounted) {
    try { if (typeof state.mod.unmount === 'function') state.mod.unmount(); } catch (err) { console.error('[app] unmount failed', err); }
  }
  state.mod = null;
  state.mounted = false;
  state.caseId = null;
  state.caseDef = null;
  clearScene();
  state.sub = sub;
  renderNav(sub);
  renderCases(null);
  el.caption.textContent = '';
  el.progress.classList.add('is-off');
  setPanelVisible('none');
  updateToolbar();

  // 2. load (the message appears only if loading is slow, to avoid flicker)
  const timer = setTimeout(() => { if (state.sub === sub && !state.mod) showMsg('loading'); }, 150);
  let mod = null;
  try {
    const override = window.__tasuanRegistryOverride && window.__tasuanRegistryOverride[sub.id];
    const ns = await (override || sub.load)();
    mod = ns && ns.default;
  } catch (_) {
    mod = null; // missing file or syntax error: placeholder below (the browser console shows the cause)
  }
  clearTimeout(timer);
  if (!mod || !Array.isArray(mod.cases) || mod.cases.length === 0 || typeof mod.setCase !== 'function') {
    showMsg('missing');
    return;
  }
  if (!state.store) { showMsg('missing'); return; } // modules need the store
  state.mod = mod;
  renderCases(mod.cases);

  // 3. mount
  if (!state.world) {
    showMsg('nogl');
    startCase(resolveCase(mod.cases, wantedCase).id); // caption + chips only (nothing mounted)
    return;
  }
  hideMsg();
  try {
    mod.mount(makeCtx());
    state.mounted = true;
  } catch (err) {
    console.error('[app] mount failed', err);
    try { if (typeof mod.unmount === 'function') mod.unmount(); } catch (_) { /* ignore */ }
    state.mod = null;
    clearScene();
    renderCases(null);
    showMsg('missing');
    return;
  }
  startCase(resolveCase(mod.cases, wantedCase).id);
}

// ---------------------------------------------------------------------------
// Router (#p1-1-a). Routes run strictly one after another; each reads the hash as it is when it runs,
// so quick successive navigation collapses to the latest target.
// ---------------------------------------------------------------------------
function parseHash() {
  const m = /^#?(p[12]-\d+)(?:-([a-z]))?$/.exec(location.hash);
  if (m && REGISTRY.some((r) => r.id === m[1])) return { subId: m[1], caseId: m[2] || null, valid: true };
  return { subId: DEFAULT_HASH.slice(0, 4), caseId: DEFAULT_HASH.slice(5), valid: false };
}

async function doRoute() {
  const { subId, caseId, valid } = parseHash();
  if (!valid) history.replaceState(null, '', '#' + DEFAULT_HASH);
  const sub = REGISTRY.find((r) => r.id === subId);
  if (state.sub === sub && state.mod) {
    const c = resolveCase(state.mod.cases, caseId);
    if (c.id !== state.caseId) startCase(c.id);
    else syncHash(sub.id, c.id);
    return;
  }
  await switchSub(sub, caseId);
}

function enqueueRoute() {
  state.queue = state.queue.then(doRoute).catch((err) => console.error('[app] route failed', err));
}

// ---------------------------------------------------------------------------
// Clock + render loop
// ---------------------------------------------------------------------------
function frame(now) {
  state.raf = 0;
  if (!state.active || !state.world) return;
  const dt = Math.min(0.1, Math.max(0, (now - state.last) / 1000));
  state.last = now;

  if (state.mounted && state.mod) {
    let udt = 0;
    if (state.duration === null) {
      state.t += dt;          // interactive case: time keeps running for idle effects
      udt = dt;
    } else if (state.playing) {
      state.t += dt;
      udt = dt;
      if (state.t >= state.duration) {
        if (state.loop) state.t -= state.duration;
        else { state.t = state.duration; state.playing = false; updateToolbar(); }
      }
    }
    safeUpdate(state.t, udt);
    if (state.duration !== null) setProgress(Math.min(1, state.t / state.duration));
  }

  try {
    state.world.render(dt);
  } catch (err) {
    if (!state.renderFailed) { state.renderFailed = true; console.error('[app] render failed', err); }
  }
  state.raf = requestAnimationFrame(frame);
}

function setActive() {
  const next = state.inView;
  if (next === state.active && (state.raf || !next)) return;
  state.active = next;
  if (next) {
    state.last = performance.now();
    if (!state.raf && state.world) state.raf = requestAnimationFrame(frame);
  } else if (state.raf) {
    cancelAnimationFrame(state.raf);
    state.raf = 0;
  }
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------
function setupTheme() {
  const fire = () => {
    window.dispatchEvent(new Event('themechange'));
    if (state.world) { try { state.world.setBackgroundFromTheme(); } catch (err) { console.error('[app] theme failed', err); } }
  };
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', fire);
  }
  new MutationObserver(fire).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  // static navigation first so the shell is usable even if everything below fails
  for (const b of el.parts.querySelectorAll('.ts-part')) {
    b.addEventListener('click', () => {
      const first = REGISTRY.find((r) => r.part === b.dataset.part);
      navigateTo(first.id);
    });
  }
  roving(el.parts, '.ts-part');
  roving(el.subtabs, '.ts-tab');
  window.addEventListener('hashchange', enqueueRoute);

  const [playerMod, storeMod] = await Promise.all([
    import('./clips/player.js').catch((err) => { console.error('[app] player failed to load', err); return null; }),
    import('./core/store.js').catch((err) => { console.error('[app] store failed to load', err); return null; }),
  ]);
  state.createClipFn = playerMod ? playerMod.createClip : null;
  state.icons = playerMod ? playerMod.ICONS : {};
  state.store = storeMod;

  el.loading.setAttribute('role', 'status');
  buildChrome();

  try {
    const worldMod = await import('./core/world.js');
    state.world = await worldMod.createWorld(el.viewport);
    hideMsg();
  } catch (err) {
    console.warn('[app] 3D world unavailable', err);
    state.world = null;
    el.viewport.classList.add('ts-viewport--nogl');
    showMsg('nogl');
  }

  setupTheme();

  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      for (const e of entries) state.inView = e.isIntersecting;
      setActive();
    }, { threshold: 0 }).observe(el.viewport);
  }
  // Not used for gating (browsers already stop rAF in hidden documents); only reset the clock so dt does not jump.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) state.last = performance.now();
  });
  // Self-check so a missed IntersectionObserver callback can never freeze the scene.
  const recheck = () => {
    const r = el.viewport.getBoundingClientRect();
    state.inView = r.bottom > 0 && r.top < (window.innerHeight || document.documentElement.clientHeight) && r.width > 0;
    setActive();
  };
  ['pointerdown', 'keydown', 'focus', 'resize', 'scroll'].forEach((ev) => window.addEventListener(ev, recheck, { passive: true }));
  window.addEventListener('hashchange', recheck);

  if (state.world) {
    state.last = performance.now();
    state.raf = requestAnimationFrame(frame);
  }

  window.__tasuan = {
    state, hud, registry: REGISTRY,
    get world() { return state.world; },
    get store() { return state.store; },
  };

  if (!parseHash().valid) history.replaceState(null, '', '#' + DEFAULT_HASH);
  enqueueRoute();
  recheck();
}

boot();
