// p2-5-frontcam.js (T4) - Part 2, sub-part 5: front camera, living things vs obstacles vs trees (PLAN p2-5-a..d).
//
// NOTES:
//  - Orchard map: reviewedMap() (truth labels when nothing was reviewed), lane L2 (z = 18 at the default spacing).
//  - The stop / slow / wait behaviour is SIMULATED from the geometry (risk / watch zones attached to the mower) in
//    clips/risk-zone.js (simulate); the 14 s timelines of the actors were tuned so the events land on the PLAN times.
//  - Frame confidences ("คน 0.93") and the zone sizes are illustrative; the HUD says so.
//  - Extra panel content: honesty note about forward ground hazards (PLAN section 6) and the exploded-view button.

import * as FX from '../core/fx.js';
import { seg } from '../core/anim.js';
import {
  reviewedMap, laneZ, buildBase, createKit, keyframes, integrateSpeed, fmt1, raiseOrder, PART_NAMES,
} from './p2b-common.js';
import riskZoneClip, { RISK, WATCH, CAM, SCENARIOS, simulate, actorAt, inFov, detourOffset } from '../clips/risk-zone.js';

const CASES = [
  {
    id: 'a', title: 'คนเดินเข้ามา', duration: 14, loop: false, panel: 'clip',
    caption: 'กล้องหน้าจับได้ว่ามีคนเข้ามาในเขตเสี่ยงหน้ารถ รถหยุดทันทีและดับเครื่องใบมีด แม้คนเดินออกไปแล้ว รถก็ไม่ออกตัวเอง ต้องให้คนตรวจแล้วสั่งเริ่มใหม่',
  },
  {
    id: 'b', title: 'สุนัขหรือแมว', duration: 14, loop: false, panel: 'clip',
    caption: 'สุนัขหรือแมวเคลื่อนที่เร็วและเปลี่ยนทิศได้ทันที ถ้าเข้ามาในเขตเสี่ยงรถจะหยุด เมื่อสัตว์ออกไปพ้นเขตแล้วรอเพิ่มอีกครู่จึงค่อยออกตัวช้าๆ ถ้าสัตว์เข้ามาใกล้ตัวรถมาก ระบบจะดับเครื่องใบมีดด้วย',
  },
  {
    id: 'c', title: 'ของขวางทาง', duration: 14, loop: false, panel: 'clip',
    caption: 'ถังหรือกิ่งไม้บนเส้นทางเป็นของไม่มีชีวิต รถไม่ต้องหยุดนาน แต่ชะลอแล้ววางทางอ้อมโดยเว้นระยะ จากนั้นกลับเข้าเส้นเดิม ถ้าอ้อมไม่ได้จึงหยุดรอคน',
  },
  {
    id: 'd', title: 'ต้นไม้ข้างทาง ไม่ต้องหยุด', duration: 14, loop: false, panel: 'clip',
    caption: 'ต้นทุเรียนสองข้างอยู่ในภาพตลอดเวลา แต่อยู่นอกเขตเสี่ยงที่รถกำลังจะวิ่งผ่าน รถจึงวิ่งต่อได้ ระบบหยุดเฉพาะเมื่อมีของอยู่บนทางหรือในเขตเสี่ยงเท่านั้น',
  },
];

const VARIANT = { a: 'person', b: 'animal', c: 'object', d: 'trees' };
const CONF = { person: 0.93, animal: 0.88 };
const NOTE = 'กล้องวัดความลึกของรถหันซ้ายเพื่อมองลำต้น ส่วนของที่อยู่บนพื้นด้านหน้า เช่น หลุมหรือคู ต้องพึ่งกล้องหน้า LiDAR และเขตแดงที่วาดไว้ในแผนที่ จึงต้องวาดหลุมและคูเป็นเขตแดงเสมอ';

let S = null;

function blank() {
  return {
    ctx: null, world: null, map: null, lz: 18, orchard: null, mower: null, fov: null, risk: null, watch: null, kit: null,
    caseId: null, cur: null, disp: [], x0: 8, lastBlade: null, lastZoneColor: null, lastKey: '',
  };
}

function caseCam() {
  S.world.follow(S.mower.object, { offset: [-6, 3.2, 0], lookAhead: 6, damp: 4 });
}

function disposeCase() {
  for (const f of S.disp.splice(0)) { try { f(); } catch (_) { /* ignore */ } }
  S.cur = null;
}

function makeFrame(target, text, tone, offY) {
  const f = FX.makeDetectionFrame(S.world, target, text, tone);
  f.setOffset(0, offY, 0);
  f.setVisible(false);
  S.disp.push(() => f.remove());
  return { f, vis: false, text, tone };
}

function setFrame(fr, vis, text, tone) {
  if (fr.vis !== vis) { fr.vis = vis; fr.f.setVisible(vis); }
  if (!vis) return;
  if (text !== fr.text) { fr.text = text; fr.f.setText(text); }
  if (tone !== fr.tone) { fr.tone = tone; fr.f.setTone(tone); }
}

function setZoneColor(hex) {
  if (S.lastZoneColor === hex) return;
  S.lastZoneColor = hex;
  S.risk.setColor(hex);
}

function setBlade(on) {
  if (S.lastBlade === on) return;
  S.lastBlade = on;
  S.mower.setBlade(on);
}

function driveWheels(dist) {
  const a = dist / 0.152;
  S.mower.setWheelRotation(a, a);
}

// ---------------------------------------------------------------- per-case builders

function buildLiving(variant) {
  const { world, lz } = S;
  const sc = SCENARIOS[variant];
  const sim = simulate(sc);
  const actor = variant === 'person' ? FX.makePerson() : FX.makeDog();
  world.root.add(actor);
  S.disp.push(() => actor.dispose());
  const fr = makeFrame(actor, '', 'warn', variant === 'person' ? 0.9 : 0.4);
  const a = { x: 0, z: 0, h: 0 };
  const isPerson = variant === 'person';
  return {
    frame(t) {
      const m = sim.at(t);
      S.mower.setPose(m.x, lz, 0);
      driveWheels(m.x - S.x0);
      setBlade(!m.bladeOff);
      actorAt(sc, t, a);
      actor.position.set(a.x, 0, lz + a.z);
      actor.rotation.y = -a.h;
      actor.setWalk(a.z * 1.15, 1);
      const seen = inFov(m.x, 0, 0, a.x, a.z);
      const tone = m.inRisk ? 'danger' : (m.inWatch ? 'warn' : 'default');
      setFrame(fr, seen, `${sc.cls} ${CONF[variant].toFixed(2)}`, tone);
      setZoneColor(S.palette.danger);

      const rows = [
        { label: 'ความเร็ว', value: `${fmt1(m.v)} ม./วิ` },
        { label: 'ใบมีด', value: m.bladeOff ? 'ดับ' : 'หมุน', tone: m.bladeOff ? 'danger' : 'ok' },
      ];
      if (m.state === 1) rows.push({ label: 'สิ่งมีชีวิตในเขตเฝ้าระวัง → ชะลอ', tone: 'warn' });
      else if (m.state === 2 && isPerson) rows.push({ label: 'รอคนตรวจและสั่งเริ่มใหม่', tone: 'danger' });
      else if (m.state === 2) rows.push({ label: 'สัตว์อยู่ในเขตเสี่ยง → หยุดรอ', tone: 'danger' });
      else if (m.state === 3) rows.push({ label: `พ้นเขตแล้ว รออีก ${Math.ceil(m.countdown)} วิ (ตัวอย่าง 5 วิ)`, tone: 'warn' });
      else if (m.state === 4) rows.push({ label: 'ออกตัวช้าๆ', tone: 'ok' });
      rows.push({ label: 'ค่าความมั่นใจเป็นตัวอย่าง', tone: 'muted' });
      S.ctx.hud.set(rows);
      if (isPerson && m.state === 2) S.ctx.hud.banner('หยุด · ดับเครื่องใบมีด', 'danger');
      else if (!isPerson && (m.state === 2 || m.state === 3)) S.ctx.hud.banner('หยุด · สิ่งมีชีวิต', 'danger');
      else if (m.state === 4) S.ctx.hud.banner('ออกตัวช้าๆ', 'ok');
      else S.ctx.hud.banner(null);
    },
  };
}

function buildObject() {
  const { world, lz } = S;
  const sc = SCENARIOS.object;
  const bx = sc.bucketX;
  const bucket = FX.makeBucket();
  bucket.position.set(bx, 0, lz);
  world.root.add(bucket);
  S.disp.push(() => bucket.dispose());
  const fr = makeFrame(bucket, 'ถัง (ไม่มีชีวิต)', 'info', 0.45);
  const posAt = integrateSpeed(sc.speed, 14, sc.x0);
  const speedAt = keyframes(sc.speed);
  const pts = [];
  for (let x = bx - 5; x <= bx + 5.01; x += 0.2) pts.push({ x, z: lz + detourOffset(x, bx, sc.offset) });
  const ribbon = FX.makeRibbon(pts, { width: 0.2, color: S.palette.lime, y: 0.05 });
  world.root.add(ribbon.object);
  ribbon.setProgress(0);
  S.disp.push(() => ribbon.dispose());
  const tmp = [0];
  return {
    frame(t) {
      const x = posAt(t);
      const z = detourOffset(x, bx, sc.offset);
      const dz = (detourOffset(x + 0.05, bx, sc.offset) - detourOffset(x - 0.05, bx, sc.offset)) / 0.1;
      S.mower.setPose(x, lz + z, Math.atan(dz));
      driveWheels(x - S.x0);
      setBlade(true);
      const rel = bx - x;
      setFrame(fr, rel <= 6.2 && rel > -0.4, 'ถัง (ไม่มีชีวิต)', 'info');
      ribbon.setProgress(seg(t, 3, 4.5));
      setZoneColor(S.palette.danger);
      const v = speedAt(t, tmp)[0];
      const rows = [{ label: 'ความเร็ว', value: `${fmt1(v)} ม./วิ` }];
      if (t < 3) rows.push({ label: 'วิ่งตามเส้นเดิม', tone: 'muted' });
      else if (t < 11) rows.push({ label: 'ของไม่มีชีวิตบนทาง → ชะลอแล้ววางทางอ้อม', tone: 'warn' });
      else rows.push({ label: 'อ้อมแล้ว กลับเข้าเส้นเดิม', tone: 'ok' });
      S.ctx.hud.set(rows);
      S.ctx.hud.banner(null);
    },
  };
}

function buildTrees() {
  const { map, orchard, lz } = S;
  const frames = [];
  for (const tr of map.trees) {
    if (Math.abs(tr.z - lz) > 5) continue; // only the two rows beside lane L2
    const g = orchard.getTreeObject(tr.id);
    if (!g) continue;
    frames.push({ tr, fr: makeFrame(g, 'ต้นไม้ · นอกเขตเสี่ยง', 'muted', 1.9) });
  }
  const x1 = 24;
  return {
    frame(t) {
      const x = S.x0 + (x1 - S.x0) * (t / 14);
      S.mower.setPose(x, lz, 0);
      driveWheels(x - S.x0);
      setBlade(true);
      let n = 0;
      for (const { tr, fr } of frames) {
        const seen = inFov(x, lz, 0, tr.x, tr.z);
        if (seen) n++;
        setFrame(fr, seen, 'ต้นไม้ · นอกเขตเสี่ยง', 'muted');
      }
      setZoneColor(S.palette.lidar);
      S.ctx.hud.set([
        { label: 'ความเร็ว', value: `${fmt1((x1 - S.x0) / 14)} ม./วิ` },
        { label: 'ต้นไม้ในภาพ', value: `${n} ต้น` },
        { label: 'ทางโล่ง', tone: 'ok' },
        { label: 'ค่าความมั่นใจเป็นตัวอย่าง', tone: 'muted' },
      ]);
      if (t >= 9 && t < 12) S.ctx.hud.banner('ถ้าหยุดทุกครั้งที่เห็นต้นไม้ รถจะไม่ได้วิ่งเลย', 'muted');
      else S.ctx.hud.banner(null);
    },
  };
}

// ---------------------------------------------------------------- module

export default {
  id: 'p2-5',
  title: 'กล้องหน้า: สิ่งมีชีวิตและสิ่งกีดขวาง',
  cases: CASES,

  mount(ctx) {
    S = blank();
    S.ctx = ctx;
    S.world = ctx.world;
    S.palette = FX.palette();
    S.map = reviewedMap(ctx.store, { clearPath: { lane: 2, x0: 8, x1: 24 } });
    S.lz = laneZ(S.map, 2);
    const { orchard, mower } = buildBase(ctx, S.map, { canopy: 0.7 });
    S.orchard = orchard;
    S.mower = mower;
    mower.setPose(S.x0, S.lz, 0);
    S.fov = FX.makeFov({ hFov: CAM.halfFov * 2, range: 8, axis: '+x', color: S.palette.front, opacity: 0.13 });
    mower.sensors.frontCam.add(S.fov.object);
    S.watch = FX.makeGroundRect(WATCH.x0, -WATCH.hw, WATCH.x1, WATCH.hw, { color: S.palette.warn, opacity: 0.18 });
    S.risk = FX.makeGroundRect(RISK.x0, -RISK.hw, RISK.x1, RISK.hw, { color: S.palette.danger, opacity: 0.3 });
    raiseOrder(S.risk, 1);
    mower.object.add(S.watch.object, S.risk.object);
    S.kit = createKit(ctx, mower, {
      labels: [
        { part: 'frontCam', text: PART_NAMES.frontCam, tone: 'info', offset: [0, 0.12, 0] },
        { part: 'lidar', text: PART_NAMES.lidar, tone: 'ok', offset: [0, 0.1, 0] },
        { part: 'bumper', text: PART_NAMES.bumper, tone: 'danger', offset: [0, 0.1, 0] },
        { part: 'imu', text: PART_NAMES.imu, tone: 'default', offset: [0, 0.2, 0], onlyExploded: true },
        { part: 'encoderL', text: PART_NAMES.encoderL, tone: 'default', offset: [0, 0.12, 0], onlyExploded: true },
        { part: 'deadWheel', text: PART_NAMES.deadWheel, tone: 'default', offset: [0, 0.05, 0], onlyExploded: true },
        { part: 'bumperSwitches', text: PART_NAMES.bumperSwitches, tone: 'danger', offset: [0, 0.1, 0], onlyExploded: true },
      ],
      camExplode: [-2.5, 2.1, 3.2],
      caseCam,
    });
    ctx.registerMower(S.kit.proxy);
  },

  setCase(caseId, { replay } = {}) {
    disposeCase();
    S.caseId = caseId;
    S.lastBlade = null;
    S.lastZoneColor = null;
    S.kit.reset();
    S.mower.setPose(S.x0, S.lz, 0);
    S.mower.setBlade(true);
    S.mower.clearHighlight();
    const variant = VARIANT[caseId] || 'person';
    if (variant === 'person' || variant === 'animal') S.cur = buildLiving(variant);
    else if (variant === 'object') S.cur = buildObject();
    else S.cur = buildTrees();
    caseCam();
    if (!replay) {
      S.ctx.createClip(riskZoneClip({ variant }));
      const note = document.createElement('p');
      note.className = 'p2b-note';
      note.textContent = NOTE;
      S.ctx.panelEl.appendChild(note);
      S.kit.addUI(S.ctx.panelEl);
    }
  },

  update(t, dt) {
    if (!S || !S.cur) return;
    S.cur.frame(t);
    S.mower.tick(dt);
    S.kit.tick();
  },

  resetView() {
    if (!S) return;
    S.kit.reset();
    caseCam();
  },

  unmount() {
    if (!S) return;
    disposeCase();
    S.kit.dispose();
    if (S.fov) S.fov.dispose();
    if (S.risk) S.risk.dispose();
    if (S.watch) S.watch.dispose();
    S.mower.dispose();
    S.orchard.dispose();
    S = null;
  },
};
