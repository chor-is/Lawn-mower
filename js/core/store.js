// store.js: map state, persistence and subscriptions (ARCHITECTURE 6.4).
//
// NOTE: persisted under localStorage key 'tasuan-map-v1' as a compact edit record
// { v:1, spacing, ringRadius, labels:{detId:bool}, zones:[...] } and replayed onto generateMap() on load,
// so a stale or hand-edited record can never produce an inconsistent map. Anything invalid -> defaults.
// The map object is replaced (never mutated) on every change, so identity comparison detects changes.
// Extra export: isPersisted() = whether the last save reached localStorage.

import { DEFAULTS, generateMap, respace, ringMax, zoneToWorld } from './orchard-data.js';

const KEY = 'tasuan-map-v1';
const CLEAR_DISTANCE = 1.5; // zones may not cover the checkpoint / an anchor within this distance (m)

let map = null;
let persisted = false;
const listeners = new Set();

// ---------- persistence ----------

function storageGet() {
  try { return window.localStorage.getItem(KEY); } catch (_) { return null; }
}
function storageSet(value) {
  try { window.localStorage.setItem(KEY, value); return true; } catch (_) { return false; }
}

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

function validZone(z) {
  if (!z || typeof z.id !== 'string' || !['hole', 'pond', 'ditch'].includes(z.type)) return false;
  if (!isNum(z.gx) || !isNum(z.gz)) return false;
  if (z.shape === 'circle') return isNum(z.r) && z.r > 0;
  if (z.shape === 'rect') return isNum(z.w) && z.w > 0 && isNum(z.h) && z.h > 0;
  return false;
}

function load() {
  const raw = storageGet();
  if (!raw) return generateMap();
  try {
    const rec = JSON.parse(raw);
    if (!rec || rec.v !== 1) return generateMap();
    const spacing = isNum(rec.spacing) ? clampSpacing(rec.spacing) : DEFAULTS.spacing;
    const ring = isNum(rec.ringRadius) ? clampRing(rec.ringRadius, spacing) : DEFAULTS.ringRadius;
    let m = generateMap({ spacing, ringRadius: ring });
    const labels = rec.labels && typeof rec.labels === 'object' ? rec.labels : {};
    const ids = new Set(m.detections.map((d) => d.id));
    m = {
      ...m,
      detections: m.detections.map((d) => (ids.has(d.id) && typeof labels[d.id] === 'boolean' ? { ...d, userIsTree: labels[d.id] } : d)),
    };
    if (Array.isArray(rec.zones)) {
      const zones = rec.zones.filter(validZone);
      if (zones.length === rec.zones.length) m = { ...m, zones };
    }
    return m;
  } catch (_) {
    return generateMap();
  }
}

function save() {
  const labels = {};
  for (const d of map.detections) if (d.userIsTree === true || d.userIsTree === false) labels[d.id] = d.userIsTree;
  persisted = storageSet(JSON.stringify({
    v: 1, spacing: map.spacing, ringRadius: map.ringRadius, labels, zones: map.zones,
  }));
}

function emit(change) {
  save();
  for (const fn of Array.from(listeners)) {
    try { fn(map, change); } catch (err) { console.error('[store] subscriber failed', err); }
  }
}

// ---------- helpers ----------

function clampSpacing(s) {
  const step = DEFAULTS.spacingStep;
  const v = Math.round(s / step) * step;
  return Math.min(DEFAULTS.spacingMax, Math.max(DEFAULTS.spacingMin, v));
}
function clampRing(r, spacing) {
  const v = Math.round(r * 10) / 10;
  return Math.min(ringMax(spacing), Math.max(DEFAULTS.ringMin, v));
}

function ensure() {
  if (!map) map = load();
  return map;
}

// Distance from point (px, pz) to the zone shape (0 when inside).
function distanceToZone(zw, px, pz) {
  if (zw.shape === 'circle') return Math.max(0, Math.hypot(px - zw.x, pz - zw.z) - zw.r);
  const dx = Math.max(zw.x0 - px, 0, px - zw.x1);
  const dz = Math.max(zw.z0 - pz, 0, pz - zw.z1);
  return Math.hypot(dx, dz);
}

// ---------- public API ----------

export function getMap() { return ensure(); }
export function isPersisted() { return persisted; }

export function setSpacing(S) {
  const m = ensure();
  const spacing = clampSpacing(Number(S));
  if (!isNum(spacing) || spacing === m.spacing) return;
  let next = respace(m, spacing);
  const maxRing = ringMax(spacing);
  if (next.ringRadius > maxRing) next = { ...next, ringRadius: Math.max(DEFAULTS.ringMin, maxRing) };
  map = next;
  emit('spacing');
}

export function setRingRadius(r) {
  const m = ensure();
  const ring = clampRing(Number(r), m.spacing);
  if (!isNum(ring) || ring === m.ringRadius) return;
  map = { ...m, ringRadius: ring };
  emit('ring');
}

// isTree: true | false | null (null clears the user's review).
export function setDetectionLabel(detId, isTree) {
  const m = ensure();
  if (!m.detections.some((d) => d.id === detId)) return;
  map = { ...m, detections: m.detections.map((d) => (d.id === detId ? { ...d, userIsTree: isTree === null ? null : !!isTree } : d)) };
  emit('label');
}

// Returns the new zone id, or null when it would cover the checkpoint or an anchor (within 1.5 m).
export function addZone({ type, shape, gx, gz, r, w, h } = {}) {
  const m = ensure();
  if (!['hole', 'pond', 'ditch'].includes(type) || !isNum(gx) || !isNum(gz)) return null;
  shape = shape || (type === 'ditch' ? 'rect' : 'circle');
  let zone;
  if (shape === 'circle') {
    const radius = isNum(r) && r > 0 ? r : (type === 'pond' ? 1.2 : 0.6);
    zone = { id: '', type, shape: 'circle', gx, gz, r: radius };
  } else {
    zone = { id: '', type, shape: 'rect', gx, gz, w: isNum(w) && w > 0 ? w : 10, h: isNum(h) && h > 0 ? h : 1.5 };
  }
  let n = 0;
  for (const z of m.zones) {
    const k = /^Z(\d+)$/.exec(z.id);
    if (k) n = Math.max(n, Number(k[1]));
  }
  zone.id = `Z${n + 1}`;
  const zw = zoneToWorld(m, zone);
  const pts = [m.checkpoint, ...m.anchors];
  for (const p of pts) {
    if (distanceToZone(zw, p.x, p.z) < CLEAR_DISTANCE) return null;
  }
  map = { ...m, zones: [...m.zones, zone] };
  emit('zones');
  return zone.id;
}

export function removeZone(id) {
  const m = ensure();
  if (!m.zones.some((z) => z.id === id)) return;
  map = { ...m, zones: m.zones.filter((z) => z.id !== id) };
  emit('zones');
}

export function resetLabels() {
  const m = ensure();
  map = { ...m, detections: m.detections.map((d) => (d.userIsTree === null ? d : { ...d, userIsTree: null })) };
  emit('label');
}

export function resetZones() {
  const m = ensure();
  // default zones are stored in grid coordinates, so they are independent of spacing
  const fresh = generateMap({ spacing: m.spacing, ringRadius: m.ringRadius });
  map = { ...m, zones: fresh.zones };
  emit('zones');
}

export function resetAll() {
  map = generateMap();
  emit('reset');
}

export function subscribe(fn) {
  ensure();
  listeners.add(fn);
  return () => listeners.delete(fn);
}
