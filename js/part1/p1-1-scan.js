// p1-1-scan.js (T2): p1-1 ขับรีโมทสแกนสวน. Cases a (drive around), b (how LiDAR finds trunks), c (close the loop).
//
// NOTES:
// - Detection discs here are plain lime "something found" discs (not tree/not-tree icons): the scan cannot classify.
// - Case a precomputes when each detection is first seen (>= 3 LiDAR hits within 12 m) by simulating the route (p1-common).
// - Case b uses ground-truth trunk positions for the LiDAR circles so R2-T2 is reliably hidden behind R2-T1.
// - Case c rebuilds the (solid) ghost ribbon while it morphs; the drift is x1 in 3D (the 2D clip enlarges it).

import { scanRoute } from '../core/orchard-data.js';
import { makeSampler } from '../core/geom.js';
import { createMower, MOWER_DIMS } from '../core/mower.js';
import { makeLidarScan, makeRibbon, makeGroundRing, makeArrow3D, makePulse, palette } from '../core/fx.js';
import { seg, easeInOut, lerp, phaseOf } from '../core/anim.js';
import { computeFoundS, driftRoute, driftOffset, smoothHeading, lerpAngle } from './p1-common.js';
import { setLayers, makeScope, mountOrchard, anchorLabel, makeDiscMarkers } from './p1-scene.js';
import lidarArc from '../clips/lidar-arc.js';
import loopClosure from '../clips/loop-closure.js';

const CAPTION = {
  a: 'คนถือรีโมทขับรถตาสวนไปตามทุกช่องระหว่างแถว LiDAR บนเสาสแกนรอบตัวตลอดทาง จุดที่สะท้อนจากลำต้นถูกเก็บเป็นแผนที่ ทำครั้งเดียวต่อสวน และทำใหม่เมื่อผังสวนเปลี่ยน',
  b: 'LiDAR ยิงเลเซอร์รอบตัวที่ความสูงราว 50 ซม. ลำต้นสะท้อนกลับเป็นจุดเรียงเป็นส่วนโค้ง ระบบหาวงกลมที่เข้ากับจุดเพื่อหาจุดกลางลำต้น ต้นที่ถูกต้นอื่นบังจะยังไม่เห็น ต้องรอรถขยับไปเห็นจากมุมอื่น',
  c: 'ระหว่างขับ ระยะที่นับจากล้อคลาดสะสมทีละนิด เมื่อขับกลับมาที่จุดเริ่ม ระบบรู้ว่าตำแหน่งจริงคือจุดเดิม จึงเกลี่ยค่าคลาดกลับไปแก้ทั้งเส้นทาง แผนที่ต้นไม้จึงตรงขึ้น',
};

let ctx = null;
let orchard = null;
let unsub = null;
let mower = null;
let scope = null;
let caseId = 'a';
let cs = null; // per-case state
let foundCache = null;

const tmp = { x: 0, z: 0, heading: 0, i: 0, kind: undefined };

function resetMower(opacity) {
  mower.object.visible = true;
  mower.setPose(0, 0, 0);
  mower.setWheelRotation(0, 0);
  mower.setOpacity(opacity ?? 1);
}

export default {
  id: 'p1-1',
  title: 'ขับรีโมทสแกนสวน',
  cases: [
    { id: 'a', title: 'ขับรอบสวน', duration: 24, loop: false, panel: 'none', caption: CAPTION.a },
    { id: 'b', title: 'LiDAR หาลำต้นยังไง', duration: 14, loop: false, panel: 'clip', caption: CAPTION.b },
    { id: 'c', title: 'ปิดวงที่จุดเริ่ม', duration: 14, loop: false, panel: 'clip', caption: CAPTION.c },
  ],

  mount(c) {
    ctx = c;
    scope = makeScope();
    const m = mountOrchard(c, { canopyOpacity: 0.85 });
    orchard = m.orchard;
    unsub = m.unsub;
    mower = createMower();
    c.world.root.add(mower.object);
    c.registerMower(mower);
  },

  setCase(id, { replay } = {}) {
    caseId = id;
    scope.clear();
    cs = { lastPhase: -1 };
    const { world, store } = ctx;
    const map = store.getMap();
    const dur = replay ? 0.4 : 1.0;
    mower.clearHighlight();
    mower.setBlade(false);

    if (id === 'a') setupA(map, dur);
    else if (id === 'b') setupB(map, dur, replay);
    else setupC(map, dur, replay);
    if (!replay) {
      const spec = clipFor(id, map);
      if (spec) ctx.createClip(spec);
    }
    void world;
  },

  update(t, dt) {
    if (!cs) return;
    mower.tick(dt);
    if (caseId === 'a') updateA(t);
    else if (caseId === 'b') updateB(t);
    else updateC(t);
  },

  unmount() {
    if (scope) scope.clear();
    if (unsub) unsub();
    unsub = null;
    if (mower) mower.dispose();
    if (orchard) orchard.dispose();
    mower = null;
    orchard = null;
    ctx = null;
    cs = null;
    foundCache = null;
  },
};

// ---------------------------------------------------------------------------
// Case a: drive around the orchard
// ---------------------------------------------------------------------------
function setupA(map, dur) {
  const { world } = ctx;
  orchard.setCanopyOpacity(0.85);
  setLayers(orchard, ['field', 'trees', 'props', 'anchors', 'checkpoint']);
  resetMower(1);

  const route = scanRoute(map);
  const sampler = makeSampler(route);
  if (!foundCache || foundCache.map !== map) foundCache = { map, found: computeFoundS(map, route) };
  const L = sampler.length;
  const k = Math.max(1, Math.round(L / 21 / 1.0));

  const lidar = makeLidarScan({ rays: 360, drawEvery: 4, range: 12 });
  world.root.add(lidar.object);
  scope.add(() => lidar.dispose());
  const trail = makeRibbon(route, { width: 0.16, color: palette().brand, opacity: 0.55, y: 0.035 });
  world.root.add(trail.object);
  scope.add(() => trail.dispose());
  const markers = makeDiscMarkers(ctx, map, { radius: 0.9 });
  scope.add(() => markers.dispose());
  for (const it of markers.items.values()) it.group.visible = false;
  // lime pulse under the mower so it can be found among the canopies in the overview
  const pulse = makePulse({ maxR: 2.6, period: 1.4 });
  world.root.add(pulse.object);
  scope.add(() => pulse.dispose());

  const circles = map.detections.map((d) => ({ id: d.id, x: d.x, z: d.z, r: Math.max(d.r, 0.08) }));
  const foundT = new Map();
  for (const d of map.detections) {
    const s = foundCache.found.get(d.id);
    foundT.set(d.id, Number.isFinite(s) ? 1 + (21 * s) / L : 22);
  }
  cs = { ...cs, route, sampler, L, k, lidar, trail, markers, circles, foundT, pulse, shown: new Set(), n: 0 };
  world.setView({ pos: [26, 34, 58], target: [26, 0, 18] }, dur);
}

function updateA(t) {
  const { hud } = ctx;
  const { sampler, L, lidar, trail, markers, circles, foundT, pulse } = cs;
  const u = seg(t, 1, 22);
  const s = L * u;
  const p = sampler.at(s, tmp);
  let h = smoothHeading(sampler, s);
  if (t < 1) h = 0;
  else if (t < 1.6) h = lerpAngle(0, h, seg(t, 1, 1.6));
  else if (t > 22) h = lerpAngle(h, 0, seg(t, 22, 23.4));
  mower.setPose(p.x, p.z, h);
  const w = s / MOWER_DIMS.wheelR;
  mower.setWheelRotation(w, w);
  lidar.update({ x: p.x, z: p.z, heading: h }, circles, { t });
  trail.setProgress(u);
  pulse.object.position.set(p.x, 0, p.z);
  pulse.update(t);

  let n = 0;
  for (const [id, ft] of foundT) {
    const on = t >= ft;
    if (on) n++;
    markers.show(id, on);
  }
  hud.set([
    { label: 'โหมด: ขับด้วยรีโมท' },
    { label: `เจอวัตถุแล้ว ${n} จุด` },
    { label: `เร่งภาพ ×${cs.k}` },
  ]);
  hud.banner(t >= 22 ? 'สแกนเสร็จ' : null, 'ok');
}

// ---------------------------------------------------------------------------
// Case b: how LiDAR finds trunks (west headland, looking along row R2)
// ---------------------------------------------------------------------------
function setupB(map, dur, replay) {
  const { world } = ctx;
  orchard.setCanopyOpacity(0.3);
  setLayers(orchard, ['trees', 'props']);
  resetMower(1);
  mower.setPose(3, 14, 0);

  const circles = map.trees.map((t) => ({ id: t.id, x: t.x, z: t.z, r: t.trunkR }));
  const lidar = makeLidarScan({ rays: 720, drawEvery: 4, range: 15 });
  world.root.add(lidar.object);
  scope.add(() => lidar.dispose());
  const points = lidar.object.children.filter((o) => o.isPoints);

  // fitted circles (ring + centre dot) for the trees around the first lanes
  const fits = [];
  for (const t of map.trees) {
    if (t.row > 2 || t.col > 2) continue;
    const ring = makeGroundRing(t.x, t.z, t.trunkR + 0.1, { color: palette().lidar, width: 0.07, opacity: 1, fill: 0.2 });
    const dot = makeGroundRing(t.x, t.z, 0.1, { color: palette().brand, width: 0.05, opacity: 1, fill: 1 });
    ring.object.position.y = 0.05;
    dot.object.position.y = 0.06;
    ring.setVisible(false);
    dot.setVisible(false);
    world.root.add(ring.object, dot.object);
    scope.add(() => { ring.dispose(); dot.dispose(); });
    fits.push({ id: t.id, x: t.x, z: t.z, ring, dot });
  }
  const hidden = map.trees.find((t) => t.id === 'R2-T2');
  let tag = null;
  if (hidden) {
    tag = anchorLabel(ctx, 'ยังไม่เห็น (ถูกบัง)', 'muted', hidden.x, 0, hidden.z, [0, 2.6, 0]);
    scope.add(() => tag.dispose());
  }
  const sampler = makeSampler([{ x: 3, z: 14 }, { x: 4, z: 11 }, { x: 7, z: 10 }, { x: 12, z: 10 }]);
  cs = { ...cs, circles, lidar, points, fits, tag, sampler, seen: false };
  world.setView({ pos: [-2, 8, 20], target: [8, 0.5, 12] }, dur);
  void replay;
}

function updateB(t) {
  const { sampler, lidar, points, fits, tag, circles } = cs;
  const u = seg(t, 6, 11);
  const s = sampler.length * u;
  const p = sampler.at(s, tmp);
  let h = 0;
  if (t >= 6) h = lerpAngle(0, smoothHeading(sampler, s, 0.9), seg(t, 6, 6.8));
  if (u >= 1) h = 0;
  else if (t >= 10) h = lerpAngle(smoothHeading(sampler, s, 0.9), 0, seg(t, 10, 11));
  const x = t >= 6 ? p.x : 3;
  const z = t >= 6 ? p.z : 14;
  mower.setPose(x, z, h);
  const w = s / MOWER_DIMS.wheelR;
  mower.setWheelRotation(w, w);

  const hits = lidar.update({ x, z, heading: h }, circles, { t });
  const reveal = lerp(0, 16, seg(t, 2, 6));
  for (const pt of points) pt.visible = t >= 2;
  for (const f of fits) {
    const n = hits.hitsById.get(f.id) || 0;
    const d = Math.hypot(f.x - x, f.z - z);
    const on = t >= 2 && n >= 3 && d <= reveal;
    f.ring.setVisible(on);
    f.dot.setVisible(on);
    if (tag && f.id === 'R2-T2') {
      const seen = on;
      tag.label.setText(seen ? 'เห็นแล้ว' : 'ยังไม่เห็น (ถูกบัง)');
      tag.label.setTone(seen ? 'ok' : 'muted');
    }
  }
}

// ---------------------------------------------------------------------------
// Case c: close the loop at the start point
// ---------------------------------------------------------------------------
function setupC(map, dur) {
  const { world } = ctx;
  orchard.setCanopyOpacity(0.4);
  setLayers(orchard, ['field', 'trees', 'props', 'anchors', 'checkpoint']);
  resetMower(1);
  mower.object.visible = false;

  const route = scanRoute(map);
  const sampler = makeSampler(route);
  const L = sampler.length;
  if (!foundCache || foundCache.map !== map) foundCache = { map, found: computeFoundS(map, route) };
  const dr = driftRoute(route, 1);
  const estSampler = makeSampler(dr.est);

  const pal = palette();
  const trueRibbon = makeRibbon(route, { width: 0.2, color: pal.brand, y: 0.03 });
  world.root.add(trueRibbon.object);
  scope.add(() => trueRibbon.dispose());

  const ghost = createMower({ ghost: true });
  world.root.add(ghost.object);
  scope.add(() => ghost.dispose());

  const markers = makeDiscMarkers(ctx, map, { radius: 0.7, labels: false, color: pal.warn, opacity: 0.85 });
  scope.add(() => markers.dispose());

  const fOf = new Map();
  for (const d of map.detections) {
    const s = foundCache.found.get(d.id);
    fOf.set(d.id, Number.isFinite(s) ? Math.min(1, s / L) : 1);
  }

  const gap = new ctx.THREE.Group();
  world.root.add(gap);
  const end = dr.est[dr.est.length - 1];
  const arrow = makeArrow3D({ x: end.x, y: 0.2, z: end.z }, { x: 0, y: 0.2, z: 0 }, { color: pal.danger, head: 0.28 });
  gap.add(arrow.object);
  const gapLabel = anchorLabel(ctx, 'คลาดสะสม 0.8 ม. (ตัวอย่าง)', 'danger', end.x / 2, 0, end.z / 2, [0, 1.4, 0]);
  gap.visible = false;
  gapLabel.group.visible = false;
  scope.add(() => { arrow.dispose(); gap.removeFromParent(); gapLabel.dispose(); });

  cs = {
    ...cs, route, L, dr, estSampler, trueRibbon, ghost, markers, fOf, gap, gapLabel,
    ghostRibbon: null, ghostK: -1, drawK: 0,
  };
  scope.add(() => { if (cs && cs.ghostRibbon) cs.ghostRibbon.dispose(); });
  world.setView({ pos: [26, 50, 30], target: [26, 0, 18] }, dur);
}

function rebuildGhost(k) {
  const { world } = ctx;
  const { route, dr } = cs;
  if (cs.ghostRibbon) cs.ghostRibbon.dispose();
  const pts = dr.est.map((p, i) => ({ x: lerp(p.x, route[i].x, k), z: lerp(p.z, route[i].z, k) }));
  const r = makeRibbon(pts, { width: 0.2, color: palette().ghost, y: 0.045, opacity: 0.95 });
  world.root.add(r.object);
  cs.ghostRibbon = r;
  cs.ghostK = k;
}

function updateC(t) {
  const { world, hud } = ctx;
  const { dr, estSampler, ghost, markers, fOf, gap, gapLabel, L } = cs;
  const drawK = seg(t, 0, 6);
  const k = easeInOut(seg(t, 8, 12));
  if (cs.ghostRibbon === null || Math.abs(k - cs.ghostK) > 0.003) rebuildGhost(k);
  cs.ghostRibbon.setProgress(drawK);

  // ghost mower: along the drifted route, parks at its (wrong) end point, then is pulled to CP
  ghost.object.visible = true;
  const s = estSampler.length * drawK;
  const q = estSampler.at(s, tmp);
  const end = dr.est[dr.est.length - 1];
  let gx = q.x;
  let gz = q.z;
  let gh = drawK >= 1 ? 0 : smoothHeading(estSampler, s);
  if (drawK >= 1) { gx = lerp(end.x, 0, k); gz = lerp(end.z, 0, k); }
  ghost.setPose(gx, gz, gh);

  // markers ride on the ghost route, then morph onto the true positions
  for (const [id, it] of markers.items) {
    const d = it.det;
    const f = fOf.get(id);
    const o = driftOffset(d.x, d.z, f, 1);
    markers.place(id, d.x + o.x * (1 - k), d.z + o.z * (1 - k));
    markers.show(id, drawK * L >= f * L - 1e-6 || t >= 6);
  }

  const showGap = t >= 6 && t < 8.6;
  gap.visible = showGap;
  gapLabel.group.visible = showGap;

  const ph = phaseOf(t, [[0, 'a'], [6, 'b'], [8.6, 'c']]);
  if (ph.index !== cs.lastPhase) {
    cs.lastPhase = ph.index;
    if (ph.name === 'a') world.setView({ pos: [26, 50, 30], target: [26, 0, 18] }, 0.6);
    else if (ph.name === 'b') world.setView({ pos: [5, 9, 9], target: [0.3, 0, -0.2] }, 1.2);
    else world.setView({ pos: [26, 50, 30], target: [26, 0, 18] }, 1.4);
  }
  hud.banner(t >= 12 ? 'แผนที่หลังแก้' : null, 'ok');
  hud.set([]);
}

function clipFor(id, map) {
  if (id === 'b') return lidarArc();
  if (id === 'c') return loopClosure({ map });
  return null;
}
