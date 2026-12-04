// p2-3-arrival.js (T3): how the mower knows it really arrived. Left-facing depth camera + row R1 trees as landmarks.
// Cases: a normal (error resets at trees), b wheel slip in mud (ghost = wheel odometry), c wheel drops into a hole (late arrival).
//
// NOTES / deviations from PLAN (numbers had to be made mutually consistent; all derived from the map spacing S):
// - Mower starts at x0 = (x of R1-T1) + S/4 (8 m for S = 8), speed derived per case.
// - Case b: nominal speed v = 1.75 S / 8 m/s; 0-3 s the real car and the wheel odometry (ghost) move together, then the car is in mud
//   (speed factor derived, about 0.8 v) so that at t = 8 s R1-T3 is still SLIP_LAG = 1.6 m ahead (the clip's example value, REVIEW P1-8).
//   At t = 8 the real car waits (stops spinning) while the ghost snaps back (8-10 s), then creeps to R1-T3 (10-13.5 s, banner
//   "ยืนยันแล้ว"), hold until 16 s. The labels carry "(ตัวอย่าง)".
// - The depth camera cone is drawn at 90 degrees (not 60) in this sub-part so a tree 3.6 m ahead is still inside the cone.
// - Case c: v = S/4 m/s, hole at x0 + S under the right wheel, stall 4-7 s, arrival 10.2 s => "ช้ากว่าคาด 3.2 วิ" (computed).
// - HUD cannot draw a bar: the accumulated error is a text row "ค่าคลาดสะสม {e} ม. (ตัวอย่าง)".

import * as THREE from 'three';
import { buildOrchard3D } from '../core/orchard3d.js';
import { createMower } from '../core/mower.js';
import { makeFov, makeGroundRing, makeArrow3D, palette } from '../core/fx.js';
import { seg, easeInOut, pulse, lerp } from '../core/anim.js';
import createErrorSawtooth, { ERR_AFTER_FIX } from '../clips/error-sawtooth.js';
import createLandmarkCheck, { SLIP_LAG } from '../clips/landmark-check.js';
import { prepareMap, l1DrivePath, makeScope, withNote, laneL1Z, r1Trees, f1, f2, WHEEL_R, fitOffset } from './p2a-common.js';

const FOV_H = Math.PI / 2;
const ERR_AT_TREE = 0.25;
const VIEW_OFFSET = [-2, 3.5, 6];

let ctx = null;
let world = null;
let orchard = null;
let mower = null;
let ghost = null;
let fov = null;
let scope = null;
let rawMap = null;
let S = null;

const _cam = new THREE.Vector3();
const _a = { x: 0, y: 0, z: 0 };
const _b = { x: 0, y: 0, z: 0 };

function setMowerPose(x, z, h, o) {
  mower.setPose(x, z, h, o);
  mower.object.updateMatrixWorld(true);
}

function buildCase(id, info) {
  const pal = palette();
  const map = info.map;
  const trees = r1Trees(map);
  const Sp = map.spacing;
  const st = {
    id, info, map, trees, Sp,
    laneZ: laneL1Z(map),
    expectLat: Sp / 2,
    x0: trees[0].x + Sp / 4,
  };
  st.xEnd = trees[0].x + 2.5 * Sp;
  st.t3 = trees[2] || trees[trees.length - 1];

  // depth line (blue arrow cam -> trunk) + label
  st.line = scope.fx(makeArrow3D({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { color: pal.depth, head: 0.3 }));
  st.holder = scope.obj(new THREE.Object3D());
  st.label = scope.label(st.holder, '', { className: 'p2a-cam', offset: [0, 0.7, 0] });
  st.label.setVisible(false);

  // lime confirmation rings for the trees the car passes
  st.rings = new Map();
  for (const tr of trees) {
    if (tr.x >= st.x0 - 0.1 && tr.x <= st.xEnd + 4) {
      const r = scope.fx(makeGroundRing(tr.x, tr.z, map.ringRadius, { color: pal.lime, width: 0.2, opacity: 0.95 }));
      r.setVisible(false);
      st.rings.set(tr.id, r);
    }
  }

  ghost.object.visible = false;
  if (id === 'b') {
    const v = (1.75 * Sp) / 8;
    st.v = v;
    st.tIn = 3; // 0-3 s the car and the wheel odometry move together
    st.tOut = 8; // the car stops spinning in the mud when the correction starts (t = 8 s)
    st.mud0 = st.x0 + st.v * st.tIn;
    // the slip is tuned so the tree is SLIP_LAG (1.6 m, the clip's example value) ahead at t = 8 s; the speed factor stays below 0.9
    st.vMud = Math.min(0.9 * st.v, Math.max(0.2 * st.v, (st.t3.x - SLIP_LAG - st.mud0) / (st.tOut - st.tIn)));
    st.x8 = st.mud0 + st.vMud * (st.tOut - st.tIn);
    st.mud1 = st.x8 + 0.6;
    st.tArr = 13.5; // after the correction (8-10 s: car waits) it creeps forward 10-13.5 s until R1-T3 is centred
    const geo = new THREE.PlaneGeometry(st.mud1 - st.mud0, 2.8).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#4a3320'), roughness: 0.22, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mud = new THREE.Mesh(geo, mat);
    mud.position.set((st.mud0 + st.mud1) / 2, 0.03, st.laneZ);
    scope.obj(mud);
    // mud spray: 40 deterministic particles near the rear wheels
    const N = 40;
    st.spray = { N, pos: new Float32Array(N * 3), phase: new Float32Array(N), side: new Float32Array(N) };
    for (let i = 0; i < N; i++) {
      st.spray.phase[i] = (i * 0.6180339) % 1;
      st.spray.side[i] = i % 2 ? 1 : -1;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(st.spray.pos, 3));
    const pts = new THREE.Points(sg, new THREE.PointsMaterial({ color: new THREE.Color('#5a3d24'), size: 0.12, sizeAttenuation: true }));
    pts.frustumCulled = false;
    st.sprayPts = scope.obj(pts);
    st.arrow = scope.fx(makeArrow3D({ x: 0, y: 0.5, z: 0 }, { x: 1, y: 0.5, z: 0 }, { color: pal.danger, head: 0.35 }));
    st.arrow.object.visible = false;
    st.fixHolder = scope.obj(new THREE.Object3D());
    st.fixLabel = scope.label(st.fixHolder, '', { tone: 'danger', offset: [0, 0.5, 0] });
    st.fixLabel.setVisible(false);
    ghost.object.visible = true;
  } else if (id === 'c') {
    const v = Sp / 4;
    st.v = v;
    st.xHole = st.x0 + Sp;
    st.tExp = (st.t3.x - st.x0) / v;
    st.tArr = st.tExp + 3.2;
    const hole = new THREE.Mesh(
      new THREE.CircleGeometry(0.3, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#1c1712'), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    hole.position.set(st.xHole, 0.03, st.laneZ + 0.4);
    scope.obj(hole);
  }
  return st;
}

// real mower x at time t for each case
function realX(st, t) {
  if (st.id === 'a') return st.x0 + (st.xEnd - st.x0) * seg(t, 0, 14);
  if (st.id === 'b') {
    if (t <= st.tIn) return st.x0 + st.v * t;
    if (t <= st.tOut) return st.mud0 + st.vMud * (t - st.tIn);
    if (t <= 10) return st.x8;
    return lerp(st.x8, st.t3.x, easeInOut(seg(t, 10, st.tArr)));
  }
  // c
  const xs = st.xHole + 0.3; // the right wheel (0.3 m behind the pose point) is over the hole
  if (t < 4) return st.x0 + st.v * t * (xs - st.x0) / (st.v * 4);
  if (t < 7) return xs;
  return lerp(xs, st.t3.x, easeInOut(seg(t, 7, st.tArr)));
}

function updateDepth(st, x) {
  const sensor = mower.sensors.depthCam;
  sensor.getWorldPosition(_cam);
  let best = st.trees[0];
  for (const tr of st.trees) if (Math.abs(tr.x - x) < Math.abs(best.x - x)) best = tr;
  _a.x = _cam.x; _a.y = _cam.y; _a.z = _cam.z;
  _b.x = best.x; _b.y = 0.65; _b.z = best.z + best.trunkR;
  st.line.set(_a, _b);
  st.holder.position.set(best.x, 0.9, best.z + best.trunkR);
  return best;
}

export default {
  id: 'p2-3',
  title: 'รู้ได้ยังไงว่าถึงจุดจริง',
  cases: [
    {
      id: 'a', title: 'ปกติ: ต้นไม้ยืนยันตำแหน่ง', duration: 14, loop: false, panel: 'clip',
      caption: 'กล้องวัดความลึกติดหันซ้ายตั้งฉากกับทิศรถ เมื่อรถผ่านต้นที่แผนที่บอกว่าควรอยู่ตรงนี้ ต้นนั้นต้องอยู่กลางภาพพอดีและระยะตรงกับแผนที่ ระบบจึงรีเซ็ตค่าคลาดที่สะสมมาจากจุดเริ่ม',
    },
    {
      id: 'b', title: 'พื้นลื่น ล้อหมุนฟรี', duration: 16, loop: false, panel: 'clip',
      caption: 'บนพื้นลื่น ล้อหมุนมากกว่าที่รถเคลื่อนจริง ตัวนับรอบล้อจึงบอกว่าถึงแล้ว แต่กล้องยังเห็นต้นอยู่ด้านหน้า ระบบเชื่อต้นไม้ที่จับคู่กับแผนที่ได้ จึงแก้ตำแหน่งถอยกลับ แล้ววิ่งต่อจนต้นอยู่กลางภาพ',
    },
    {
      id: 'c', title: 'ตกหลุม ถึงช้ากว่าที่คาด', duration: 16, loop: false, panel: 'clip',
      caption: 'ล้อตกหลุมหรือติดหญ้าหนา รถจึงถึงช้ากว่าที่คาดจากเวลาและคำสั่งความเร็ว ระบบไม่เดาจากเวลา แต่รอจน LiDAR และกล้องเห็นต้นที่ควรเจอตรงตำแหน่ง ถ้าวิ่งเกินระยะที่กำหนดแล้วยังไม่เจอ จะหยุดและแจ้งคน',
    },
  ],

  mount(c) {
    ctx = c;
    world = c.world;
    scope = makeScope(world);
    const info = prepareMap(c.store, { clearPath: l1DrivePath(c.store.getMap()) });
    rawMap = info.raw;
    orchard = buildOrchard3D(world, info.map, { canopyOpacity: 0.85 });
    world.root.add(orchard.group);
    orchard.setLayerVisible('grid', false);
    orchard.setLayerVisible('lanes', false);
    mower = createMower();
    world.root.add(mower.object);
    ghost = createMower({ ghost: true, opacity: 0.35 });
    world.root.add(ghost.object);
    ghost.object.visible = false;
    fov = makeFov({ hFov: FOV_H, range: 6, color: palette().depth, opacity: 0.12, axis: '-z' });
    mower.sensors.depthCam.add(fov.object);
    c.registerMower(mower);
  },

  setCase(id, { replay } = {}) {
    scope.clear();
    const info = prepareMap(ctx.store, { clearPath: l1DrivePath(ctx.store.getMap()) });
    if (info.raw !== rawMap) {
      rawMap = info.raw;
      orchard.update(info.map, 'reset');
      orchard.setLayerVisible('grid', false);
      orchard.setLayerVisible('lanes', false);
    }
    S = buildCase(id, info);
    mower.setBlade(true);
    setMowerPose(S.x0, S.laneZ, 0);
    ghost.setPose(S.x0, S.laneZ, 0);
    world.follow(mower.object, { offset: fitOffset(world, VIEW_OFFSET), lookAhead: 2, damp: 4 });
    if (!replay) {
      if (id === 'a') ctx.createClip(createErrorSawtooth({ spacing: S.Sp }));
      else ctx.createClip(createLandmarkCheck({ variant: id === 'b' ? 'slip' : 'hole' }));
    }
  },

  update(t, dt) {
    if (!S) return;
    mower.tick(dt);
    const st = S;
    const rows = [];
    let banner = null;
    let tone = 'ok';
    const pal = palette();
    void pal;
    const x = realX(st, t);
    let roll = 0, pitch = 0;
    let wheelS = x - st.x0;

    if (st.id === 'c') {
      const k = easeInOut(seg(t, 4, 4.4)) * (1 - easeInOut(seg(t, 8.2, 9.2)));
      roll = (-6 * Math.PI / 180) * k;
      pitch = (3 * Math.PI / 180) * k;
      wheelS += st.v * Math.max(0, Math.min(3, t - 4));
    }
    if (st.id === 'b') {
      wheelS = t <= st.tOut ? st.v * t : st.v * st.tOut + (x - st.x8); // wheels turn at the commanded speed until the fix, then follow the real motion
    }
    setMowerPose(x, st.laneZ, 0, { roll, pitch });
    mower.setWheelRotation(wheelS / WHEEL_R, wheelS / WHEEL_R);
    const near = updateDepth(st, x);
    st.label.setVisible(false);
    for (const r of st.rings.values()) r.setVisible(false);

    if (st.id === 'a') {
      // error bookkeeping: last confirmation = last tree abeam so far
      let xLast = st.x0;
      let confirmed = null;
      for (const tr of st.trees) {
        if (tr.x < st.x0 || tr.x > st.xEnd) continue;
        const te = ((tr.x - st.x0) / (st.xEnd - st.x0)) * 14;
        if (t >= te) {
          xLast = tr.x;
          if (t < te + 1.5) confirmed = tr;
        }
      }
      const slope = (ERR_AT_TREE - ERR_AFTER_FIX) / st.Sp;
      const e = ERR_AFTER_FIX + slope * (x - xLast);
      rows.push({ label: 'ค่าคลาดสะสม', value: `${f2(e)} ม. (ตัวอย่าง)`, tone: e > 0.2 ? 'warn' : undefined });
      if (confirmed) {
        rows.push({ label: `ยืนยันที่ ${confirmed.id}` });
        st.label.setVisible(true);
        st.label.setText(`${f1(st.laneZ - confirmed.z)} ม. ตรงแผนที่`);
        st.holder.position.set(confirmed.x, 0.9, confirmed.z + confirmed.trunkR);
        const ring = st.rings.get(confirmed.id);
        if (ring) { ring.setVisible(true); ring.setRadius(st.map.ringRadius * (1 + 0.08 * pulse(t, 0.6))); }
      }
    } else if (st.id === 'b') {
      const g = t < 8 ? st.x0 + st.v * t : t < 10 ? lerp(st.t3.x, x, easeInOut(seg(t, 8, 10))) : x;
      ghost.setPose(g, st.laneZ, 0);
      ghost.object.visible = t < 10.05;
      ghost.setWheelRotation(0, 0);
      // spray while the wheels spin in the mud
      const inMud = t >= st.tIn && t < st.tOut;
      st.sprayPts.visible = inMud;
      if (inMud) {
        const sp = st.spray;
        for (let i = 0; i < sp.N; i++) {
          const ph = (t * 2.2 + sp.phase[i]) % 1;
          sp.pos[i * 3] = x - 0.3 - ph * 0.9;
          sp.pos[i * 3 + 1] = 0.1 + 0.6 * ph * (1 - ph) * 2.2;
          sp.pos[i * 3 + 2] = st.laneZ + sp.side[i] * (0.29 + 0.15 * ((i * 7) % 5) / 5);
        }
        st.sprayPts.geometry.attributes.position.needsUpdate = true;
      }
      const dx = st.t3.x - x;
      if (t >= 8 && t < st.tArr) {
        if (t < 10) rows.push({ label: 'ล้อบอก: ถึง R1-T3 แล้ว', tone: 'warn' });
        if (dx > 0.15) {
          st.holder.position.set(st.t3.x, 0.9, st.t3.z + st.t3.trunkR);
          st.label.setVisible(true);
          st.label.setText(`ต้นยังอยู่ข้างหน้า ${f1(dx)} ม. (ตัวอย่าง)`);
          // keep the blue line on R1-T3 while it is the one being checked
          const sensor = mower.sensors.depthCam;
          sensor.getWorldPosition(_cam);
          _a.x = _cam.x; _a.y = _cam.y; _a.z = _cam.z;
          _b.x = st.t3.x; _b.y = 0.65; _b.z = st.t3.z + st.t3.trunkR;
          st.line.set(_a, _b);
        }
      }
      // correction arrow (8-10 s): from the wheel-odometry position back to the real one
      if (t >= 8 && t < 10) {
        const xr8 = st.x8;
        const back = st.t3.x - xr8;
        _a.x = st.t3.x; _a.y = 0.6; _a.z = st.laneZ + 0.9;
        _b.x = xr8; _b.y = 0.6; _b.z = st.laneZ + 0.9;
        st.arrow.set(_a, _b);
        st.arrow.object.visible = true;
        st.fixHolder.position.set((st.t3.x + xr8) / 2, 0.8, st.laneZ + 0.9);
        st.fixLabel.setVisible(true);
        st.fixLabel.setText(`แก้ตำแหน่ง −${f1(back)} ม. (ตัวอย่าง)`);
      } else { st.arrow.object.visible = false; st.fixLabel.setVisible(false); }
      if (t >= st.tArr) {
        banner = 'ยืนยันแล้ว';
        st.label.setVisible(true);
        st.label.setText(`${f1(st.laneZ - st.t3.z)} ม. ตรงแผนที่`);
        st.holder.position.set(st.t3.x, 0.9, st.t3.z + st.t3.trunkR);
        const ring = st.rings.get(st.t3.id);
        if (ring) { ring.setVisible(true); ring.setRadius(st.map.ringRadius * (1 + 0.08 * pulse(t, 0.6))); }
      }
    } else {
      const remaining = Math.max(0, st.tExp - t);
      if (t < st.tArr) {
        if (remaining > 0) rows.push({ label: `คาดว่าจะถึง ${st.t3.id} ใน ${f1(remaining)} วิ` });
        else rows.push({ label: 'เลยเวลาแล้ว · ยังไม่ยืนยัน', tone: 'warn' });
      }
      rows.push({ label: 'เกณฑ์: เกิน 115% ของระยะแล้วไม่เจอต้น = หยุด (ตัวอย่าง)', tone: 'muted' });
      if (t >= st.tArr) {
        banner = `ถึงจริง (ช้ากว่าคาด ${f1(st.tArr - st.tExp)} วิ)`;
        st.label.setVisible(true);
        st.label.setText(`${f1(st.laneZ - st.t3.z)} ม. ตรงแผนที่`);
        st.holder.position.set(st.t3.x, 0.9, st.t3.z + st.t3.trunkR);
        const ring = st.rings.get(st.t3.id);
        if (ring) { ring.setVisible(true); ring.setRadius(st.map.ringRadius * (1 + 0.08 * pulse(t, 0.6))); }
      }
    }
    void near;
    withNote(rows, st.info);
    ctx.hud.set(rows);
    ctx.hud.banner(banner, tone);
  },

  unmount() {
    if (scope) scope.clear();
    S = null;
    if (fov) { fov.dispose(); fov = null; }
    if (mower) { mower.dispose(); mower = null; }
    if (ghost) { ghost.dispose(); ghost = null; }
    if (orchard) { orchard.dispose(); orchard = null; }
    if (world) { world.follow(null); world.resetLights(); }
    scope = null; ctx = null; world = null; rawMap = null;
  },
};
