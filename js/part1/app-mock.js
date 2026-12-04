// app-mock.js (T2): the ESP32 setup-app phone mock used by p1-2-b, p1-3-a, p1-3-b, p1-4-a (PLAN section 5),
// plus the shared legend used by p1-5.
//
// createAppMock(panelEl, { store, tab, onNavigate, onSelect }) -> { setTab(tab), select(detId, { silent }), destroy() }
//   tab: 'verify' | 'zones-ring' | 'zones-draw' | 'spacing' | 'map'
//   onNavigate(hashId): bottom-tab clicks (site navigation); onSelect(detId): the user tapped a circle in the mock.
// createLegend(panelEl, map) -> { destroy() }
//
// NOTES:
// - Every edit goes through the store; the mock subscribes and re-renders from store.getMap().
// - Tap targets: invisible hit circles are 16 px radius (32 px diameter) on screen. Neighbouring trees are >= 44 px
//   apart on a phone, so a 32 px radius would make them overlap.
// - Drawing zones works with pointer/touch only (no keyboard placement); toggling detections is keyboard accessible.

import { DEFAULTS, isConfirmedTree, confirmedTrees, zoneToWorld, zoneThai, kindThai, worldToGrid, ringMax } from '../core/orchard-data.js';
import { detectionState, countDetections, mowableArea } from './p1-common.js';

const TABS = [
  { key: 'verify', label: 'ตรวจต้นไม้', hash: 'p1-2-b' },
  { key: 'zones', label: 'เขตแดง', hash: 'p1-3-a' },
  { key: 'spacing', label: 'ระยะปลูก', hash: 'p1-4-a' },
  { key: 'map', label: 'แผนที่', hash: 'p1-5-a' },
];

const TXT = {
  status: 'TaSuan-Setup · 192.168.4.1',
  top: 'ตาสวน · ตั้งค่า',
  saved: 'บันทึกในเครื่องนี้แล้ว',
  note: 'หน้าจอนี้เป็นตัวอย่าง แอปจริงเปิดจาก ESP32 ผ่าน Wi-Fi ของรถ',
};

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};

const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);

// ---------------------------------------------------------------------------
// SVG top view of the store map
// ---------------------------------------------------------------------------
function viewBoxOf(map) {
  const f = map.field;
  const x0 = -5.5;
  const z0 = -5.5;
  return { x: x0, z: z0, w: f.xMax + 2.5 - x0, h: f.zMax + 2.5 - z0 };
}

function svgMap(map, { unit, detections = false, selId = null, lanes = false, interactive = false }) {
  const f = map.field;
  const vb = viewBoxOf(map);
  const fs = 13 / unit;
  const sw = (px) => (px / unit).toFixed(3);
  const out = [];
  out.push(`<svg class="mock-svg" viewBox="${vb.x} ${vb.z} ${vb.w} ${vb.h}" role="img" aria-label="แผนที่สวนมุมบน" preserveAspectRatio="xMidYMid meet">`);

  if (lanes) {
    const half = DEFAULTS.mowerHalfWidth;
    const R = map.ringRadius + half;
    const zr = (r) => map.fieldOffset + map.spacing / 2 + r * map.spacing;
    const raw = [[f.zMin + half, zr(0) - R]];
    for (let k = 1; k < map.rows; k++) raw.push([zr(k - 1) + R, zr(k) - R]);
    raw.push([zr(map.rows - 1) + R, f.zMax - half]);
    for (const [lo, hi] of raw) {
      if (hi >= lo) out.push(`<rect class="mock-lane" x="${f.xMin}" y="${lo}" width="${f.xMax - f.xMin}" height="${Math.max(0.05, hi - lo)}"/>`);
    }
  }

  out.push(`<rect class="mock-field" x="${f.xMin}" y="${f.zMin}" width="${f.xMax - f.xMin}" height="${f.zMax - f.zMin}" stroke-width="${sw(1.5)}" stroke-dasharray="${sw(6)} ${sw(4)}"/>`);
  for (const t of map.trees.filter((q) => q.row === 0)) out.push(`<line class="mock-grid" x1="${t.x}" y1="${f.zMin}" x2="${t.x}" y2="${f.zMax}" stroke-width="${sw(1.2)}"/>`);
  for (const t of map.trees.filter((q) => q.col === 0)) out.push(`<line class="mock-grid" x1="${f.xMin}" y1="${t.z}" x2="${f.xMax}" y2="${t.z}" stroke-width="${sw(1.2)}"/>`);

  // zones
  for (const z of map.zones) {
    const zw = zoneToWorld(map, z);
    const dash = `${sw(5)} ${sw(4)}`;
    if (zw.shape === 'circle') {
      out.push(`<circle class="mock-zone mock-zone--${zw.type}" cx="${zw.x}" cy="${zw.z}" r="${zw.r}"/>`);
      out.push(`<circle class="mock-zone-line" cx="${zw.x}" cy="${zw.z}" r="${zw.r}" stroke-width="${sw(2)}" stroke-dasharray="${dash}"/>`);
      out.push(`<text class="mock-label" x="${zw.x}" y="${zw.z - zw.r - fs * 0.3}" font-size="${fs}" stroke-width="${sw(3)}" text-anchor="middle">${zoneThai(zw.type)}</text>`);
    } else {
      out.push(`<rect class="mock-zone mock-zone--${zw.type}" x="${zw.x0}" y="${zw.z0}" width="${zw.x1 - zw.x0}" height="${zw.z1 - zw.z0}"/>`);
      out.push(`<rect class="mock-zone-line" x="${zw.x0}" y="${zw.z0}" width="${zw.x1 - zw.x0}" height="${zw.z1 - zw.z0}" stroke-width="${sw(2)}" stroke-dasharray="${dash}"/>`);
      out.push(`<text class="mock-label" x="${(zw.x0 + zw.x1) / 2}" y="${zw.z0 - fs * 0.3}" font-size="${fs}" stroke-width="${sw(3)}" text-anchor="middle">${zoneThai(zw.type)}</text>`);
    }
  }

  // rings around confirmed trees
  for (const c of confirmedTrees(map)) {
    out.push(`<circle class="mock-ring" cx="${c.x}" cy="${c.z}" r="${map.ringRadius}" stroke-width="${sw(1.5)}"/>`);
  }

  // detections (verify) or plain trees
  const rv = Math.max(1.3, 7.5 / unit);
  if (detections) {
    for (const d of map.detections) {
      const st = detectionState(d);
      out.push(`<g class="mock-det mock-det--${st}">`);
      if (selId === d.id) {
        out.push(`<circle class="mock-sel" cx="${d.x}" cy="${d.z}" r="${rv + 5 / unit}" stroke-width="${sw(3)}"/>`);
      }
      out.push(`<circle class="mock-det__disc" cx="${d.x}" cy="${d.z}" r="${rv}" stroke-width="${sw(1.5)}"/>`);
      if (st === 'tree') out.push(`<circle class="mock-det__trunk" cx="${d.x}" cy="${d.z}" r="${rv * 0.35}"/>`);
      else if (st === 'nottree') {
        const k = rv * 0.5;
        out.push(`<path class="mock-det__x" d="M${d.x - k} ${d.z - k} L${d.x + k} ${d.z + k} M${d.x - k} ${d.z + k} L${d.x + k} ${d.z - k}" stroke-width="${sw(2.2)}"/>`);
      } else {
        out.push(`<text class="mock-det__q" x="${d.x}" y="${d.z}" font-size="${rv * 1.5}" text-anchor="middle" dominant-baseline="central">?</text>`);
      }
      out.push('</g>');
    }
  } else {
    for (const c of confirmedTrees(map)) {
      out.push(`<g class="mock-det mock-det--tree"><circle class="mock-det__disc" cx="${c.x}" cy="${c.z}" r="${rv}" stroke-width="${sw(1.5)}"/><circle class="mock-det__trunk" cx="${c.x}" cy="${c.z}" r="${rv * 0.35}"/></g>`);
    }
  }

  // anchors and checkpoint
  for (const a of map.anchors) {
    out.push(`<circle class="mock-anchor" cx="${a.x}" cy="${a.z}" r="${Math.max(0.9, 6 / unit)}" stroke-width="${sw(2)}"/>`);
    out.push(`<text class="mock-label mock-label--uwb" x="${a.x}" y="${a.z - 1.3}" font-size="${fs}" stroke-width="${sw(3)}" text-anchor="middle">${a.id}</text>`);
  }
  const cp = map.checkpoint;
  out.push(`<circle class="mock-cp" cx="${cp.x}" cy="${cp.z}" r="${Math.max(1.1, 8 / unit)}" stroke-width="${sw(2.5)}"/>`);
  out.push(`<circle class="mock-cp__dot" cx="${cp.x}" cy="${cp.z}" r="${Math.max(0.45, 3 / unit)}"/>`);
  out.push(`<text class="mock-label" x="${cp.x + 1.8}" y="${cp.z + 3.2}" font-size="${fs}" stroke-width="${sw(3)}">จุดเริ่ม</text>`);

  // hit circles last (on top): 16 px radius on screen
  if (interactive && detections) {
    const hr = 16 / unit;
    for (const d of map.detections) {
      const label = `${d.treeId || d.id} ${kindThai(d.kind)}`;
      out.push(`<circle class="mock-hit" data-det="${d.id}" cx="${d.x}" cy="${d.z}" r="${hr}" tabindex="0" role="button" aria-label="${label}"/>`);
    }
  }
  out.push('</svg>');
  return out.join('');
}

// Shared holder that keeps an SVG map rendered at the right text scale.
function makeMapView(getOpts) {
  const host = el('div', 'mock-map');
  let map = null;
  let lastW = 0;
  const render = (m) => {
    if (m) map = m;
    if (!map) return;
    const wpx = host.clientWidth || 300;
    const vb = viewBoxOf(map);
    lastW = wpx;
    host.innerHTML = svgMap(map, { unit: wpx / vb.w, ...getOpts() });
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (!host.clientWidth || Math.abs(host.clientWidth - lastW) < 2) return;
    render();
  }) : null;
  if (ro) ro.observe(host);
  return {
    host,
    render,
    svg: () => host.querySelector('svg'),
    destroy() { if (ro) ro.disconnect(); },
  };
}

// ---------------------------------------------------------------------------
// App mock
// ---------------------------------------------------------------------------
export function createAppMock(panelEl, { store, tab = 'verify', onNavigate = () => {}, onSelect = () => {} } = {}) {
  const root = el('div', 'mock');
  const phone = el('div', 'mock-phone');
  const status = el('div', 'mock-status', TXT.status);
  const top = el('div', 'mock-topbar', TXT.top);
  const body = el('div', 'mock-body');
  const saved = el('div', 'mock-saved');
  saved.setAttribute('role', 'status');
  const tabbar = el('nav', 'mock-tabs');
  tabbar.setAttribute('aria-label', 'เมนูแอป');
  const note = el('p', 'mock-note', TXT.note);
  phone.append(status, top, body, saved, tabbar);
  root.append(phone, note);
  panelEl.appendChild(root);

  const state = { tab, selId: null, tool: 'pond', msg: '' };
  let view = null; // { refresh(map, change), destroy() } of the current tab body
  let savedTimer = 0;
  let destroyed = false;

  // bottom tab bar
  const tabButtons = new Map();
  for (const t of TABS) {
    const b = el('button', 'mock-tab', t.label);
    b.type = 'button';
    b.addEventListener('click', () => { if (activeKey() !== t.key) onNavigate(t.hash); });
    tabbar.appendChild(b);
    tabButtons.set(t.key, b);
  }
  const activeKey = () => (state.tab.startsWith('zones') ? 'zones' : state.tab);
  function markTabs() {
    for (const [k, b] of tabButtons) {
      b.setAttribute('aria-current', String(k === activeKey()));
      b.classList.toggle('is-active', k === activeKey());
    }
  }

  function flashSaved() {
    if (typeof store.isPersisted === 'function' && !store.isPersisted()) return;
    saved.textContent = TXT.saved;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { if (!destroyed) saved.textContent = ''; }, 2600);
  }

  // ---- tab bodies ----
  function buildVerify() {
    const counters = el('p', 'mock-counters');
    counters.setAttribute('aria-live', 'polite');
    const mv = makeMapView(() => ({ detections: true, selId: state.selId, interactive: true }));
    const detail = el('p', 'mock-detail');
    const reset = el('button', 'mock-btn', 'คืนค่าเริ่มต้น');
    reset.type = 'button';
    body.append(counters, mv.host, detail, el('div', 'mock-row'));
    body.lastChild.appendChild(reset);

    const toggle = (id) => {
      const d = store.getMap().detections.find((x) => x.id === id);
      if (!d) return;
      state.selId = id;
      store.setDetectionLabel(id, !isConfirmedTree(d));
      onSelect(id);
    };
    mv.host.addEventListener('click', (e) => {
      const h = e.target.closest && e.target.closest('[data-det]');
      if (h) toggle(h.dataset.det);
    });
    mv.host.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const h = e.target.closest && e.target.closest('[data-det]');
      if (h) { e.preventDefault(); toggle(h.dataset.det); }
    });
    reset.addEventListener('click', () => { store.resetLabels(); });

    const refresh = (map) => {
      const c = countDetections(map);
      counters.textContent = `ต้นไม้ ${c.a} · ไม่ใช่ต้นไม้ ${c.b} · รอตรวจ ${c.c}`;
      const focusId = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.det : null;
      mv.render(map);
      if (focusId) { const n = mv.host.querySelector(`[data-det="${focusId}"]`); if (n) n.focus({ preventScroll: true }); }
      const d = state.selId ? map.detections.find((x) => x.id === state.selId) : null;
      if (d) {
        detail.innerHTML = `${d.treeId || d.id} · ความมั่นใจ ${Math.round(d.confidence * 100)}% (ตัวอย่าง) ·${kindThai(d.kind)}<span class="mock-detail__now">ตอนนี้นับเป็น: ${isConfirmedTree(d) ? 'ต้นไม้' : 'ไม่ใช่ต้นไม้'}</span>`;
      } else {
        detail.textContent = 'แตะวงบนแผนที่เพื่อสลับว่าเป็นต้นไม้หรือไม่';
      }
    };
    return { refresh, destroy: () => mv.destroy() };
  }

  function buildZonesRing() {
    const mv = makeMapView(() => ({}));
    const row = el('div', 'mock-slider');
    const lab = el('label', 'mock-slider__label', 'รัศมีวงรอบต้น');
    const out = el('output', 'mock-slider__value');
    const input = document.createElement('input');
    input.type = 'range';
    input.className = 'mock-range';
    input.id = 'mock-ring-range';
    lab.htmlFor = input.id;
    input.step = '0.1';
    input.min = String(DEFAULTS.ringMin);
    const reset = el('button', 'mock-btn', 'ค่าเริ่มต้น 1.5 ม.');
    reset.type = 'button';
    const head = el('div', 'mock-slider__head');
    head.append(lab, out);
    row.append(head, input);
    body.append(mv.host, row, el('div', 'mock-row'));
    body.lastChild.appendChild(reset);
    input.addEventListener('input', () => store.setRingRadius(Number(input.value)));
    reset.addEventListener('click', () => store.setRingRadius(DEFAULTS.ringRadius));
    const refresh = (map) => {
      input.max = String(ringMax(map.spacing));
      if (Number(input.value) !== map.ringRadius) input.value = String(map.ringRadius);
      out.textContent = `${f1(map.ringRadius)} ม.`;
      input.setAttribute('aria-valuetext', `${f1(map.ringRadius)} ม.`);
      mv.render(map);
    };
    return { refresh, destroy: () => mv.destroy() };
  }

  function buildZonesDraw() {
    const mv = makeMapView(() => ({}));
    const tools = el('div', 'mock-tools');
    tools.setAttribute('role', 'group');
    tools.setAttribute('aria-label', 'เครื่องมือวาดเขต');
    const defs = [['pond', 'บ่อน้ำ'], ['hole', 'หลุม'], ['ditch', 'คูน้ำ'], ['delete', 'ลบ']];
    const btns = new Map();
    for (const [k, label] of defs) {
      const b = el('button', 'mock-tool', label);
      b.type = 'button';
      b.addEventListener('click', () => { state.tool = k; state.msg = ''; markTools(); showMsg(); });
      tools.appendChild(b);
      btns.set(k, b);
    }
    const markTools = () => { for (const [k, b] of btns) b.setAttribute('aria-pressed', String(k === state.tool)); };
    const msg = el('p', 'mock-msg');
    msg.setAttribute('role', 'status');
    const showMsg = () => { msg.textContent = state.msg; msg.hidden = !state.msg; };
    const reset = el('button', 'mock-btn', 'คืนค่าเริ่มต้น');
    reset.type = 'button';
    const row = el('div', 'mock-row');
    row.appendChild(reset);
    body.append(tools, mv.host, msg, row);
    markTools();
    showMsg();

    reset.addEventListener('click', () => { state.msg = ''; showMsg(); store.resetZones(); });

    mv.host.addEventListener('click', (e) => {
      const svg = mv.svg();
      if (!svg) return;
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const w = pt.matrixTransform(ctm.inverse());
      const map = store.getMap();
      const f = map.field;
      if (state.tool === 'delete') {
        let best = null;
        let bd = 1.2;
        for (const z of map.zones) {
          const zw = zoneToWorld(map, z);
          let d;
          if (zw.shape === 'circle') d = Math.max(0, Math.hypot(w.x - zw.x, w.y - zw.z) - zw.r);
          else d = Math.hypot(Math.max(zw.x0 - w.x, 0, w.x - zw.x1), Math.max(zw.z0 - w.y, 0, w.y - zw.z1));
          if (d < bd) { bd = d; best = z; }
        }
        if (best) { state.msg = ''; showMsg(); store.removeZone(best.id); }
        return;
      }
      if (w.x < f.xMin || w.x > f.xMax || w.y < f.zMin || w.y > f.zMax) {
        // outside the field: only the start point and the beacons are there; tapping near them explains why nothing is placed
        const near = [map.checkpoint, ...map.anchors].some((p) => Math.hypot(w.x - p.x, w.y - p.z) <= 2.5);
        if (near) { state.msg = 'วางทับจุดเริ่มหรือบีคอนไม่ได้'; showMsg(); }
        return;
      }
      const x = Math.round(w.x * 2) / 2;
      const z = Math.round(w.y * 2) / 2;
      const g = worldToGrid(map, x, z);
      const spec = state.tool === 'pond' ? { type: 'pond', shape: 'circle', r: 1.2 }
        : state.tool === 'hole' ? { type: 'hole', shape: 'circle', r: 0.6 }
          : { type: 'ditch', shape: 'rect', w: 10, h: 1.5 };
      const id = store.addZone({ ...spec, gx: g.gx, gz: g.gz });
      state.msg = id ? '' : 'วางทับจุดเริ่มหรือบีคอนไม่ได้';
      showMsg();
    });
    const refresh = (map) => mv.render(map);
    return { refresh, destroy: () => mv.destroy() };
  }

  function buildSpacing() {
    const mv = makeMapView(() => ({}));
    const row = el('div', 'mock-stepper');
    const minus = el('button', 'mock-step', '−');
    minus.type = 'button';
    minus.setAttribute('aria-label', 'ลดระยะปลูก');
    const plus = el('button', 'mock-step', '+');
    plus.type = 'button';
    plus.setAttribute('aria-label', 'เพิ่มระยะปลูก');
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'mock-number';
    input.min = String(DEFAULTS.spacingMin);
    input.max = String(DEFAULTS.spacingMax);
    input.step = String(DEFAULTS.spacingStep);
    input.inputMode = 'decimal';
    input.setAttribute('aria-label', 'ระยะปลูก (เมตร)');
    const unit = el('span', 'mock-unit', 'เมตร');
    row.append(minus, input, plus, unit);
    const info = el('p', 'mock-info');
    body.append(row, info, mv.host);
    const set = (v) => { if (Number.isFinite(v)) store.setSpacing(v); refresh(store.getMap()); };
    minus.addEventListener('click', () => set(store.getMap().spacing - DEFAULTS.spacingStep));
    plus.addEventListener('click', () => set(store.getMap().spacing + DEFAULTS.spacingStep));
    input.addEventListener('change', () => set(Number(input.value)));
    const refresh = (map) => {
      if (document.activeElement !== input) input.value = f1(map.spacing);
      minus.disabled = map.spacing <= DEFAULTS.spacingMin;
      plus.disabled = map.spacing >= DEFAULTS.spacingMax;
      info.textContent = `ผังตัวอย่าง ${map.rows} แถว × ${map.cols} ต้น`;
      mv.render(map);
    };
    return { refresh, destroy: () => mv.destroy() };
  }

  function buildMap() {
    const mv = makeMapView(() => ({ lanes: true }));
    const info = el('p', 'mock-info');
    body.append(mv.host, info);
    const refresh = (map) => {
      info.textContent = `ต้นไม้ที่ยืนยัน ${confirmedTrees(map).length} ต้น · เขตแดง ${map.zones.length} จุด`;
      mv.render(map);
    };
    return { refresh, destroy: () => mv.destroy() };
  }

  function build(t) {
    if (t === 'verify') return buildVerify();
    if (t === 'zones-ring') return buildZonesRing();
    if (t === 'zones-draw') return buildZonesDraw();
    if (t === 'spacing') return buildSpacing();
    return buildMap();
  }

  function setTab(t) {
    if (destroyed) return;
    if (view) view.destroy();
    body.replaceChildren();
    state.tab = t;
    state.msg = '';
    markTabs();
    view = build(t);
    view.refresh(store.getMap());
  }

  const unsub = store.subscribe((map, change) => {
    if (destroyed || !view) return;
    view.refresh(map, change);
    flashSaved();
  });

  setTab(tab);

  return {
    setTab,
    select(id, { silent = true } = {}) {
      state.selId = id;
      if (view) view.refresh(store.getMap());
      if (!silent) onSelect(id);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimeout(savedTimer);
      unsub();
      if (view) view.destroy();
      root.remove();
    },
  };
}

// ---------------------------------------------------------------------------
// Legend + summary (p1-5). `map` should be the same map the 3D / 2D map shows.
// ---------------------------------------------------------------------------
// `rawMap` (optional): the store map before resolving; used for the "unreviewed labels were auto-resolved" note (P1-6).
export function createLegend(panelEl, map, rawMap) {
  const wrap = el('div', 'p1-legend');
  const items = [
    ['p1-sw p1-sw--tree', 'ต้นไม้ที่ยืนยันแล้ว'],
    ['p1-sw p1-sw--ring', 'วงห้ามเข้ารอบต้น'],
    ['p1-sw p1-sw--zone', 'เขตแดง (บ่อน้ำ คูน้ำ หลุม)'],
    ['p1-sw p1-sw--lane', 'ช่องที่รถตัดได้'],
    ['p1-sw p1-sw--cp', 'จุดเริ่ม'],
    ['p1-sw p1-sw--uwb', 'บีคอน UWB'],
    ['p1-sw p1-sw--grid', 'ตารางแถว-ต้น'],
  ];
  const ul = el('ul', 'p1-legend__list');
  for (const [cls, label] of items) {
    const li = el('li', 'p1-legend__item');
    li.append(el('span', cls), el('span', '', label));
    ul.appendChild(li);
  }
  const area = Math.round(mowableArea(map) / 10) * 10;
  const sum = el('ul', 'p1-summary');
  const rows = [
    `ต้นไม้ที่ยืนยัน ${confirmedTrees(map).length} ต้น`,
    `เขตแดง ${map.zones.length} จุด`,
    `วงรอบต้น ${f1(map.ringRadius)} ม.`,
    `ระยะปลูก ${f1(map.spacing)} ม.`,
    `พื้นที่ที่รถตัดได้ประมาณ ${area.toLocaleString('en-US')} ตร.ม.`,
  ];
  for (const r of rows) sum.appendChild(el('li', '', r));
  wrap.append(sum, ul);
  const src = rawMap || map;
  const nAuto = src.detections.filter((d) => (d.userIsTree === null || d.userIsTree === undefined) && (d.treeId !== null) !== d.autoIsTree).length;
  if (nAuto > 0) {
    wrap.appendChild(el('p', 'p1-legend__note', `มี ${nAuto} จุดที่ยังไม่ได้ตรวจในแอป ภาพนี้แสดงเหมือนตรวจถูกแล้ว ในสวนจริงต้องตรวจเองที่หน้า "ยืนยันต้นไม้"`));
  }
  panelEl.appendChild(wrap);
  return { destroy() { wrap.remove(); } };
}
