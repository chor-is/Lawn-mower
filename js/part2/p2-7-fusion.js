// p2-7-fusion.js (T4) - Part 2, sub-part 7: IMU + wheel encoder + motor current + dead wheel vote, correcting Visual SLAM drift
// (PLAN p2-7-a..d).
//
// NOTES:
//  - Lane L2 (z = 18), mower drives x 10 -> 20 in 10 s then holds. Sensor values interpolate 0 -> final (VOTE_CASES in
//    clips/sensor-vote.js) with the disturbance shaped by the scene: mud x 13..17 (drive wheels spin faster), root at x = 14
//    (dead wheel lifts 4 cm for 1.5 s), dense grass x 12..18 (motor-current estimate under-reads).
//  - The vote rule is the one in TASKS T4 (median of 4, outlier if |v - median| > max(0.3 m, 5%), weighted mean of the rest);
//    >= 2 outliers would show "ไม่แน่ใจ → ชะลอ/หยุด" (no default variant reaches it).
//  - "Visual SLAM" is a concept ghost (violet, drifts up to 0.6 m, pulled back to the fused estimate at t = 10..12).
//  - Part labels use the PLAN text (driver box = "กระแสมอเตอร์ (BTS7960)") through the kit proxy, ON by default.

import * as THREE from 'three';
import * as FX from '../core/fx.js';
import { seg, easeInOut, smoothstep } from '../core/anim.js';
import {
  reviewedMap, laneZ, buildBase, createKit, createMower, groundPatch, disposeMesh, fmt1,
} from './p2b-common.js';
import sensorVote, { SENSORS, VOTE_CASES, vote, SLAM_DRIFT } from '../clips/sensor-vote.js';

const CASES = [
  {
    id: 'a', title: 'ปกติ ทุกตัวตรงกัน', duration: 14, loop: false, panel: 'clip',
    caption: 'IMU ตัวนับรอบล้อ กระแสมอเตอร์ และล้ออิสระ ต่างคำนวณระยะที่รถวิ่งได้ เมื่อทุกตัวใกล้กัน ระบบรวมเป็นค่าเดียว แล้วใช้ดึงตำแหน่งที่ Visual SLAM คาดไว้ไม่ให้เพี้ยนสะสม',
  },
  {
    id: 'b', title: 'ล้อลื่น ตัวนับรอบล้อผิด', duration: 14, loop: false, panel: 'clip',
    caption: 'ล้อขับหมุนฟรีบนพื้นลื่น ตัวนับรอบล้อจึงบอกระยะเกินจริง อีกสามตัวยังตรงกัน ระบบเห็นว่าค่าของล้อขับต่างจากกลุ่มเกินเกณฑ์ จึงไม่นับค่านั้นในช่วงนี้',
  },
  {
    id: 'c', title: 'ล้ออิสระลอย', duration: 14, loop: false, panel: 'clip',
    caption: 'ล้ออิสระไม่มีแรงขับจึงไม่ค่อยลื่น แต่ถ้าเด้งข้ามรากไม้ ล้อจะลอยและนับขาดไป ค่าที่ต่ำผิดกลุ่มนี้ก็ถูกตัดออกแบบเดียวกัน',
  },
  {
    id: 'd', title: 'หญ้าหนา กระแสมอเตอร์หลอก', duration: 14, loop: false, panel: 'clip',
    caption: 'ในหญ้าหนาหรือตอนขึ้นเนิน มอเตอร์ใช้กระแสสูง ระยะที่ประมาณจากมอเตอร์จึงคลาด เซนเซอร์ตัวใดตัวหนึ่งเพี้ยน อีกสามตัวยังตัดสินได้ แต่ถ้าเพี้ยนพร้อมกันหลายตัว รถจะชะลอและหยุด',
  },
];
const VARIANT = { a: 'normal', b: 'encoder', c: 'deadwheel', d: 'motor' };
const X0 = 10;
const X1 = 20;
const NOTE = 'ระยะจากมอเตอร์เป็นค่าประมาณจากแบบจำลองอย่างหยาบ และระยะจาก IMU เชื่อได้เฉพาะช่วงสั้น ค่าในภาพนี้เป็นค่าตัวอย่างทั้งหมด';

let S = null;

function blank() {
  return {
    ctx: null, world: null, map: null, lz: 18, orchard: null, mower: null, ghost: null, kit: null, palette: null,
    caseId: null, variant: 'normal', disp: [], hlKey: '', arrow: null, glabel: null, vals: {}, deadLift: -1, lastBanner: '',
  };
}

function caseCam() {
  S.world.follow(S.mower.object, { offset: [-3, 2.5, 3.5], lookAhead: 0, damp: 4 });
}

function disposeCase() {
  for (const f of S.disp.splice(0)) { try { f(); } catch (_) { /* ignore */ } }
}

function track(obj) {
  S.world.root.add(obj);
  S.disp.push(() => disposeMesh(obj));
  return obj;
}

// sensor readings (m) at case time t for the current variant
function readings(t, out) {
  const k = Math.min(t, 10) / 10;
  const f = VOTE_CASES[S.variant];
  const tt = Math.min(t, 10);
  out.imu = f.imu * k;
  out.drive = f.drive * k;
  out.motor = f.motor * k;
  out.dead = f.dead * k;
  if (S.variant === 'encoder') {
    // slope 1.0, then 1.6 inside the mud (t 3..7), then 1.0 again -> 12.4 at t = 10
    out.drive = tt <= 3 ? tt : tt <= 7 ? 3 + (tt - 3) * 1.6 : 9.4 + (tt - 7);
  } else if (S.variant === 'deadwheel') {
    out.dead = tt - 0.8 * seg(tt, 4.4, 5.9);
  } else if (S.variant === 'motor') {
    out.motor = tt <= 2 ? tt : tt <= 8 ? 2 + (tt - 2) * (6.6 / 6 - 0.3333 * 0 ) * (0.7667 / (6.6 / 6)) : 6.6 + (tt - 8);
  }
  return out;
}

function highlight(key, names, color) {
  if (S.hlKey === key) return;
  S.hlKey = key;
  S.mower.highlight(names, { color, pulse: true });
}

// ---------------------------------------------------------------- module

export default {
  id: 'p2-7',
  title: '4 เซนเซอร์ช่วยกันแก้ค่าคลาด',
  cases: CASES,

  mount(ctx) {
    S = blank();
    S.ctx = ctx;
    S.world = ctx.world;
    S.palette = FX.palette();
    S.map = reviewedMap(ctx.store, { clearPath: { lane: 2, x0: 10, x1: 20 } });
    S.lz = laneZ(S.map, 2);
    const { orchard, mower } = buildBase(ctx, S.map, { canopy: 0.6, bladeOn: true });
    S.orchard = orchard;
    S.mower = mower;
    S.ghost = createMower({ ghost: true, color: S.palette.uwb, opacity: 0.42 });
    ctx.world.root.add(S.ghost.object);
    S.glabel = ctx.world.labels.add(S.ghost.object, 'Visual SLAM', { tone: 'info', offset: [0, 1.0, 0] });
    S.arrow = FX.makeArrow3D({ x: 0, y: 0.6, z: 0 }, { x: 1, y: 0.6, z: 0 }, { color: S.palette.lime, head: 0.25 });
    ctx.world.root.add(S.arrow.object);
    S.arrow.object.visible = false;
    S.kit = createKit(ctx, mower, {
      labelsOn: true,
      labels: [
        { part: 'imu', text: 'IMU', tone: 'default', offset: [0, 0.2, 0] },
        { part: 'encoderL', text: 'ตัวนับรอบล้อ', tone: 'default', offset: [0, 0.14, 0] },
        { part: 'encoderR', text: 'ตัวนับรอบล้อ', tone: 'default', offset: [0, 0.14, 0] },
        { part: 'driverBox', text: 'กระแสมอเตอร์ (BTS7960)', tone: 'warn', offset: [0, 0.16, 0] },
        { part: 'deadWheel', text: 'ล้ออิสระ', tone: 'default', offset: [0, 0.05, 0] },
        { part: 'bumperSwitches', text: 'สวิตช์กันชน', tone: 'danger', offset: [0, 0.1, 0], onlyExploded: true },
        { part: 'frontCam', text: 'กล้องหน้า', tone: 'info', offset: [0, 0.12, 0], onlyExploded: true },
        { part: 'depthCam', text: 'กล้องวัดความลึก (หันซ้าย)', tone: 'info', offset: [0, 0.1, 0], onlyExploded: true },
      ],
      camExplode: [-2.5, 2.1, 3.2],
      caseCam,
    });
    ctx.registerMower(S.kit.proxy, { labels: true });
  },

  setCase(caseId, { replay } = {}) {
    disposeCase();
    S.caseId = caseId;
    S.variant = VARIANT[caseId] || 'normal';
    S.hlKey = '';
    S.deadLift = -1;
    S.lastBanner = '';
    S.kit.reset();
    S.mower.clearHighlight();
    S.mower.setPose(X0, S.lz, 0);
    S.mower.setDeadWheel({ rotation: 0, lift: 0 });
    const { lz } = S;
    const v = S.variant;
    if (v === 'encoder') {
      const mud = groundPatch(13, lz - 1.3, 17, lz + 1.3, '#4a3322', { roughness: 0.25, y: 0.02 });
      track(mud);
      const l = S.world.labels.add(mud, 'พื้นลื่น', { tone: 'warn', offset: [0, 0.4, 0] });
      S.disp.push(() => l.remove());
    } else if (v === 'deadwheel') {
      const root = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.07, 1.9, 8).rotateX(Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(S.palette.trunk), roughness: 0.9 }),
      );
      root.position.set(14, 0.02, lz);
      track(root);
      const l = S.world.labels.add(root, 'รากไม้', { tone: 'warn', offset: [0, 0.5, 0] });
      S.disp.push(() => l.remove());
    } else if (v === 'motor') {
      const grass = FX.makeGrassPatch(12, lz - 2.2, 18, lz + 2.2, { density: 70, height: 0.55 });
      track(grass.object);
      const anchor = new THREE.Object3D();
      anchor.position.set(15, 0.5, lz - 2.2);
      track(anchor);
      const l = S.world.labels.add(anchor, 'หญ้าหนา', { tone: 'warn' });
      S.disp.push(() => l.remove());
    }
    caseCam();
    if (!replay) {
      S.ctx.createClip(sensorVote({ variant: v }));
      const note = document.createElement('p');
      note.className = 'p2b-note';
      note.textContent = NOTE;
      S.ctx.panelEl.appendChild(note);
      S.kit.addUI(S.ctx.panelEl);
    }
  },

  update(t, dt) {
    if (!S) return;
    const { mower, ghost, lz } = S;
    const x = X0 + Math.min(t, 10) * ((X1 - X0) / 10);
    mower.setPose(x, lz, 0);
    const vals = readings(t, S.vals);
    const r = vote(vals);
    const a = vals.drive / 0.152;
    mower.setWheelRotation(a, a);
    // dead wheel: spins with its own count, lifts over the root
    let lift = 0;
    if (S.variant === 'deadwheel') lift = 0.04 * (smoothstep(4.4, 4.6, t) - smoothstep(5.7, 5.9, t));
    mower.setDeadWheel({ rotation: vals.dead / 0.08, lift });
    mower.tick(dt);
    S.kit.tick();

    // highlights: all four sensors, or only the one the vote threw out
    if (S.variant === 'motor' && t >= 2) highlight('motor', ['driverBox'], S.palette.warn);
    else if (r.outliers.drive) highlight('drive', ['encoderL', 'encoderR'], S.palette.danger);
    else if (r.outliers.dead) highlight('dead', ['deadWheel'], S.palette.danger);
    else if (r.outliers.motor) highlight('motor2', ['driverBox'], S.palette.danger);
    else highlight('all', ['imu', 'encoderL', 'encoderR', 'driverBox', 'deadWheel'], S.palette.lime);

    // Visual SLAM ghost: drifts ahead / aside, pulled back at t = 10..12
    const drift = easeInOut(seg(t, 0, 10)) * (1 - easeInOut(seg(t, 10, 12)));
    const gx = x + 0.6 * SLAM_DRIFT * 1.0 * drift;
    const gz = lz + 0.8 * SLAM_DRIFT * drift;
    ghost.setPose(gx, gz, 0);
    const pulling = t >= 10 && t < 12;
    S.arrow.object.visible = pulling;
    if (pulling) S.arrow.set({ x: gx, y: 0.7, z: gz }, { x, y: 0.7, z: lz });

    const rows = SENSORS.map((s) => ({
      label: s.label,
      value: `${fmt1(vals[s.key])} ม.${r.outliers[s.key] ? ' · ไม่นับ' : ''}`,
      tone: r.outliers[s.key] ? 'danger' : undefined,
    }));
    rows.push({ label: 'รวม', value: `${fmt1(r.fused)} ม.` });
    rows.push({ label: 'ค่าเป็นตัวอย่าง', tone: 'muted' });
    if (r.nOut >= 2) rows.push({ label: 'ไม่แน่ใจ → ชะลอ/หยุด', tone: 'danger' });
    S.ctx.hud.set(rows);
    if (pulling) S.ctx.hud.banner('แก้ค่าเพี้ยนของ SLAM', 'info');
    else S.ctx.hud.banner(null);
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
    if (S.glabel) S.glabel.remove();
    S.arrow.dispose();
    S.ghost.dispose();
    S.mower.dispose();
    S.orchard.dispose();
    S = null;
  },
};
