// p2-2-coverage.js (T3): zigzag (boustrophedon) coverage path from the map. Cases: a leave the start, b full zigzag, c dodge red zones.
//
// NOTES
// - Uses planCoverage(prepared map, {step: DEFAULTS.demoStep}); the prepared map applies truth labels when the user never
//   reviewed labels in Part 1 (HUD says so). Segments the planner could not connect are reported in the HUD.
// - Speed-up factor k = round(length / duration / 1.0 m/s) as in TASKS.
// - Case a: mower first turns in place to the entry direction (2-2.6 s) and drives the entry line; 6-8 s it turns to heading 0.
// - Case c: the sub-path runs from 6 m before the first detour of band L2 (or the first detour anywhere) for ~3 passes.

import { buildOrchard3D } from '../core/orchard3d.js';
import { createMower } from '../core/mower.js';
import { makeRibbon, makeSwathTrail, makeGroundRing, palette } from '../core/fx.js';
import { planCoverage } from '../core/planner.js';
import { makeSampler, polylineLength } from '../core/geom.js';
import { DEFAULTS, zonesWorld } from '../core/orchard-data.js';
import { seg, easeInOut, lerp } from '../core/anim.js';
import createBoustrophedon from '../clips/boustrophedon.js';
import { prepareMap, makeScope, withNote, WHEEL_R, f1, fitView, fitOffset } from './p2a-common.js';

let ctx = null;
let world = null;
let orchard = null;
let mower = null;
let scope = null;
let rawMap = null;
let S = null;

const TW_STEP = 0.25;
const cumulative = (pts) => {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return c;
};

// runs of consecutive 'detour' points, each extended by the neighbouring points so the ribbon connects
function detourRuns(pts) {
  const runs = [];
  let i = 0;
  while (i < pts.length) {
    if (pts[i].kind === 'detour') {
      let j = i;
      while (j + 1 < pts.length && pts[j + 1].kind === 'detour') j++;
      runs.push(pts.slice(Math.max(0, i - 1), Math.min(pts.length, j + 2)));
      i = j + 1;
    } else i++;
  }
  return runs;
}

function buildCase(id, info) {
  const pal = palette();
  const map = info.map;
  const plan = planCoverage(map, { step: DEFAULTS.demoStep });
  const st = { id, plan, info };
  st.mowS = makeSampler(plan.mow);
  st.L = st.mowS.length;
  st.cum = cumulative(plan.mow);
  st.dist = 0;

  if (id === 'a') {
    scope.fx(makeRibbon(plan.all, { width: 0.12, color: pal.lime, y: 0.04, opacity: 0.5 }));
    scope.fx(makeRibbon(plan.entry, { width: 0.18, color: pal.brand, y: 0.06 }));
    st.entryS = makeSampler(plan.entry);
    st.entryH = st.entryS.at(0).heading;
    st.swath = scope.fx(makeSwathTrail(plan.mow, DEFAULTS.demoStep, { color: pal.mowed }));
  } else if (id === 'b') {
    scope.fx(makeRibbon(plan.mow, { width: 0.1, color: pal.lime, y: 0.04, opacity: 0.45 }));
    st.swath = scope.fx(makeSwathTrail(plan.mow, DEFAULTS.demoStep, { color: pal.mowed }));
  } else {
    scope.fx(makeRibbon(plan.mow, { width: 0.1, color: pal.lime, y: 0.04, opacity: 0.35 }));
    for (const run of detourRuns(plan.mow)) scope.fx(makeRibbon(run, { width: 0.2, color: pal.lime, y: 0.07 }));
    for (const z of zonesWorld(map)) {
      if (z.shape === 'circle') scope.fx(makeGroundRing(z.x, z.z, z.r + DEFAULTS.mowerHalfWidth, { color: pal.warn, dashed: true, width: 0.1 }));
    }
    const pts = plan.mow;
    // first detour point that goes around a ZONE (red zone), preferring band L2 (the pond); detours around a ring that merely
    // touches a pass (tangent) are not what this case is about
    const zoneCircles = plan.obstacles.filter((o) => o.shape === 'circle' && o.src === 'zone');
    const aroundZone = (p) => zoneCircles.some((o) => Math.abs(Math.hypot(p.x - o.x, p.z - o.z) - (o.r + 0.05)) < 0.06);
    let i0 = pts.findIndex((p) => p.kind === 'detour' && p.band === 2 && aroundZone(p));
    if (i0 < 0) i0 = pts.findIndex((p) => p.kind === 'detour' && aroundZone(p));
    if (i0 < 0) i0 = pts.findIndex((p) => p.kind === 'detour');
    if (i0 < 0) i0 = Math.floor(pts.length / 2);
    const s0 = Math.max(0, st.cum[i0] - 6);
    let j0 = 0;
    while (j0 + 1 < pts.length && st.cum[j0 + 1] <= s0) j0++;
    const endPass = pts[j0].pass + 3;
    let j1 = j0;
    while (j1 < pts.length && pts[j1].pass < endPass) j1++;
    const s1 = j1 < pts.length ? st.cum[j1] : st.L;
    st.s0 = s0;
    st.s1 = Math.max(s1, s0 + 1);
    const sub = [st.mowS.at(s0)];
    for (let j = 0; j < pts.length; j++) if (st.cum[j] > s0 + 1e-6 && st.cum[j] < st.s1 - 1e-6) sub.push(pts[j]);
    sub.push(st.mowS.at(st.s1));
    st.swath = scope.fx(makeSwathTrail(sub, DEFAULTS.demoStep, { color: pal.mowed }));
    st.subLen = polylineLength(sub);
    // The three passes are ~50 m long but only the part near the camera target is on screen: play slowly within 9 m (along x)
    // of the focus point and skip quickly (x6) through the rest. tw[k] = playback time weight up to arc length s0 + k*STEP.
    const fx0 = zoneCircles.length ? zoneCircles.reduce((b, o) => (Math.hypot(o.x - pts[i0].x, o.z - pts[i0].z) < Math.hypot(b.x - pts[i0].x, b.z - pts[i0].z) ? o : b)).x : pts[i0].x;
    st.tw = [0];
    for (let s = s0; s < st.s1; s += TW_STEP) {
      const pm = st.mowS.at(Math.min(st.s1, s + TW_STEP / 2));
      st.tw.push(st.tw[st.tw.length - 1] + (Math.abs(pm.x - fx0) < 9 ? 1 : 1 / 6));
    }
  }
  return st;
}

function hudBase(st, s) {
  const rows = [];
  const plan = st.plan;
  const duration = st.id === 'b' ? 30 : 16;
  const k = Math.max(1, Math.round(st.L / duration / 1.0));
  const pts = plan.mow;
  const i = st.mowS.at(s).i;
  const pass = pts[Math.min(i + 1, pts.length - 1)].pass + 1;
  if (st.id === 'b') {
    rows.push({ label: 'ระยะที่ตัดแล้ว', value: `${f1(s)} / ${f1(st.L)} ม.` });
    rows.push({ label: 'รอบที่', value: `${pass} / ${plan.passes}` });
    rows.push({ label: 'เร่งภาพ', value: `×${k}` });
  } else {
    rows.push({ label: 'รอบที่', value: `${pass} / ${plan.passes}` });
  }
  if (plan.uncovered.length) rows.push({ label: `มี ${plan.uncovered.length} ช่วงที่เส้นทางเข้าไม่ถึง`, tone: 'danger' });
  return withNote(rows, st.info);
}

export default {
  id: 'p2-2',
  title: 'เส้นทางตัดแบบฟันปลา',
  cases: [
    {
      id: 'a', title: 'ออกจากจุดเริ่ม', duration: 12, loop: false, panel: 'none',
      caption: 'เมื่อ UWB ยืนยันตำแหน่งแล้ว รถออกจากจุดเริ่มไปยังต้นเส้นทางแรก จัดตัวให้ตรงกับเส้นก่อน แล้วจึงเริ่มตัดไปตามแถว',
    },
    {
      id: 'b', title: 'ตัดแบบฟันปลา', duration: 30, loop: false, panel: 'clip',
      caption: 'โปรแกรมวางเส้นทางจากแผนที่ วิ่งตรงตามแนวแถว สุดทางแล้วกลับตัวขยับทีละช่วงใบมีดเหมือนไถนาไปกลับ แต่ละรอบเหลื่อมกันเล็กน้อยไม่ให้เหลือหญ้าเป็นแถบ ภาพนี้วาดเส้นห่างกว่าจริงเพื่อให้ดูง่าย',
    },
    {
      id: 'c', title: 'หลบเขตแดง', duration: 16, loop: false, panel: 'clip',
      caption: 'เมื่อเส้นทางไปเจอเขตแดง เช่นบ่อน้ำ โปรแกรมแบ่งเส้นเป็นช่วงแล้วอ้อมรอบเขต โดยเว้นระยะเผื่อตัวรถไว้ วงรอบโคนต้นก็ถูกเว้นแบบเดียวกัน',
    },
  ],

  mount(c) {
    ctx = c;
    world = c.world;
    scope = makeScope(world);
    const info = prepareMap(c.store);
    rawMap = info.raw;
    orchard = buildOrchard3D(world, info.map, { canopyOpacity: 0.85 });
    world.root.add(orchard.group);
    orchard.setLayerVisible('grid', false);
    orchard.setLayerVisible('lanes', false);
    mower = createMower();
    world.root.add(mower.object);
    c.registerMower(mower);
  },

  setCase(id, { replay } = {}) {
    scope.clear();
    const info = prepareMap(ctx.store);
    if (info.raw !== rawMap) {
      rawMap = info.raw;
      orchard.update(info.map, 'reset');
      orchard.setLayerVisible('grid', false);
      orchard.setLayerVisible('lanes', false);
    }
    S = buildCase(id, info);
    mower.setBlade(false);
    mower.setPose(0, 0, 0);
    // the PLAN camera for case c looks from low over the row R3 canopies: make them see-through so the detour stays visible
    orchard.setCanopyOpacity(id === 'c' ? 0.25 : 0.85);
    if (id === 'a') {
      world.follow(mower.object, { offset: fitOffset(world, [-5, 3.5, -3]), lookAhead: 2, damp: 4 });
    } else if (id === 'b') {
      world.setView(fitView(world, { pos: [26, 42, 50], target: [26, 0, 18] }), 1.0);
    } else {
      world.setView(fitView(world, { pos: [30, 12, 27], target: [30, 0, 18] }), 1.0);
    }
    if (!replay && id !== 'a') {
      ctx.createClip(createBoustrophedon({ variant: id === 'b' ? 'basic' : 'detour', map: info.map }));
    }
  },

  update(t, dt) {
    if (!S) return;
    mower.tick(dt);
    const st = S;
    let banner = null;
    let rows = [];
    let travelled = 0;

    if (st.id === 'a') {
      const eL = st.entryS.length;
      let x = 0, z = 0, h = 0, blade = false;
      if (t < 2.6) {
        h = st.entryH * easeInOut(seg(t, 2, 2.6));
      } else if (t < 6) {
        const s = eL * easeInOut(seg(t, 2.6, 6));
        const p = st.entryS.at(s);
        x = p.x; z = p.z; h = st.entryH;
        travelled = s;
      } else {
        const p = st.entryS.at(eL);
        x = p.x; z = p.z;
        h = lerp(st.entryH, 0, easeInOut(seg(t, 6, 8)));
        travelled = eL;
      }
      let swathS = 0;
      if (t >= 8) {
        blade = true;
        swathS = (t - 8) * 1.2;
        const p = st.mowS.at(swathS);
        x = p.x; z = p.z; h = p.heading;
        travelled = eL + swathS;
      }
      mower.setPose(x, z, h);
      mower.setBlade(blade);
      st.swath.setDistance(swathS);
      if (t < 2) { banner = 'UWB ยืนยันแล้ว'; }
      if (t >= 6 && t < 8) rows.push({ label: 'จัดทิศให้ตรงเส้น' });
      rows = rows.concat(withNote([], st.info));
      if (st.plan.uncovered.length) rows.push({ label: `มี ${st.plan.uncovered.length} ช่วงที่เส้นทางเข้าไม่ถึง`, tone: 'danger' });
    } else {
      let s;
      if (st.id === 'b') s = st.L * seg(t, 0, 30);
      else {
        // invert the playback-time table (piecewise linear)
        const target = st.tw[st.tw.length - 1] * seg(t, 0, 16);
        let lo = 0, hi = st.tw.length - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (st.tw[mid] < target) lo = mid + 1; else hi = mid; }
        const k = Math.max(1, lo);
        const f = (target - st.tw[k - 1]) / ((st.tw[k] - st.tw[k - 1]) || 1);
        s = Math.min(st.s1, st.s0 + (k - 1 + f) * TW_STEP);
      }
      const p = st.mowS.at(s);
      mower.setPose(p.x, p.z, p.heading);
      mower.setBlade(true);
      st.swath.setDistance(st.id === 'b' ? s : Math.max(0, s - st.s0));
      travelled = s;
      rows = hudBase(st, s);
    }
    mower.setWheelRotation(travelled / WHEEL_R, travelled / WHEEL_R);
    ctx.hud.set(rows);
    ctx.hud.banner(banner, 'ok');
  },

  unmount() {
    if (scope) scope.clear();
    S = null;
    if (mower) { mower.dispose(); mower = null; }
    if (orchard) { orchard.dispose(); orchard = null; }
    if (world) { world.follow(null); world.resetLights(); }
    scope = null; ctx = null; world = null; rawMap = null;
  },
};
