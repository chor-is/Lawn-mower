// p2-4-glare.js (T3): low sun disturbs the LiDAR; the left-facing depth camera cross-checks it. Cases: a glare on LiDAR,
// b depth camera used instead, c both unreliable (slow down, stop after a distance budget).
//
// NOTES
// - Moves world.sunLight to the sun bearing every frame; unmount calls world.resetLights() (the app also does).
// - Glare noise = makeLidarScan `glare` option (deterministic, seeded). Extra amber "mild jitter" points are drawn by this module.
// - The sun sprite is on the car's right-front (+z side): with the PLAN camera offsets (behind-right) it is behind/beside the camera,
//   so mostly the light shafts and the red points show it; in case c the sun swings to the left and the sprite + lens flare are in view.
// - Sensor error model (jitter, speed profile, distance budget) is shared with the clip: see clips/glare-crosscheck.js.
// - Case a mower drives 8 m -> 20 m, case b 8 -> 26 m (like p2-3), case c uses the slow-down speed profile (about 2.1 m/s nominal).

import * as THREE from 'three';
import { buildOrchard3D } from '../core/orchard3d.js';
import { createMower } from '../core/mower.js';
import { makeFov, makeLidarScan, makeSprite, makeArrow3D, palette } from '../core/fx.js';
import { seg, easeInOut, lerp, pulse } from '../core/anim.js';
import createGlare, { GLARE, lidarErr, camErr, speedFrac, travel, budget, nominalSpeed } from '../clips/glare-crosscheck.js';
import { prepareMap, l1DrivePath, makeScope, withNote, laneL1Z, r1Trees, lidarCircles, f1, f2, WHEEL_R, fitOffset } from './p2a-common.js';

const DEG = Math.PI / 180;
const ELEV = 10 * DEG;
const SUN_DIST = 70;
const N_AMBER = 120;

let ctx = null;
let world = null;
let orchard = null;
let mower = null;
let scan = null;
let fov = null;
let sunSprite = null;
let flare = null;
let shafts = null;
let amber = null;
let scope = null;
let rawMap = null;
let S = null;

const _lid = new THREE.Vector3();
const _cam = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _ex = new THREE.Vector3(1, 0, 0);
const _a = { x: 0, y: 0, z: 0 };
const _b = { x: 0, y: 0, z: 0 };

function makeShafts() {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffe7a0'), transparent: true, opacity: 0.16, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const geo = new THREE.PlaneGeometry(14, 0.9).translate(7, 0, 0);
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = (i * 60 * Math.PI) / 180;
    g.add(m);
  }
  g.userData.geo = geo;
  g.userData.mat = mat;
  return g;
}

function buildCase(id, info) {
  const pal = palette();
  const map = info.map;
  const trees = r1Trees(map);
  const Sp = map.spacing;
  const st = {
    id, info, map, trees, Sp,
    laneZ: laneL1Z(map),
    x0: trees[0].x + Sp / 4,
    circles: lidarCircles(map),
  };
  st.xEnd = id === 'a' ? st.x0 + 12 : trees[0].x + 2.5 * Sp;
  if (id === 'b' || id === 'c') {
    st.camLine = scope.fx(makeArrow3D({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { color: pal.depth, head: 0.25 }));
    st.lidLine = scope.fx(makeArrow3D({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { color: pal.lidar, head: 0.25 }));
    st.camHolder = scope.obj(new THREE.Object3D());
    st.lidHolder = scope.obj(new THREE.Object3D());
    st.camLabel = scope.label(st.camHolder, '', { className: 'p2a-cam', offset: [0, 0.45, 0] });
    st.lidLabel = scope.label(st.lidHolder, '', { className: 'p2a-lidar', offset: [0, 0.05, 0] });
  }
  return st;
}

function sunBearing(st, t) {
  if (st.id === 'c') return lerp(40 * DEG, -85 * DEG, easeInOut(seg(t, 0, 3)));
  return 40 * DEG;
}

function mowerX(st, t) {
  if (st.id === 'a') return st.x0 + 12 * seg(t, 0, 12);
  if (st.id === 'b') return st.x0 + (st.xEnd - st.x0) * seg(t, 0, 14);
  return st.x0 + nominalSpeed() * travel(t);
}

export default {
  id: 'p2-4',
  title: 'แดดแรงรบกวน LiDAR',
  cases: [
    {
      id: 'a', title: 'แดดส่อง LiDAR', duration: 12, loop: false, panel: 'none',
      caption: 'แดดช่วงเช้าและเย็นที่ส่องเข้าตัวรับของ LiDAR ทำให้ค่าระยะกระโดดหรือหายไปเป็นช่วง โดยเฉพาะฝั่งที่หันเข้าหาแดด จุดสีแดงคือค่าที่เชื่อไม่ได้',
    },
    {
      id: 'b', title: 'ใช้กล้องวัดระยะแทน', duration: 14, loop: false, panel: 'clip',
      caption: 'กล้องวัดความลึกที่หันซ้ายวัดระยะถึงลำต้นเดียวกันได้ เมื่อค่าจากสองเซนเซอร์ต่างกันเกินเกณฑ์ ระบบลดความเชื่อถือ LiDAR ช่วงที่โดนแดด แล้วใช้ระยะจากกล้องแทนชั่วคราว',
    },
    {
      id: 'c', title: 'เชื่อไม่ได้ทั้งคู่', duration: 12, loop: false, panel: 'clip',
      caption: 'ถ้าแดดเข้ากล้องด้วย ค่าจากทั้งสองตัวเชื่อไม่ได้ รถชะลอและวิ่งต่อด้วยระยะจากล้อและ IMU ได้แค่ช่วงสั้น ถ้าเกินระยะที่กำหนดแล้วยังไม่เห็นต้นไม้ชัด รถจะหยุดรอ',
    },
  ],

  mount(c) {
    ctx = c;
    world = c.world;
    const pal = palette();
    scope = makeScope(world);
    const info = prepareMap(c.store, { clearPath: l1DrivePath(c.store.getMap()) });
    rawMap = info.raw;
    orchard = buildOrchard3D(world, info.map, { canopyOpacity: 0.85 });
    world.root.add(orchard.group);
    orchard.setLayerVisible('grid', false);
    orchard.setLayerVisible('lanes', false);
    mower = createMower();
    world.root.add(mower.object);
    c.registerMower(mower);
    fov = makeFov({ hFov: 60 * DEG, range: 6, color: pal.depth, opacity: 0.13, axis: '-z' });
    mower.sensors.depthCam.add(fov.object);
    scan = makeLidarScan({ rays: 720, drawEvery: 4, range: 15 });
    world.root.add(scan.object);
    sunSprite = makeSprite('sun', { size: 18 });
    world.root.add(sunSprite.object);
    flare = makeSprite('flare', { size: 1.1 });
    world.root.add(flare.object);
    flare.object.visible = false;
    shafts = makeShafts();
    world.root.add(shafts);
    // amber "mild jitter" points
    const pos = new Float32Array(N_AMBER * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setDrawRange(0, 0);
    amber = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(pal.warn), size: 0.2, sizeAttenuation: true, depthWrite: false }));
    amber.frustumCulled = false;
    amber.renderOrder = 3;
    world.root.add(amber);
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
    mower.setPose(S.x0, S.laneZ, 0);
    flare.object.visible = false;
    world.sunLight.color.set(0xffd9a0);
    world.follow(mower.object, { offset: fitOffset(world, id === 'b' ? [-2, 3.5, 6] : [-4, 3, 5]), lookAhead: 2, damp: 4 });
    if (!replay && id !== 'a') ctx.createClip(createGlare({ variant: id === 'b' ? 'camera' : 'both' }));
  },

  update(t, dt) {
    if (!S) return;
    const st = S;
    mower.tick(dt);
    const x = mowerX(st, t);
    const z = st.laneZ;
    mower.setPose(x, z, 0);
    mower.object.updateMatrixWorld(true);
    const wheelS = x - st.x0;
    mower.setWheelRotation(wheelS / WHEEL_R, wheelS / WHEEL_R);

    // ---- sun ----
    const phi = sunBearing(st, t);
    _dir.set(Math.cos(phi) * Math.cos(ELEV), Math.sin(ELEV), Math.sin(phi) * Math.cos(ELEV));
    sunSprite.object.position.set(x + _dir.x * SUN_DIST, _dir.y * SUN_DIST, z + _dir.z * SUN_DIST);
    world.sunLight.position.set(x + _dir.x * 60, _dir.y * 60 + 4, z + _dir.z * 60);
    world.sunLight.target.position.set(x, 0, z);
    world.sunLight.target.updateMatrixWorld();
    mower.sensors.lidar.getWorldPosition(_lid);
    shafts.position.copy(_lid);
    shafts.quaternion.setFromUnitVectors(_ex, _dir);
    shafts.userData.mat.opacity = 0.12 + 0.05 * pulse(t, 2.4);

    // ---- LiDAR scan with glare ----
    const glareOn = st.id === 'a' ? t >= 3 : true;
    const glare = glareOn ? { bearing: phi, halfWidth: 40 * DEG, strength: 0.85 } : null;
    const hits = scan.update({ x, z, heading: 0, fwd: 0.3 }, st.circles, { glare, t, seed: 5, y: 0.55 });
    let bad = 0;
    let na = 0;
    const ap = amber.geometry.attributes.position.array;
    const ox = x + 0.3;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (h.bad) { bad++; continue; }
      if (glareOn && h.dist !== null && i % 6 === 0 && na < N_AMBER) {
        const j = Math.sin((Math.floor(t * 12) * 12.9898 + i * 78.233)) * 0.5; // deterministic radial jitter, about +-0.5 m
        const d = Math.max(0.3, h.dist + j);
        ap[na * 3] = ox + Math.cos(h.angle) * d;
        ap[na * 3 + 1] = 0.55;
        ap[na * 3 + 2] = z + Math.sin(h.angle) * d;
        na++;
      }
    }
    amber.geometry.setDrawRange(0, na);
    amber.geometry.attributes.position.needsUpdate = true;
    const pct = Math.round((bad / hits.length) * 100);

    const rows = [];
    let banner = null;
    let tone = 'warn';

    // ---- sensor read-outs to the nearest left trunk (cases b, c) ----
    if (st.camLine) {
      let best = st.trees[0];
      for (const tr of st.trees) if (Math.abs(tr.x - x) < Math.abs(best.x - x)) best = tr;
      const tx = best.x;
      const tz = best.z + best.trunkR;
      mower.sensors.depthCam.getWorldPosition(_cam);
      const dTrue = Math.hypot(tx - _cam.x, tz - _cam.z);
      const lerr = lidarErr(t);
      const cerr = st.id === 'c' ? camErr(t, 'both') : camErr(t, 'camera');
      const camVal = st.id === 'c' && t >= 3 ? dTrue + cerr : dTrue;
      const lidVal = dTrue + lerr;
      _a.x = _cam.x; _a.y = _cam.y; _a.z = _cam.z;
      _b.x = _cam.x + ((tx - _cam.x) / dTrue) * camVal; _b.y = 0.65; _b.z = _cam.z + ((tz - _cam.z) / dTrue) * camVal;
      st.camLine.set(_a, _b);
      _a.x = _lid.x; _a.y = _lid.y; _a.z = _lid.z;
      const dl = Math.hypot(tx - _lid.x, tz - _lid.z);
      _b.x = _lid.x + ((tx - _lid.x) / dl) * (dl + lerr); _b.y = 0.55; _b.z = _lid.z + ((tz - _lid.z) / dl) * (dl + lerr);
      st.lidLine.set(_a, _b);
      st.camHolder.position.set(tx, 0.8, tz);
      st.lidHolder.position.set(tx, 0.8, tz);
      st.camLabel.setText(`กล้อง ${f1(camVal)} ม.`);
      st.lidLabel.setText(`LiDAR ${f1(lidVal)} ม.`);
      const bothBad = st.id === 'c' && t >= 3;
      st.lidLabel.setTone(Math.abs(lerr) > GLARE.thr ? 'danger' : 'default');
      st.camLabel.setTone(bothBad && Math.abs(cerr) > GLARE.thr ? 'danger' : 'default');

      if (st.id === 'b') {
        const w1 = Math.round(lerp(60, 15, easeInOut(seg(t, 4, 5))));
        const w2 = 100 - w1;
        rows.push({ label: 'น้ำหนัก', value: `LiDAR ${w1}% · กล้อง ${w2}%` });
        const delta = Math.abs(lerr - cerr);
        rows.push({ label: 'ค่าต่างกัน', value: `${f2(delta)} ม. (เกณฑ์ ${f2(GLARE.thr)} ม. ตัวอย่าง)`, tone: delta > GLARE.thr ? 'danger' : undefined });
        // tree confirmations keep using the camera distance
        for (const tr of st.trees) {
          if (tr.x < st.x0 || tr.x > st.xEnd) continue;
          const te = ((tr.x - st.x0) / (st.xEnd - st.x0)) * 14;
          if (t >= te && t < te + 1.5) rows.push({ label: `ยืนยันที่ ${tr.id} ด้วยระยะจากกล้อง`, tone: 'ok' });
        }
      } else {
        if (t >= 3 && t < 6) rows.push({ label: 'ทั้งคู่เชื่อไม่ได้ → ชะลอ', tone: 'danger' });
        if (t >= 6) {
          rows.push({ label: 'ความเร็ว', value: `${Math.round(speedFrac(t) * 100)}%`, tone: 'warn' });
          rows.push({ label: 'วิ่งโดยไม่มีจุดอ้างอิง', value: `${f1(budget(t))} / ${f1(GLARE.budget)} ม. (ตัวอย่าง)`, tone: budget(t) >= GLARE.budget ? 'danger' : 'warn' });
        }
        if (t >= 10) { banner = 'หยุดรอ'; tone = 'warn'; }
        // lens flare on the depth camera once the sun is on the left
        const fk = seg(t, 2.5, 3.5);
        flare.object.visible = fk > 0;
        if (fk > 0) {
          flare.object.position.set(_cam.x, _cam.y + 0.04, _cam.z - 0.28);
          flare.setOpacity(Math.min(1, fk) * (0.75 + 0.25 * pulse(t, 0.5)));
        }
      }
    } else if (glareOn) {
      rows.push({ label: 'LiDAR: ค่ากระโดด/หาย', value: `${pct}%`, tone: 'danger' });
    }
    withNote(rows, st.info);
    ctx.hud.set(rows);
    ctx.hud.banner(banner, tone);
  },

  unmount() {
    if (scope) scope.clear();
    S = null;
    for (const h of [fov, scan, sunSprite, flare]) if (h) h.dispose();
    fov = scan = sunSprite = flare = null;
    if (shafts) {
      shafts.removeFromParent();
      shafts.userData.geo.dispose();
      shafts.userData.mat.dispose();
      shafts = null;
    }
    if (amber) { amber.removeFromParent(); amber.geometry.dispose(); amber.material.dispose(); amber = null; }
    if (mower) { mower.dispose(); mower = null; }
    if (orchard) { orchard.dispose(); orchard = null; }
    if (world) { world.follow(null); world.resetLights(); }
    scope = null; ctx = null; world = null; rawMap = null;
  },
};
