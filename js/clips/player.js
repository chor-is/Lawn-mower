// player.js: 2D clip player (ARCHITECTURE 6.10).
// createClip(container, spec) mounts a titled canvas with play / pause / replay / scrub controls.
// `spec.draw(ctx, t, w, h, col)` must be a pure function of t.
//
// NOTE: extra export ICONS (inline SVG strings) is shared with app.js for the toolbar.

import { colors } from './draw2d.js';

const svg = (inner) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;

export const ICONS = {
  play: svg('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'),
  pause: svg('<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/>'),
  replay: svg('<path d="M3.5 12a8.5 8.5 0 1 0 2.7-6.2"/><path d="M3.5 4v5h5"/>'),
  camera: svg('<path d="M4 8h3l1.6-2.2h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.4"/>'),
  tag: svg('<path d="M3.5 12.4V4.5a1 1 0 0 1 1-1h7.9a1 1 0 0 1 .7.3l7.6 7.6a1 1 0 0 1 0 1.4l-7.9 7.9a1 1 0 0 1-1.4 0l-7.6-7.6a1 1 0 0 1-.3-.7z"/><circle cx="8.2" cy="8.2" r="1.4" fill="currentColor"/>'),
};

const reducedMotionQuery = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createClip(container, spec) {
  const duration = spec.duration;
  const aspect = spec.aspect || 16 / 10;
  const loop = !!spec.loop;
  const reduced = reducedMotionQuery();
  const autoplay = spec.autoplay !== false && !reduced;

  // ---- DOM ----
  const el = document.createElement('figure');
  el.className = 'clip';

  let titleEl = null;
  if (spec.title) {
    titleEl = document.createElement('figcaption');
    titleEl.className = 'clip-title';
    titleEl.textContent = spec.title;
    el.appendChild(titleEl);
  }

  const wrap = document.createElement('div');
  wrap.className = 'clip-canvas';
  wrap.style.aspectRatio = String(aspect);
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  if (spec.title) canvas.setAttribute('aria-label', spec.title);
  wrap.appendChild(canvas);
  el.appendChild(wrap);

  const controls = document.createElement('div');
  controls.className = 'clip-controls';
  const btnPlay = document.createElement('button');
  btnPlay.type = 'button';
  btnPlay.className = 'clip-btn';
  const btnReplay = document.createElement('button');
  btnReplay.type = 'button';
  btnReplay.className = 'clip-btn';
  btnReplay.setAttribute('aria-label', 'เล่นซ้ำ');
  btnReplay.title = 'เล่นซ้ำ';
  btnReplay.innerHTML = ICONS.replay;
  const range = document.createElement('input');
  range.type = 'range';
  range.className = 'clip-range';
  range.min = '0';
  range.max = '1000';
  range.step = '1';
  range.value = '0';
  range.setAttribute('aria-label', 'เลื่อนเวลา');
  const timeEl = document.createElement('span');
  timeEl.className = 'clip-time';
  controls.append(btnPlay, btnReplay, range, timeEl);
  el.appendChild(controls);
  container.appendChild(el);

  // ---- state ----
  const ctx = canvas.getContext('2d');
  let w = 0, h = 0, dpr = 1;
  let t = (reduced && spec.posterAtEnd) ? duration : 0;
  let playing = false;
  let visible = true;          // IntersectionObserver
  let scrubbing = false;
  let raf = 0;
  let last = 0;
  let destroyed = false;

  function fmt(x) { return (Math.round(x * 10) / 10).toFixed(1); }

  function updateUI() {
    const label = playing ? 'หยุดชั่วคราว' : 'เล่น';
    btnPlay.innerHTML = playing ? ICONS.pause : ICONS.play;
    btnPlay.setAttribute('aria-label', label);
    btnPlay.title = label;
    if (!scrubbing) range.value = String(Math.round((t / duration) * 1000));
    timeEl.textContent = `${fmt(t)} / ${fmt(duration)} วิ`;
  }

  function draw() {
    if (destroyed || !w || !h) return;
    const col = colors();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = col.surface;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    try {
      spec.draw(ctx, t, w, h, col);
    } catch (err) {
      console.error('[clip] draw failed', err);
    }
    ctx.restore();
  }

  function resize() {
    const r = wrap.getBoundingClientRect();
    const nw = Math.round(r.width);
    const nh = Math.round(r.height);
    if (!nw || !nh) return;
    const ndpr = Math.min(window.devicePixelRatio || 1, 2);
    if (nw === w && nh === h && ndpr === dpr) return;
    w = nw; h = nh; dpr = ndpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    draw();
  }

  function canRun() { return !destroyed && visible; }

  // Re-check the element rect so a missed IntersectionObserver callback cannot keep the clip frozen.
  function recheckVisible() {
    if (visible) return;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.bottom > 0 && r.top < (window.innerHeight || document.documentElement.clientHeight)) visible = true;
  }

  function stopLoop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function startLoop() {
    if (raf || !playing || !canRun()) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function tick(now) {
    raf = 0;
    if (!playing || !canRun()) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    t += dt;
    if (t >= duration) {
      if (loop) t -= duration;
      else { t = duration; playing = false; }
    }
    draw();
    updateUI();
    if (playing) raf = requestAnimationFrame(tick);
  }

  // ---- API ----
  function play() {
    if (destroyed) return;
    if (t >= duration) t = 0;
    playing = true;
    recheckVisible();
    updateUI();
    draw();
    startLoop();
  }
  function pause() {
    playing = false;
    stopLoop();
    updateUI();
  }
  function seek(x) {
    t = Math.max(0, Math.min(duration, x));
    draw();
    updateUI();
  }
  function replay() {
    t = 0;
    play();
  }
  const isPlaying = () => playing;

  // ---- events ----
  const onPlayClick = () => (playing ? pause() : play());
  const onReplayClick = () => replay();
  const onRangeInput = () => seek((Number(range.value) / 1000) * duration);
  const onRangeDown = () => { scrubbing = true; };
  const onRangeUp = () => { scrubbing = false; updateUI(); };
  btnPlay.addEventListener('click', onPlayClick);
  btnReplay.addEventListener('click', onReplayClick);
  range.addEventListener('input', onRangeInput);
  range.addEventListener('pointerdown', onRangeDown);
  range.addEventListener('pointerup', onRangeUp);
  range.addEventListener('pointercancel', onRangeUp);
  range.addEventListener('blur', onRangeUp);

  const ro = new ResizeObserver(() => resize());
  ro.observe(wrap);

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) visible = e.isIntersecting;
    if (visible) { draw(); startLoop(); } else stopLoop();
  }, { threshold: 0 });
  io.observe(el);

  // Not used for gating (browsers stop rAF in hidden documents); only reset the clock so dt does not jump.
  const onVis = () => { if (!document.hidden) last = performance.now(); };
  document.addEventListener('visibilitychange', onVis);

  const onTheme = () => { colors(true); draw(); };
  window.addEventListener('themechange', onTheme);

  // first draw after fonts are ready (Thai text must not be measured with the fallback font)
  const fontsPromise = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
  fontsPromise.then(() => { if (!destroyed) { resize(); draw(); } });

  updateUI();
  resize();
  if (autoplay) play();

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    playing = false;
    stopLoop();
    ro.disconnect();
    io.disconnect();
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('themechange', onTheme);
    btnPlay.removeEventListener('click', onPlayClick);
    btnReplay.removeEventListener('click', onReplayClick);
    range.removeEventListener('input', onRangeInput);
    range.removeEventListener('pointerdown', onRangeDown);
    range.removeEventListener('pointerup', onRangeUp);
    range.removeEventListener('pointercancel', onRangeUp);
    range.removeEventListener('blur', onRangeUp);
    el.remove();
  }

  return { el, play, pause, replay, seek, isPlaying, destroy };
}
