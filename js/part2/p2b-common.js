// p2b-common.js (T4) - helpers shared by p2-5 .. p2-8 only.
//
// NOTES:
//  - This file is NOT in TASKS.md; it lives next to T4's modules so that the four sub-parts do not copy the same code.
//  - reviewedMap(): per-detection rule (REVIEW P0-2): labels the user set in Part 1 are kept, every detection the user never
//    touched is resolved to the truth (on a COPY). Optional clearPath drops zones lying on the scripted straight drive (P1-3).
//  - createKit(): sensor labels (toolbar "ป้ายชิ้นส่วน" goes through a proxy mower that only toggles OUR label set, with
//    the Thai text from PLAN) plus the exploded-view / zoom-in button in the panel.

import * as THREE from 'three';
import { buildOrchard3D } from '../core/orchard3d.js';
import { createMower, PART_NAMES } from '../core/mower.js';
import { DEFAULTS, laneBands } from '../core/orchard-data.js';
import { inflateObstacles } from '../core/planner.js';
import { obstacleIntervalAtZ } from '../core/geom.js';
import { reviewedMap as fillUnreviewed } from '../part1/p1-common.js';
import { palette } from '../core/fx.js';

export const rad = (d) => (d * Math.PI) / 180;

// ---------------------------------------------------------------- map / orchard / mower

// Drop every zone whose inflated footprint crosses the scripted straight drive { z, x0, x1 } (margin 0.3 m), so the mower never
// drives through a red zone (same rule as p2a-common dropZonesOnPath).
export function dropZonesOnPath(map, { z, x0, x1 }) {
  const hit = new Set();
  for (const ob of inflateObstacles(map)) {
    if (ob.src !== 'zone') continue;
    for (const dz of [-0.3, 0, 0.3]) {
      const iv = obstacleIntervalAtZ(ob, z + dz);
      if (iv && iv[1] > x0 - 1 && iv[0] < x1 + 1) hit.add(ob.id);
    }
  }
  return hit.size ? { ...map, zones: map.zones.filter((zn) => !hit.has(zn.id)) } : map;
}

// Same per-detection rule as p1-5 and Part 2a: an explicit user label is kept, an untouched detection is shown as correctly
// reviewed (truth). clearPath = { lane, x0, x1 }: drop zones that block the scripted straight drive along lane `lane`.
export function reviewedMap(store, { clearPath = null } = {}) {
  const m = store.getMap();
  let out = fillUnreviewed(m);
  if (clearPath) out = dropZonesOnPath(out, { z: laneZ(out, clearPath.lane), x0: clearPath.x0, x1: clearPath.x1 });
  return out;
}

// centerline z of lane band `index` (L0..L4); inner lanes are 10, 18, 26 at the default spacing
export function laneZ(map, index) {
  const bands = laneBands(map, DEFAULTS.mowerHalfWidth);
  const b = bands.find((x) => x.index === index) || bands[Math.min(index, bands.length - 1)];
  return b ? b.center : map.field.zMin + index * map.spacing;
}

export function buildBase(ctx, map, { canopy = 0.7, bladeOn = true, orchardOpts = {} } = {}) {
  const { world } = ctx;
  const orchard = buildOrchard3D(world, map, { canopyOpacity: canopy, showMarkers: false, ...orchardOpts });
  world.root.add(orchard.group);
  const mower = createMower();
  world.root.add(mower.object);
  mower.setBlade(bladeOn);
  return { orchard, mower };
}

// ---------------------------------------------------------------- tiny math helpers

// piecewise-linear keyframes [[t, v0, v1, ...], ...] -> (t, out) => out[]
export function keyframes(keys) {
  const n = keys.length;
  const w = keys[0].length - 1;
  return (t, out = new Array(w)) => {
    if (t <= keys[0][0]) { for (let j = 0; j < w; j++) out[j] = keys[0][j + 1]; return out; }
    if (t >= keys[n - 1][0]) { for (let j = 0; j < w; j++) out[j] = keys[n - 1][j + 1]; return out; }
    let i = 0;
    while (i < n - 2 && t > keys[i + 1][0]) i++;
    const a = keys[i];
    const b = keys[i + 1];
    const k = (t - a[0]) / (b[0] - a[0]);
    for (let j = 0; j < w; j++) out[j] = a[j + 1] + (b[j + 1] - a[j + 1]) * k;
    return out;
  };
}

// integrate a speed profile (keyframes [[t, v]]) into a position table sampled at 1/60 s
export function integrateSpeed(speedKeys, duration, s0 = 0) {
  const f = keyframes(speedKeys);
  const dt = 1 / 60;
  const n = Math.ceil(duration / dt) + 2;
  const S = new Float32Array(n);
  let s = s0;
  const tmp = [0];
  for (let i = 0; i < n; i++) {
    S[i] = s;
    s += f(i * dt, tmp)[0] * dt;
  }
  return (t) => {
    const x = Math.max(0, t) / dt;
    const i = Math.min(n - 2, Math.floor(x));
    return S[i] + (S[i + 1] - S[i]) * (x - i);
  };
}

export function fmt1(x) { return (Math.round(x * 10) / 10).toFixed(1); }
export function fmt2(x) { return (Math.round(x * 100) / 100).toFixed(2); }

export function isDarkTheme() {
  const c = palette().bg;
  const n = parseInt(c.slice(1), 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum < 0.3;
}

// make everything of a handle draw above its siblings (transparent ground rectangles)
export function raiseOrder(handle, by = 1) {
  handle.object.traverse((o) => { if (o.isMesh) o.renderOrder += by; });
}

// ---------------------------------------------------------------- sensor labels + exploded view

// labels: [{ part, text, tone, offset, onlyExploded }]
export function createKit(ctx, mower, { labels = [], labelsOn = false, camExplode = [-2.5, 2.1, 3.2], caseCam = () => {} } = {}) {
  const { world } = ctx;
  let made = null;
  let userLabels = !!labelsOn;
  let target = 0;
  let f = 0;
  let btn = null;
  let last = performance.now();

  const ensure = () => {
    if (made) return;
    made = [];
    for (const spec of labels) {
      const p = mower.parts[spec.part];
      if (!p) continue;
      const l = world.labels.add(p, spec.text || PART_NAMES[spec.part], { tone: spec.tone || 'default', offset: spec.offset || [0, 0.12, 0] });
      made.push({ l, spec });
    }
  };
  const applyLabels = () => {
    const exploded = target > 0.5;
    if (userLabels || exploded) ensure();
    if (!made) return;
    for (const { l, spec } of made) l.setVisible(spec.onlyExploded ? exploded : (userLabels || exploded));
  };

  const proxy = {
    showPartLabels(_w, on) { userLabels = !!on; applyLabels(); },
  };

  function setExplode(on) {
    target = on ? 1 : 0;
    if (btn) btn.setAttribute('aria-pressed', String(!!on));
    if (on) world.follow(mower.object, { offset: camExplode, lookAhead: 0.3, damp: 4 });
    else caseCam();
    applyLabels();
  }

  function addUI(panelEl, { hint = null } = {}) {
    const box = document.createElement('div');
    box.className = 'p2b-explode';
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'p2b-btn';
    btn.setAttribute('aria-pressed', String(target > 0.5));
    btn.textContent = 'ดูภาพแยกชิ้นส่วน';
    btn.addEventListener('click', () => setExplode(target < 0.5));
    const p = document.createElement('p');
    p.className = 'p2b-hint';
    p.textContent = hint || 'แยกชิ้นส่วนออกให้เห็นเซนเซอร์ที่ซ่อนอยู่ ได้แก่ IMU ตัวนับรอบล้อ ล้ออิสระ สวิตช์กันชน และกล้อง กดอีกครั้งเพื่อประกอบกลับ ลากเมาส์เพื่อหมุนดูได้';
    box.append(btn, p);
    panelEl.appendChild(box);
  }

  // call every frame (real time, works while the timeline is paused)
  function tick() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (f === target) return;
    f += (target - f) * (1 - Math.exp(-5 * dt));
    if (Math.abs(f - target) < 0.003) f = target;
    mower.explode(f);
  }

  // back to the assembled mower without touching the camera (the caller sets the case camera)
  function reset() {
    target = 0;
    f = 0;
    mower.explode(0);
    if (btn) btn.setAttribute('aria-pressed', 'false');
    applyLabels();
  }

  function dispose() {
    if (made) for (const { l } of made) l.remove();
    made = null;
    btn = null;
  }

  applyLabels();
  return { proxy, addUI, tick, reset, setExplode, dispose, get exploded() { return target > 0.5; } };
}

// A flat colored decal on the ground (mud, root, ...). Returns the mesh; caller adds / disposes.
export function groundPatch(x0, z0, x1, z1, color, { roughness = 0.9, y = 0.012 } = {}) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness, metalness: roughness < 0.4 ? 0.15 : 0 }),
  );
  m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  m.receiveShadow = true;
  return m;
}

export function disposeMesh(o) {
  if (!o) return;
  o.removeFromParent();
  o.traverse((c) => {
    if (c.geometry) c.geometry.dispose();
    if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => m.dispose());
  });
}

export { createMower, PART_NAMES };
