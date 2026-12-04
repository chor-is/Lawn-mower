// p2-6-bump.js (T4) - Part 2, sub-part 6: bumper hit -> stop -> back up -> turn -> pass (PLAN p2-6-a..c).
//
// NOTES:
//  - Lane L1 (z = 10). The default hole zone (12, 10) sits on this lane and would be drawn under the driving mower, so this
//    sub-part builds its orchard from a map WITHOUT zones of type 'hole' (pond and ditch are far away and stay).
//  - Contact is drawn at x = 13.35 (bumper face touches the 0.13 m stump at x = 14); the sideways step is 1.1 m at 30 degrees
//    (about 0.55 m to the side) so the body edge clears the stump roots. A second camera move at t = 11 follows the pass.
//  - Case c draws the 4 normally-closed switches in series as tubes under mower.object, and cuts one wire at t = 3.
//  - The sensor labels (toolbar "ป้ายชิ้นส่วน") and the exploded view come from p2b-common createKit.

import * as THREE from 'three';
import * as FX from '../core/fx.js';
import { seg } from '../core/anim.js';
import {
  reviewedMap, laneZ, buildBase, createKit, keyframes, fmt1, disposeMesh, PART_NAMES,
} from './p2b-common.js';
import bumpSequence from '../clips/bump-sequence.js';

const CASES = [
  {
    id: 'a', title: 'ชนแล้วขยับออกข้าง', duration: 14, loop: false, panel: 'clip',
    caption: 'ถ้ามีของที่กล้องมองไม่เห็น เช่นตอไม้เตี้ยในหญ้า กันชนหน้าจะถูกดันจนสวิตช์ทำงาน รถหยุดทันที ถอยเล็กน้อย แล้วเลี้ยวขยับออกด้านข้างเพื่ออ้อมผ่าน และจดจุดนั้นไว้ในแผนที่',
  },
  {
    id: 'b', title: 'ชนซ้ำ', duration: 14, loop: false, panel: 'clip',
    caption: 'ถ้าอ้อมแล้วยังชนซ้ำ แปลว่าทางนั้นไปต่อไม่ได้ รถจะหยุดนิ่งและแจ้งคน แทนที่จะพยายามดันไปเอง',
  },
  {
    id: 'c', title: 'สายขาดก็หยุด', duration: 10, loop: false, panel: 'clip',
    caption: 'สวิตช์กันชนต่อแบบปกติปิดวงจรและต่ออนุกรมกัน ถ้าสายหลุดหรือขาด ESP32 จะเห็นเหมือนโดนชนแล้วหยุดรถทันที ความเสียหายของสายจึงจบที่การหยุดซึ่งปลอดภัยไว้ก่อน',
  },
];

const STUMP_X = 14;
const HIT_X = 13.35;
const BRANCH_X = 15.2;
const D30 = Math.PI / 6;
const STEP = 1.1;

// pose keyframes [t, x, z(rel lane), heading]
const SX = HIT_X - 0.4;
const SIDE_X = SX + STEP * Math.cos(D30);
const SIDE_Z = STEP * Math.sin(D30);
const KEYS_A = [
  [0, 9, 0, 0], [4, HIT_X, 0, 0], [5, HIT_X, 0, 0], [7, SX, 0, 0], [9, SX, 0, D30], [11, SIDE_X, SIDE_Z, D30],
  [12.5, SIDE_X, SIDE_Z, 0], [14, SIDE_X + 1.7, SIDE_Z, 0],
];
const KEYS_B = [
  [0, 9, 0, 0], [4, HIT_X, 0, 0], [5, HIT_X, 0, 0], [7, SX, 0, 0], [9, SX, 0, D30], [11, SIDE_X, SIDE_Z, D30],
  [12.5, SIDE_X, SIDE_Z, 0], [13, BRANCH_X - 0.6, SIDE_Z, 0], [14, BRANCH_X - 0.6, SIDE_Z, 0],
];

let S = null;

function blank() {
  return {
    ctx: null, world: null, map: null, lz: 10, orchard: null, mower: null, kit: null, palette: null,
    caseId: null, cur: null, disp: [], phase: -1, camIdx: 0, hlKey: '', lastPush: -1,
  };
}

function setCam(idx) {
  S.camIdx = idx;
  const { world, lz } = S;
  if (S.caseId === 'c') {
    const p = S.mower.getPose();
    world.setView({ pos: [p.x + 1.6, 1.0, lz + 1.4], target: [p.x + 0.55, 0.2, lz] }, idx === 0 ? 0.8 : 0.8);
  } else if (idx === 0) {
    world.setView({ pos: [13.5, 1.3, lz + 2.5], target: [13, 0.2, lz] }, 0.8);
  } else {
    world.setView({ pos: [14.7, 1.4, lz + 2.8], target: [14.3, 0.25, lz + 0.3] }, 1.0);
  }
}

function caseCam() { setCam(S.camIdx); }

function disposeCase() {
  for (const f of S.disp.splice(0)) { try { f(); } catch (_) { /* ignore */ } }
  S.cur = null;
}

function track(obj, add = true) {
  if (add) S.world.root.add(obj);
  S.disp.push(() => disposeMesh(obj));
  return obj;
}

function highlight(names, color) {
  const key = names.join(',') + color;
  if (S.hlKey === key) return;
  S.hlKey = key;
  if (!names.length) S.mower.clearHighlight();
  else S.mower.highlight(names, { color, pulse: true });
}

// signed distance travelled along the heading, sampled at 1/60 s
function distTable(poseAt, duration) {
  const dt = 1 / 60;
  const n = Math.ceil(duration / dt) + 2;
  const D = new Float32Array(n);
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  let s = 0;
  for (let i = 0; i < n; i++) {
    D[i] = s;
    poseAt(i * dt, a);
    poseAt((i + 1) * dt, b);
    s += (b[0] - a[0]) * Math.cos(a[2]) + (b[1] - a[1]) * Math.sin(a[2]);
  }
  return (t) => {
    const p = Math.max(0, t) / dt;
    const i = Math.min(n - 2, Math.floor(p));
    return D[i] + (D[i + 1] - D[i]) * (p - i);
  };
}

// ---------------------------------------------------------------- cases a / b

function buildDrive(second) {
  const { lz, palette } = S;
  const stump = FX.makeStump();
  stump.position.set(STUMP_X, 0, lz);
  track(stump);
  const tuft = FX.makeGrassPatch(13.4, lz - 0.6, 14.6, lz + 0.6, { density: 70, height: 0.5 });
  track(tuft.object);
  if (second) {
    const br = FX.makeBranch();
    br.scale.setScalar(1.2 / 1.4);
    br.rotation.y = Math.PI / 2;
    br.position.set(BRANCH_X, 0, lz + SIDE_Z);
    track(br);
    const tuft2 = FX.makeGrassPatch(14.7, lz + SIDE_Z - 0.9, 15.7, lz + SIDE_Z + 0.9, { density: 60, height: 0.4 });
    track(tuft2.object);
  }
  // red X + label at the stump
  const marker = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(palette.danger), side: THREE.DoubleSide });
  for (const r of [Math.PI / 4, -Math.PI / 4]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.02, 0.09), mat);
    b.rotation.y = r;
    b.position.y = 0.06;
    marker.add(b);
  }
  marker.position.set(STUMP_X, 0, lz);
  marker.visible = false;
  track(marker);
  const mlabel = S.world.labels.add(marker, 'จดไว้ในแผนที่', { tone: 'danger', offset: [0, 0.9, 0] });
  mlabel.setVisible(false);
  S.disp.push(() => { mlabel.remove(); mat.dispose(); });
  const alert = FX.makeSprite('alert', { size: 0.7 });
  alert.object.position.set(0, 1.3, 0);
  alert.object.visible = false;
  S.mower.object.add(alert.object);
  S.disp.push(() => alert.dispose());

  const keys = second ? KEYS_B : KEYS_A;
  const poseAt = keyframes(keys);
  const dist = distTable(poseAt, 14);
  const p = [0, 0, 0];
  let markerOn = false;
  return {
    frame(t) {
      poseAt(t, p);
      S.mower.setPose(p[0], lz + p[1], p[2]);
      const d = dist(t) / 0.152;
      S.mower.setWheelRotation(d, d);
      S.mower.setBlade(true);
      const hit1 = t >= 4 && t < 7;
      const hit2 = second && t >= 13;
      const push = (t >= 4 && t < 5) || hit2 ? 0.03 : 0;
      if (push !== S.lastPush) { S.lastPush = push; S.mower.setBumperPush(push); }
      highlight(hit1 || hit2 ? ['bumperSwitches'] : [], S.palette.danger);

      const on = t >= 12.5;
      if (on !== markerOn) { markerOn = on; marker.visible = on; mlabel.setVisible(on); }
      alert.object.visible = hit2 && Math.floor(t * 3) % 2 === 0;

      // camera phases
      const ph = t >= 11 ? 1 : 0;
      if (ph !== S.phase) {
        S.phase = ph;
        S.camIdx = ph;
        if (!S.kit.exploded) caseCam();
      }

      let state = 'วิ่ง';
      if (t >= 4) state = 'หยุด';
      if (t >= 5) state = 'ถอย';
      if (t >= 7) state = 'เลี้ยว';
      if (t >= 9) state = 'อ้อม';
      if (t >= 12.5) state = 'ไปต่อ';
      if (second && t >= 13) state = 'หยุดรอคน';
      const sw = hit1 || hit2;
      S.ctx.hud.set([
        { label: 'สถานะ', value: state, tone: state === 'หยุด' || state === 'หยุดรอคน' ? 'danger' : undefined },
        { label: 'สวิตช์กันชน', value: sw ? 'ทำงาน' : 'ปกติ', tone: sw ? 'danger' : 'ok' },
        { label: 'ความเร็ว', value: `${fmt1(Math.abs(poseAtSpeed(poseAt, t)))} ม./วิ` },
      ]);
      if (hit2) S.ctx.hud.banner('ชนซ้ำ 2 ครั้ง → หยุดรอคน', 'danger');
      else if (hit1 && t < 7) S.ctx.hud.banner('กันชนโดน → หยุดทันที', 'danger');
      else S.ctx.hud.banner(null);
    },
  };
}

const _q = [0, 0, 0];
const _r = [0, 0, 0];
function poseAtSpeed(poseAt, t) {
  const c = Math.min(13.95, Math.max(0.05, t));
  poseAt(c - 0.05, _q);
  poseAt(c + 0.05, _r);
  return ((_r[0] - _q[0]) * Math.cos(_q[2]) + (_r[1] - _q[1]) * Math.sin(_q[2])) / 0.1;
}

// ---------------------------------------------------------------- case c: wires

function tubeBetween(points, color, radius = 0.008) {
  const curve = points.length === 2
    ? new THREE.LineCurve3(new THREE.Vector3(...points[0]), new THREE.Vector3(...points[1]))
    : new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q)), false, 'catmullrom', 0.05);
  const geo = new THREE.TubeGeometry(curve, Math.max(2, points.length * 8), radius, 6, false);
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color) });
  return new THREE.Mesh(geo, mat);
}

function buildWire() {
  const { lz, palette } = S;
  const mower = S.mower;
  const X = 0.445;
  const Y = 0.2;
  const lead = [[-0.13, 0.4, -0.04], [-0.13, 0.34, -0.2], [0.4, 0.34, -0.2], [X, Y + 0.02, -0.24]];
  const ret = [[X, Y + 0.02, 0.24], [0.4, 0.34, 0.2], [-0.13, 0.34, 0.2], [-0.13, 0.38, 0.05]];
  const pieces = [
    { m: tubeBetween(lead, palette.lidar), cut: false },
    { m: tubeBetween([[X, Y, -0.24], [X, Y, -0.08]], palette.lidar), cut: false },
    { m: tubeBetween([[X, Y, -0.08], [X, Y, 0.08]], palette.lidar), cut: 'full' },
    { m: tubeBetween([[X, Y, -0.08], [X, Y, -0.025]], palette.lidar), cut: 'stub' },
    { m: tubeBetween([[X, Y, 0.025], [X, Y, 0.08]], palette.lidar), cut: 'stub' },
    { m: tubeBetween([[X, Y, 0.08], [X, Y, 0.24]], palette.lidar), cut: false },
    { m: tubeBetween(ret, palette.lidar), cut: false },
  ];
  for (const p of pieces) {
    mower.object.add(p.m);
    S.disp.push(() => disposeMesh(p.m));
    if (p.cut === 'stub') p.m.visible = false;
  }
  const spark = FX.makeSprite('spark', { size: 0.28 });
  spark.object.position.set(X + 0.02, Y + 0.03, 0);
  spark.object.visible = false;
  mower.object.add(spark.object);
  S.disp.push(() => spark.dispose());
  const lab = S.world.labels.add(mower.parts.bumperSwitches, 'วงจรปิด (ปกติ)', { tone: 'ok', offset: [0, 0.2, 0] });
  S.disp.push(() => lab.remove());
  const cLime = new THREE.Color(palette.lidar);
  const cRed = new THREE.Color(palette.danger);
  const col = new THREE.Color();
  let cutOn = false;
  return {
    frame(t) {
      S.mower.setBlade(false);
      const k = seg(t, 3, 5);
      col.copy(cLime).lerp(cRed, k);
      for (const p of pieces) p.m.material.color.copy(col);
      const cut = t >= 3;
      if (cut !== cutOn) {
        cutOn = cut;
        for (const p of pieces) {
          if (p.cut === 'full') p.m.visible = !cut;
          else if (p.cut === 'stub') p.m.visible = cut;
        }
      }
      spark.object.visible = t >= 3 && t < 3.9 && Math.floor(t * 12) % 2 === 0;
      highlight(t < 3 ? ['bumperSwitches'] : [], S.palette.lime);
      lab.setText(t < 3 ? 'วงจรปิด (ปกติ)' : 'วงจรเปิด');
      lab.setTone(t < 3 ? 'ok' : 'danger');
      S.ctx.hud.set([
        { label: 'วงจรสวิตช์ 4 ตัว (ต่ออนุกรม)', value: t < 3 ? 'ปิด' : 'เปิด', tone: t < 3 ? 'ok' : 'danger' },
        { label: 'ESP32 อ่านค่า', value: t < 3 ? 'ปกติ' : 'เหมือนโดนชน', tone: t < 3 ? 'ok' : 'danger' },
      ]);
      if (t >= 5) S.ctx.hud.banner('ESP32 เห็นเหมือนโดนชน → หยุด', 'danger');
      else if (t >= 3) S.ctx.hud.banner('วงจรเปิด', 'danger');
      else S.ctx.hud.banner(null);
    },
  };
}

// ---------------------------------------------------------------- module

export default {
  id: 'p2-6',
  title: 'ชนแล้วหยุด ขยับออกข้าง',
  cases: CASES,

  mount(ctx) {
    S = blank();
    S.ctx = ctx;
    S.world = ctx.world;
    S.palette = FX.palette();
    S.map = reviewedMap(ctx.store, { clearPath: { lane: 1, x0: 10, x1: 20 } });
    S.lz = laneZ(S.map, 1);
    const { orchard, mower } = buildBase(ctx, S.map, { canopy: 0.7, bladeOn: true });
    S.orchard = orchard;
    S.mower = mower;
    S.kit = createKit(ctx, mower, {
      labels: [
        { part: 'bumper', text: PART_NAMES.bumper, tone: 'danger', offset: [0, 0.12, 0] },
        { part: 'bumperSwitches', text: PART_NAMES.bumperSwitches, tone: 'danger', offset: [0, 0.14, 0] },
        { part: 'controlBox', text: PART_NAMES.controlBox, tone: 'default', offset: [0, 0.14, 0] },
        { part: 'imu', text: PART_NAMES.imu, tone: 'default', offset: [0, 0.2, 0] },
        { part: 'encoderL', text: PART_NAMES.encoderL, tone: 'default', offset: [0, 0.14, 0] },
        { part: 'deadWheel', text: PART_NAMES.deadWheel, tone: 'default', offset: [0, 0.05, 0] },
        { part: 'frontCam', text: PART_NAMES.frontCam, tone: 'info', offset: [0, 0.12, 0] },
        { part: 'depthCam', text: PART_NAMES.depthCam, tone: 'info', offset: [0, 0.1, 0] },
      ],
      camExplode: [-2.5, 2.1, 3.2],
      caseCam,
    });
    ctx.registerMower(S.kit.proxy);
  },

  setCase(caseId, { replay } = {}) {
    disposeCase();
    S.caseId = caseId;
    S.phase = -1;
    S.camIdx = 0;
    S.hlKey = '';
    S.lastPush = -1;
    S.kit.reset();
    S.mower.clearHighlight();
    S.mower.setBumperPush(0);
    if (caseId === 'c') {
      S.mower.setPose(10, S.lz, 0);
      S.cur = buildWire();
    } else {
      S.mower.setPose(9, S.lz, 0);
      S.cur = buildDrive(caseId === 'b');
    }
    // jump to the first camera of the case
    const { world, lz } = S;
    if (caseId === 'c') world.setView({ pos: [11.6, 1.0, lz + 1.4], target: [10.55, 0.2, lz] }, 0);
    else world.setView({ pos: [13.5, 1.3, lz + 2.5], target: [13, 0.2, lz] }, 0);
    if (!replay) {
      S.ctx.createClip(bumpSequence({ variant: caseId === 'a' ? 'hit' : caseId === 'b' ? 'repeat' : 'wire' }));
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
    S.mower.setBumperPush(0);
    S.kit.dispose();
    S.mower.dispose();
    S.orchard.dispose();
    S = null;
  },
};
