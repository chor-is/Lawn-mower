// p2-8-return.js (T4) - Part 2, sub-part 8: drive back to the start checkpoint and confirm with UWB (PLAN p2-8-a, p2-8-b).
//
// NOTES:
//  - Map = reviewedMap() (truth labels when nothing was reviewed in Part 1), plan = planCoverage(step 1 m). The mower starts
//    at the last point of plan.mow, the swath is fully drawn, plan.ret is drawn brand-green.
//  - The UWB error is physical here: the mower really stops at the offset point (case a (0.10, -0.08), case b (0.45, 0.40),
//    after the creep (0.06, -0.05)); UWB rings are centred on the 3 anchors and meet exactly at the mower, and the arrow runs
//    from CP to that point. Error text = distance CP -> mower: 0.13 / 0.60 / 0.08 m.
//  - Threshold 0.30 m is a sample value (the clip says so too); drawn as a dashed ring around CP.
//  - Camera (derived from t, only re-applied when the phase changes): case a high view until t = 12, then close view of CP
//    (PLAN positions the high view at z = -10, which hides CP; see VIEW_HIGH).

import * as THREE from 'three';
import * as FX from '../core/fx.js';
import { planCoverage } from '../core/planner.js';
import { makeSampler } from '../core/geom.js';
import { DEFAULTS } from '../core/orchard-data.js';
import { seg, easeInOut, smoothstep, lerp } from '../core/anim.js';
import {
  reviewedMap, buildBase, fmt1, fmt2, disposeMesh,
} from './p2b-common.js';
import returnCheck, { THRESHOLD } from '../clips/return-check.js';

const CASES = [
  {
    id: 'a', title: 'กลับและยืนยันด้วย UWB', duration: 18, loop: false, panel: 'clip',
    caption: 'ตัดครบทุกช่องแล้ว รถวิ่งกลับจุดเริ่มทางถนนรอบสวน บีคอน UWB วัดตำแหน่งอีกครั้ง ระบบบันทึกว่ารอบนี้คลาดไปเท่าไร ไว้ใช้ปรับค่าในรอบถัดไป',
  },
  {
    id: 'b', title: 'กลับมาแล้วไม่ตรง', duration: 16, loop: false, panel: 'clip',
    caption: 'ถ้า UWB บอกว่ารถห่างจากจุดเริ่มเกินเกณฑ์ รถจะค่อยๆ ขยับเข้าหาจุดที่ UWB บอกแล้ววัดซ้ำ ถ้ายังไม่ตรงหรือค่าจากบีคอนขัดกัน รถจะหยุดและแจ้งคน',
  },
];

const WHEEL_R = 0.152;
const OFF_A = { x: 0.10, z: -0.08 };   // case a: where the mower really stops (UWB fix)
const OFF_B = { x: 0.45, z: 0.40 };    // case b: arrival point, 0.60 m from CP
const END_B = { x: 0.06, z: -0.05 };   // case b: after the creep, 0.08 m from CP
const TAIL_B = 6;                      // case b starts 6 m before the end of the return path
// PLAN says pos (26, 40, -10) target (26, 0, 16): that looks from the north (x runs right-to-left) and CP falls outside the frame, so
// the same high view is taken from the south like p2-2 (x to the right, z downward), centred on the field.
const VIEW_HIGH = { pos: [26, 42, 42], target: [26, 0, 17] };
const VIEW_CP = { pos: [-8, 9, 10], target: [0, 0.5, 0] };

const errOf = (p) => Math.hypot(p.x, p.z);

let S = null;

function blank() {
  return {
    ctx: null, world: null, palette: null, raw: null, map: null, orchard: null, mower: null,
    caseId: null, disp: [], plan: null, retS: null, L: 0, cur: null, camIdx: -1, lastT: 0, tmp: { x: 0, z: 0, heading: 0, i: 0 },
  };
}

function disposeCase() {
  for (const f of S.disp.splice(0)) { try { f(); } catch (_) { /* ignore */ } }
  S.cur = null;
}

function track(obj) {
  S.world.root.add(obj);
  S.disp.push(() => disposeMesh(obj));
  return obj;
}

function trackFx(h) {
  S.world.root.add(h.object);
  S.disp.push(() => h.dispose());
  return h;
}

function disc(color, r) {
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color), transparent: true, opacity: 0.95, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 24).rotateX(-Math.PI / 2), mat);
  m.position.y = 0.09;
  m.renderOrder = 6;
  return m;
}

function applyCamera(view, dur) {
  S.world.setView(view, dur);
}

function camFor(t) {
  return S.caseId === 'a' && t < 12 ? 0 : 1;
}

// ---------------------------------------------------------------- UWB confirmation pieces (shared by both cases)

function buildUwb() {
  const { map, palette } = S;
  const anchors = map.anchors.map((a) => ({ x: a.x, z: a.z }));
  const rings = anchors.map((a) => {
    const r = FX.makeRangeCircle(a.x, a.z, { color: palette.uwb });
    r.setRadius(0.001);
    r.object.visible = false;
    return trackFx(r);
  });
  const thr = trackFx(FX.makeGroundRing(0, 0, THRESHOLD, { color: palette.warn, width: 0.05, dashed: true, opacity: 0.95 }));
  thr.object.visible = false;
  const dot = track(disc(palette.lime, 0.09));
  dot.visible = false;
  const arrow = FX.makeArrow3D({ x: 0, y: 0.3, z: 0 }, { x: 0.1, y: 0.3, z: 0 }, { color: palette.danger, head: 0.14 });
  trackFx(arrow);
  arrow.object.visible = false;
  const holder = track(new THREE.Object3D());
  const label = S.world.labels.add(holder, '', { tone: 'ok', offset: [0, 1.5, 0] }); // above the orchard's own "จุดเริ่ม" label (0.7)
  label.setVisible(false);
  S.disp.push(() => label.remove());
  const tags = anchors.map((a, i) => {
    const o = track(new THREE.Object3D());
    o.position.set(a.x, 2.4, a.z);
    const l = S.world.labels.add(o, 'UWB', { tone: 'info' });
    l.setVisible(false);
    S.disp.push(() => l.remove());
    return { l, i };
  });
  return {
    anchors, rings, thr, dot, arrow, holder, label, tags,
    ringState: false, labText: '', labTone: '',
    // rings grow k = 0..1 around the anchors and meet at p
    setRings(p, k, vis) {
      for (let i = 0; i < anchors.length; i++) {
        const r = Math.hypot(anchors[i].x - p.x, anchors[i].z - p.z) * k;
        rings[i].setRadius(Math.max(0.001, r));
        rings[i].object.visible = vis && k > 0.005;
      }
      if (this.ringState !== vis) { this.ringState = vis; for (const t of tags) t.l.setVisible(vis); }
    },
    // arrow CP -> p with a label; pass vis = false to hide
    setArrow(p, vis, text, tone, color) {
      arrow.object.visible = vis;
      this.label.setVisible(vis);
      if (!vis) return;
      arrow.set({ x: 0, y: 0.3, z: 0 }, { x: p.x, y: 0.3, z: p.z });
      arrow.setColor(color);
      holder.position.set(p.x / 2, 0, p.z / 2);
      if (text !== this.labText) { this.labText = text; label.setText(text); }
      if (tone !== this.labTone) { this.labTone = tone; label.setTone(tone); }
    },
    setDot(p, vis, color) {
      dot.visible = vis;
      if (vis) { dot.position.set(p.x, 0.09, p.z); dot.material.color.set(color); }
    },
  };
}

// ---------------------------------------------------------------- case a

function buildA() {
  const { palette, L, retS } = S;
  const uwb = buildUwb();
  const out = { x: 0, z: 0 };
  const pos = (s, o) => {
    const p = retS.at(s, S.tmp);
    const k = smoothstep(L - 6, L, s);
    o.x = p.x + OFF_A.x * k;
    o.z = p.z + OFF_A.z * k;
    return p.heading;
  };
  const err = errOf(OFF_A);
  const errTxt = fmt2(err);
  return {
    frame(t) {
      const s = L * easeInOut(seg(t, 0, 12));
      const h = pos(s, out);
      S.mower.setPose(out.x, out.z, h);
      S.mower.setWheelRotation(s / WHEEL_R, s / WHEEL_R);
      S.mower.setBlade(false);

      const kRing = easeInOut(seg(t, 12, 13.5));
      uwb.thr.object.visible = t >= 12;
      uwb.setRings(OFF_A, kRing, t >= 12);
      const fixed = t >= 13.5;
      uwb.setDot(OFF_A, fixed, palette.lime);
      const showArrow = t >= 13.5;
      uwb.setArrow(OFF_A, showArrow, `คลาด ${errTxt} ม. (ตัวอย่าง)`, 'ok', palette.lime);

      const rows = [];
      if (t < 12) {
        rows.push({ label: 'วิ่งกลับตามถนนรอบสวน' });
        rows.push({ label: 'ระยะที่เหลือ', value: `${fmt1(Math.max(0, L - s))} ม.` });
      } else if (t < 15) {
        rows.push({ label: 'UWB วัดตำแหน่งอีกครั้ง', tone: 'info' });
        if (fixed) rows.push({ label: `คลาด ${errTxt} ม. (ตัวอย่าง)`, tone: 'ok' });
        rows.push({ label: `เกณฑ์ ${fmt2(THRESHOLD)} ม. (ตัวอย่าง)`, tone: 'muted' });
      } else {
        rows.push({ label: `บันทึกรอบนี้: คลาด ${errTxt} ม. · ผ่านเกณฑ์`, tone: 'ok' });
      }
      S.ctx.hud.set(rows);
      if (t >= 15) S.ctx.hud.banner('จบงาน', 'ok'); else S.ctx.hud.banner(null);
    },
  };
}

// ---------------------------------------------------------------- case b

function buildB() {
  const { palette, L, retS } = S;
  const uwb = buildUwb();
  const out = { x: 0, z: 0 };
  const s0 = Math.max(0, L - TAIL_B);
  const A = OFF_B;
  const B = END_B;
  const e0 = fmt2(errOf(A));
  const e1 = fmt2(errOf(B));
  let heading = 0;
  return {
    frame(t) {
      let travelled;
      if (t < 4) {
        // last 6 m of the return path; the offset grows as the mower arrives
        const s = s0 + (L - s0) * easeInOut(seg(t, 0, 4));
        const p = retS.at(s, S.tmp);
        const k = smoothstep(s0, L, s);
        out.x = p.x + A.x * k;
        out.z = p.z + A.z * k;
        heading = p.heading;
        travelled = s;
      } else {
        const k = easeInOut(seg(t, 7, 11));
        out.x = lerp(A.x, B.x, k);
        out.z = lerp(A.z, B.z, k);
        travelled = L + Math.hypot(A.x - B.x, A.z - B.z) * k;
        if (t < 7) heading = retS.at(L, S.tmp).heading;
      }
      S.mower.setPose(out.x, out.z, heading);
      S.mower.setWheelRotation(travelled / WHEEL_R, travelled / WHEEL_R);
      S.mower.setBlade(false);

      uwb.thr.object.visible = t >= 4;
      // first fix: rings 4..5.5, shown until 7. recheck: rings 11..12, shown to the end
      const first = t >= 4 && t < 7;
      const second = t >= 11;
      if (first) uwb.setRings(A, easeInOut(seg(t, 4, 5.5)), true);
      else if (second) uwb.setRings(B, easeInOut(seg(t, 11, 12)), true);
      else uwb.setRings(A, 0, false);

      const firstFix = first && t >= 5.5;
      const secondFix = second && t >= 12;
      uwb.setDot(firstFix ? A : B, firstFix || secondFix, firstFix ? palette.danger : palette.lime);
      if (firstFix) uwb.setArrow(A, true, `คลาด ${e0} ม. เกินเกณฑ์`, 'danger', palette.danger);
      else if (secondFix) uwb.setArrow(B, true, `คลาด ${e1} ม. ผ่าน`, 'ok', palette.lime);
      else uwb.setArrow(A, false, '', '', palette.danger);

      const rows = [];
      if (t < 4) {
        rows.push({ label: 'เข้าใกล้จุดเริ่มทางถนน' });
      } else if (t < 7) {
        rows.push({ label: 'UWB วัดตำแหน่ง', tone: 'info' });
        if (firstFix) rows.push({ label: `คลาด ${e0} ม. เกินเกณฑ์`, tone: 'danger' });
        rows.push({ label: `เกณฑ์ ${fmt2(THRESHOLD)} ม. (ตัวอย่าง)`, tone: 'muted' });
      } else if (t < 11) {
        rows.push({ label: 'ค่อยๆ ขยับเข้าหาจุดที่ UWB บอก', tone: 'warn' });
        rows.push({ label: 'ระยะถึงจุดเริ่ม', value: `${fmt2(errOf(out))} ม.` });
      } else if (t < 13) {
        rows.push({ label: 'วัดซ้ำด้วย UWB', tone: 'info' });
        if (secondFix) rows.push({ label: `คลาด ${e1} ม. ผ่าน`, tone: 'ok' });
      } else {
        rows.push({ label: `บันทึก: ต้องขยับแก้ ${fmt1(errOf(A))} ม. · ควรตรวจเส้นทางรอบนี้`, tone: 'warn' });
        rows.push({ label: 'ถ้าบีคอนขัดกัน → หยุดแจ้งคน', tone: 'muted' });
      }
      S.ctx.hud.set(rows);
      S.ctx.hud.banner(null);
    },
  };
}

// ---------------------------------------------------------------- module

export default {
  id: 'p2-8',
  title: 'กลับจุดเริ่มและยืนยันด้วย UWB',
  cases: CASES,

  mount(ctx) {
    S = blank();
    S.ctx = ctx;
    S.world = ctx.world;
    S.palette = FX.palette();
    S.raw = ctx.store.getMap();
    S.map = reviewedMap(ctx.store);
    const { orchard, mower } = buildBase(ctx, S.map, { canopy: 0.35, bladeOn: false });
    S.orchard = orchard;
    S.mower = mower;
    ctx.registerMower(mower);
  },

  setCase(caseId, { replay } = {}) {
    disposeCase();
    S.caseId = caseId;
    const raw = S.ctx.store.getMap();
    if (raw !== S.raw) {
      S.raw = raw;
      S.map = reviewedMap(S.ctx.store);
      S.orchard.update(S.map, 'reset');
    }
    const plan = planCoverage(S.map, { step: DEFAULTS.demoStep });
    S.plan = plan;
    S.retS = makeSampler(plan.ret);
    S.L = S.retS.length;
    // mowed swath fully drawn, return path brand-green
    const swath = trackFx(FX.makeSwathTrail(plan.mow, DEFAULTS.demoStep, { color: S.palette.mowed }));
    swath.setDistance(swath.length);
    const ribbon = trackFx(FX.makeRibbon(plan.ret, { width: 0.4, color: S.palette.brand, y: 0.05 }));
    ribbon.setProgress(1);
    S.mower.setBlade(false);
    S.cur = caseId === 'b' ? buildB() : buildA();
    // first frame pose before update() runs (also avoids one frame at the origin)
    const p0 = caseId === 'b' ? S.retS.at(Math.max(0, S.L - TAIL_B), S.tmp) : S.retS.at(0, S.tmp);
    S.mower.setPose(p0.x, p0.z, p0.heading);
    S.camIdx = camFor(0);
    applyCamera(S.camIdx === 0 ? VIEW_HIGH : VIEW_CP, 0);
    S.lastT = 0;
    if (!replay) S.ctx.createClip(returnCheck({ variant: caseId === 'b' ? 'offset' : 'ok' }));
  },

  update(t, dt) {
    if (!S || !S.cur) return;
    S.cur.frame(t);
    S.mower.tick(dt);
    S.lastT = t;
    const idx = camFor(t);
    if (idx !== S.camIdx) {
      S.camIdx = idx;
      applyCamera(idx === 0 ? VIEW_HIGH : VIEW_CP, 1.5);
    }
  },

  resetView() {
    if (!S) return;
    S.camIdx = camFor(S.lastT);
    applyCamera(S.camIdx === 0 ? VIEW_HIGH : VIEW_CP, 0.8);
  },

  unmount() {
    if (!S) return;
    disposeCase();
    S.mower.dispose();
    S.orchard.dispose();
    S = null;
  },
};
