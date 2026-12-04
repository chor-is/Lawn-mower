// mower.js (T1B) - detailed mower model + part API. Contract: ARCHITECTURE 6.7.
// Local frame: +x forward, +y up, -z left, +z right. Depth camera looks along its local -z, front camera along local +x.
//
// NOTES (interpretations / extras):
//  - setPose roll/pitch signs: pitch > 0 = nose up; roll > 0 = LEFT side down (right side up). So PLAN's
//    "right wheel drops: roll -6 deg" means right side down. Euler order is yaw, pitch, roll ('YZX').
//  - deadWheel sits at x = -0.36 (not -0.05): the blade deck (r 0.30 at x +0.08) occupies x -0.22..0.38 so the contract
//    position would hide the wheel inside the deck. It is still under the belly centerline (z = 0).
//  - eStop mushroom is carried on a small rear post/arm (z 0.21 -> 0.25) so it is not floating.
//  - Extras: mower.triangles (count at build), mower.sensors.* are child frames of the parts (they follow explode),
//    mower.setBladeAngle(a) for deterministic blade rotation.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { palette, disposeObject } from './fx.js';
import { headingToRotY } from './geom.js';

export const MOWER_DIMS = {
  length: 0.90, width: 0.65, halfWidth: 0.33, wheelR: 0.152, casterR: 0.10, deadWheelR: 0.08,
  lidarY: 0.55, depthCamY: 0.65, frontCamY: 0.86,
};

export const PART_NAMES = {
  lidar: 'LiDAR 2D', depthCam: 'กล้องวัดความลึก (หันซ้าย)', frontCam: 'กล้องหน้า', imu: 'IMU',
  encoderL: 'ตัวนับรอบล้อ', encoderR: 'ตัวนับรอบล้อ', deadWheel: 'ล้ออิสระ', driverBox: 'ไดรเวอร์มอเตอร์ (วัดกระแส)',
  motorL: 'มอเตอร์ล้อ', motorR: 'มอเตอร์ล้อ', controlBox: 'Pi 5 + ESP32', uwbTag: 'แท็ก UWB',
  bumper: 'กันชน', bumperSwitches: 'สวิตช์กันชน', eStop: 'ปุ่มหยุดฉุกเฉิน', blade: 'ใบมีด 16 นิ้ว', deck: 'ฝาครอบใบมีด',
  engine: 'เครื่องยนต์ใบมีด', battery: 'แบตเตอรี่', wheelL: 'ล้อขับ', wheelR: 'ล้อขับ', casterL: 'ล้อหน้า', casterR: 'ล้อหน้า',
  chassis: 'โครงรถ', mast: 'เสาเซนเซอร์',
};

// Explode offsets [dx, dy, dz] in the mower frame (all dy >= 0 so nothing sinks below the grass).
const EXPLODE = {
  blade: [0, 0, 0],
  deck: [0, 0.28, 0],
  chassis: [0, 0.58, 0],
  wheelL: [0, 0.58, -0.6], wheelR: [0, 0.58, 0.6],
  motorL: [0, 0.58, -0.36], motorR: [0, 0.58, 0.36],
  encoderL: [0, 0.58, -0.9], encoderR: [0, 0.58, 0.9],
  casterL: [0.32, 0.58, -0.4], casterR: [0.32, 0.58, 0.4],
  deadWheel: [-0.4, 0.3, 0],
  bumper: [0.62, 0.58, 0], bumperSwitches: [0.36, 0.58, 0],
  engine: [0.22, 1.2, 0],
  battery: [-0.5, 1.05, 0],
  controlBox: [-0.25, 1.35, -0.34],
  imu: [-0.25, 1.78, -0.34],
  driverBox: [-0.25, 1.15, 0.5],
  uwbTag: [-0.55, 1.7, -0.7],
  eStop: [-0.6, 1.25, 0.6],
  mast: [0.45, 0.9, 0],
  lidar: [0.45, 1.45, 0],
  depthCam: [0.45, 1.1, -0.7],
  frontCam: [0.55, 1.85, 0],
};

const LABELED = [
  ['lidar', 'ok'], ['depthCam', 'info'], ['frontCam', 'info'], ['imu', 'default'], ['encoderL', 'default'],
  ['encoderR', 'default'], ['deadWheel', 'default'], ['driverBox', 'warn'], ['controlBox', 'default'],
  ['uwbTag', 'default'], ['bumper', 'danger'], ['eStop', 'danger'],
];

// label anchor offsets (mower part frame) so neighbouring labels do not stack on top of each other
const LABEL_OFFSET = {
  imu: [0, 0.3, 0], uwbTag: [0, 0.3, 0], controlBox: [0, 0.14, 0], driverBox: [0, 0.16, 0], lidar: [0, 0.1, 0],
  eStop: [0, 0.14, 0], encoderL: [0, 0.14, 0], encoderR: [0, 0.14, 0], deadWheel: [0, 0.05, 0],
};

const rad = (d) => (d * Math.PI) / 180;

export function createMower(opts = {}) {
  const ghost = !!opts.ghost;
  const pal = palette();
  const object = new THREE.Group();
  object.name = ghost ? 'mower-ghost' : 'mower';
  object.rotation.order = 'YZX';
  const body = new THREE.Group();
  object.add(body);

  const parts = {};
  const base = {};
  const extra = {};
  const sensors = {};

  // ---- materials ----
  // Every part is built from primitives that are merged per part into ONE mesh with vertex colors (keeps draw calls low).
  const mats = [];
  const vcMat = ghost
    ? new THREE.MeshStandardMaterial({ color: new THREE.Color(opts.color ?? pal.ghost), roughness: 0.8, metalness: 0, vertexColors: true, transparent: true, opacity: 1, depthWrite: false })
    : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.1, vertexColors: true });
  vcMat.userData.base = 1;
  mats.push(vcMat);
  const mBrand = pal.brand;
  const mDark = '#1f2a25';
  const mMetal = '#6b7770';
  const mRubber = '#171c19';
  const mLime = pal.lime;
  const mCream = pal.cream;
  const mUwb = pal.uwb;
  const mRed = '#c84b31';
  const mYellow = '#e0b81c';
  const mDepth = pal.depth;
  const mFront = pal.front;
  const mGlass = '#0c1411';
  const mCase = '#2b3a34';
  const mBoard = '#3f6b35';

  // ---- helpers ----
  const addPart = (name, x, y, z) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(x, y, z);
    body.add(g);
    parts[name] = g;
    base[name] = new THREE.Vector3(x, y, z);
    extra[name] = new THREE.Vector3();
    return g;
  };
  const buckets = new Map();
  const _m4 = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _p = new THREE.Vector3();
  const _one = new THREE.Vector3(1, 1, 1);
  const _c = new THREE.Color();
  // queue a primitive (position/rotation applied now, merged per group in flush())
  const mesh = (g, geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    _e.set(rx, ry, rz);
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    geo.applyMatrix4(_m4.compose(_p, _q, _one));
    _c.set(color ?? '#ffffff');
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (!buckets.has(g)) buckets.set(g, []);
    buckets.get(g).push(geo);
  };
  // direct mesh with its own material (used for the translucent swept disc)
  const raw = (g, geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  const flush = () => {
    for (const [g, list] of buckets) {
      const merged = mergeGeometries(list);
      list.forEach((x) => x.dispose());
      const m = new THREE.Mesh(merged, vcMat);
      m.castShadow = !ghost;
      g.add(m);
    }
    buckets.clear();
  };
  const bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cylY = (rt, rb, h, s = 12, open = false) => new THREE.CylinderGeometry(rt, rb, h, s, 1, open);
  const cylZ = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s).rotateX(Math.PI / 2);
  const cylX = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s).rotateZ(Math.PI / 2);
  const frame = (parent, name, x = 0, y = 0, z = 0) => {
    const f = new THREE.Object3D();
    f.name = name;
    f.position.set(x, y, z);
    parent.add(f);
    return f;
  };

  const wheelParts = {};
  const encoderDiscs = {};
  let blade = null;

  if (!ghost) {
    // chassis: dark tray + brand cover + lime front stripe
    let g = addPart('chassis', 0, 0.24, 0);
    mesh(g, bx(0.9, 0.06, 0.44), mDark, 0, -0.03, 0);
    mesh(g, bx(0.9, 0.06, 0.44), mBrand, 0, 0.03, 0);
    mesh(g, bx(0.025, 0.062, 0.442), mLime, 0.4, 0.03, 0);
    mesh(g, bx(0.9, 0.012, 0.012), mLime, 0, 0.066, -0.215);
    mesh(g, bx(0.9, 0.012, 0.012), mLime, 0, 0.066, 0.215);

    // deck (open bottom) + discharge chute
    g = addPart('deck', 0.08, 0.16, 0);
    mesh(g, cylY(0.3, 0.3, 0.12, 24, true), mBrand);
    mesh(g, new THREE.CircleGeometry(0.3, 24).rotateX(-Math.PI / 2), mBrand, 0, 0.06, 0);
    mesh(g, bx(0.14, 0.08, 0.12), mDark, 0, 0, 0.3);

    // blade: bar + hub + lime tips + faint swept disc
    g = addPart('blade', 0.08, 0.07, 0);
    blade = new THREE.Group();
    g.add(blade);
    mesh(blade, bx(0.406, 0.008, 0.045), mMetal);
    mesh(blade, cylY(0.035, 0.035, 0.022, 10), mDark, 0, 0.004, 0);
    mesh(blade, bx(0.05, 0.012, 0.05), mLime, 0.178, 0, 0);
    mesh(blade, bx(0.05, 0.012, 0.05), mLime, -0.178, 0, 0);
    const mSwept = new THREE.MeshBasicMaterial({ color: new THREE.Color(pal.lime), transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
    mSwept.userData.base = 0.12;
    mats.push(mSwept);
    raw(g, new THREE.CircleGeometry(0.203, 32).rotateX(-Math.PI / 2), mSwept, 0, -0.004, 0);

    // engine
    g = addPart('engine', 0.08, 0.4, 0);
    mesh(g, bx(0.26, 0.14, 0.26), mDark, 0, -0.03, 0);
    mesh(g, bx(0.24, 0.07, 0.24), mMetal, 0, 0.075, 0);
    mesh(g, cylY(0.1, 0.1, 0.04, 14), mCream, 0, 0.13, 0);
    mesh(g, cylY(0.03, 0.03, 0.05, 8), mLime, -0.12, 0.08, -0.08);
    mesh(g, cylX(0.022, 0.022, 0.16, 8), mMetal, -0.02, 0.0, 0.16);

    // battery
    g = addPart('battery', -0.38, 0.36, 0);
    mesh(g, bx(0.14, 0.12, 0.3), mCase);
    mesh(g, bx(0.1, 0.004, 0.2), mLime, 0, 0.062, 0);
    mesh(g, cylY(0.012, 0.012, 0.02, 8), mRed, -0.04, 0.07, 0.12);
    mesh(g, cylY(0.012, 0.012, 0.02, 8), mDark, -0.04, 0.07, -0.12);

    // control box (Pi 5 + ESP32) with status LEDs
    g = addPart('controlBox', -0.22, 0.38, -0.04);
    mesh(g, bx(0.18, 0.12, 0.22), mCase);
    mesh(g, bx(0.002, 0.05, 0.16), mCream, 0.091, 0, 0);
    mesh(g, bx(0.012, 0.012, 0.012), mLime, 0.093, 0.04, -0.07);
    mesh(g, bx(0.012, 0.012, 0.012), mYellow, 0.093, 0.04, -0.05);
    sensors.controlBox = frame(g, 'controlBoxFrame', 0, 0.06, 0);

    // IMU board on top of the control box
    g = addPart('imu', -0.22, 0.446, -0.04);
    mesh(g, bx(0.07, 0.012, 0.07), mLime);
    mesh(g, bx(0.025, 0.01, 0.025), mDark, 0, 0.01, 0);

    // motor driver with heatsink fins
    g = addPart('driverBox', -0.22, 0.34, 0.14);
    mesh(g, bx(0.14, 0.08, 0.13), mBoard);
    for (let i = 0; i < 5; i++) mesh(g, bx(0.12, 0.03, 0.006), mMetal, 0, 0.055, -0.048 + i * 0.024);

    // UWB tag: base plate, violet stick, cap
    g = addPart('uwbTag', -0.3, 0.44, -0.12);
    mesh(g, bx(0.05, 0.015, 0.05), mUwb, 0, 0.0075, 0);
    mesh(g, cylY(0.012, 0.012, 0.18, 8), mUwb, 0, 0.1, 0);
    mesh(g, new THREE.SphereGeometry(0.025, 8, 6), mUwb, 0, 0.19, 0);
    sensors.uwbTag = frame(g, 'uwbTagFrame', 0, 0.19, 0);

    // mast
    g = addPart('mast', 0.3, 0.59, 0);
    mesh(g, cylY(0.015, 0.015, 0.58, 8), mMetal);
    mesh(g, bx(0.06, 0.01, 0.06), mDark, 0, -0.285, 0);

    // 2D LiDAR puck on the mast
    g = addPart('lidar', 0.3, 0.55, 0);
    mesh(g, cylY(0.05, 0.05, 0.05, 16), mDark);
    mesh(g, cylY(0.052, 0.052, 0.008, 16), mLime, 0, 0.004, 0);
    mesh(g, cylY(0.035, 0.035, 0.016, 14), mGlass, 0, 0.032, 0);
    sensors.lidar = frame(g, 'lidarFrame');

    // depth camera facing left (-z)
    g = addPart('depthCam', 0.3, 0.65, -0.045);
    mesh(g, bx(0.12, 0.03, 0.03), mDark);
    mesh(g, bx(0.03, 0.02, 0.02), mDark, 0, 0, 0.022);
    mesh(g, cylZ(0.009, 0.009, 0.004, 10), mDepth, -0.036, 0, -0.016);
    mesh(g, cylZ(0.009, 0.009, 0.004, 10), mDepth, 0.036, 0, -0.016);
    mesh(g, cylZ(0.005, 0.005, 0.004, 8), mGlass, 0, 0, -0.016);
    mesh(g, bx(0.12, 0.004, 0.032), mDepth, 0, 0.017, 0);
    sensors.depthCam = frame(g, 'depthCamFrame', 0, 0, -0.0155);

    // front camera at the mast top, pitched 20 degrees down
    g = addPart('frontCam', 0.34, 0.86, 0);
    g.rotation.z = -rad(20);
    mesh(g, bx(0.07, 0.05, 0.09), mDark);
    mesh(g, cylX(0.024, 0.024, 0.01, 12), mFront, 0.038, 0, 0);
    mesh(g, cylX(0.016, 0.016, 0.012, 10), mGlass, 0.04, 0, 0);
    mesh(g, bx(0.03, 0.004, 0.1), mFront, 0.03, 0.028, 0);
    sensors.frontCam = frame(g, 'frontCamFrame', 0.046, 0, 0);

    // bumper bar with end caps and spring rods
    g = addPart('bumper', 0.52, 0.2, 0);
    mesh(g, bx(0.05, 0.1, 0.5), mRubber);
    mesh(g, cylY(0.05, 0.05, 0.1, 10), mRubber, 0, 0, -0.25);
    mesh(g, cylY(0.05, 0.05, 0.1, 10), mRubber, 0, 0, 0.25);
    mesh(g, bx(0.052, 0.016, 0.5), mLime, 0, 0.0, 0);
    mesh(g, cylX(0.006, 0.006, 0.05, 6), mMetal, -0.045, 0, -0.14);
    mesh(g, cylX(0.006, 0.006, 0.05, 6), mMetal, -0.045, 0, 0.14);

    // four limit switches behind the bumper
    g = addPart('bumperSwitches', 0.47, 0.2, 0);
    for (const z of [-0.24, -0.08, 0.08, 0.24]) {
      mesh(g, bx(0.035, 0.035, 0.035), mCream, 0, 0, z);
      mesh(g, cylZ(0.009, 0.009, 0.03, 8), mMetal, 0.025, 0, z);
    }

    // emergency stop on a rear post
    g = addPart('eStop', -0.42, 0.6, 0.25);
    mesh(g, bx(0.03, 0.28, 0.03), mMetal, 0, -0.16, -0.04);
    mesh(g, bx(0.03, 0.02, 0.06), mMetal, 0, -0.03, -0.02);
    mesh(g, cylY(0.04, 0.04, 0.02, 12), mYellow, 0, -0.012, 0);
    mesh(g, cylY(0.03, 0.036, 0.03, 12), mRed, 0, 0.012, 0);

    // drive wheels (spin about z), motors, encoders
    for (const [side, zs] of [['L', -1], ['R', 1]]) {
      const w = addPart('wheel' + side, -0.3, 0.152, zs * 0.29);
      mesh(w, cylZ(0.152, 0.152, 0.08, 20), mRubber);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        mesh(w, bx(0.034, 0.014, 0.082), mDark, Math.cos(a) * 0.152, Math.sin(a) * 0.152, 0, 0, 0, a + Math.PI / 2);
      }
      mesh(w, cylZ(0.095, 0.095, 0.082, 18), mCream);
      mesh(w, cylZ(0.03, 0.03, 0.09, 10), mDark);
      for (let i = 0; i < 3; i++) mesh(w, bx(0.18, 0.014, 0.085), mBrand, 0, 0, 0, 0, 0, (i / 3) * Math.PI);
      wheelParts[side] = w;

      const mo = addPart('motor' + side, -0.3, 0.152, zs * 0.2);
      mesh(mo, cylZ(0.05, 0.05, 0.1, 14), mMetal);
      mesh(mo, bx(0.07, 0.07, 0.03), mDark, 0.0, -0.01, zs * 0.0);

      const en = addPart('encoder' + side, -0.3, 0.152, zs * 0.345);
      const disc = new THREE.Group();
      en.add(disc);
      mesh(disc, cylZ(0.048, 0.048, 0.012, 16), mDark);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        mesh(disc, bx(0.012, 0.012, 0.014), mLime, Math.cos(a) * 0.035, Math.sin(a) * 0.035, 0);
      }
      mesh(en, bx(0.03, 0.02, 0.014), mBoard, 0, 0.062, 0);
      encoderDiscs[side] = disc;
    }

    // front casters
    for (const [side, zs] of [['L', -1], ['R', 1]]) {
      const c = addPart('caster' + side, 0.36, 0.1, zs * 0.25);
      mesh(c, cylZ(0.1, 0.1, 0.04, 14), mRubber);
      mesh(c, cylZ(0.05, 0.05, 0.042, 10), mMetal);
      mesh(c, bx(0.02, 0.11, 0.008), mMetal, 0, 0.055, -0.026);
      mesh(c, bx(0.02, 0.11, 0.008), mMetal, 0, 0.055, 0.026);
      mesh(c, bx(0.07, 0.01, 0.06), mMetal, 0, 0.11, 0);
    }

    // dead wheel under the belly on a short arm
    g = addPart('deadWheel', -0.36, 0.08, 0);
    mesh(g, cylZ(0.08, 0.08, 0.03, 16), mRubber);
    mesh(g, cylZ(0.05, 0.05, 0.034, 12), mLime);
    for (let i = 0; i < 3; i++) mesh(g, bx(0.1, 0.01, 0.036), mDark, 0, 0, 0, 0, 0, (i / 3) * Math.PI);
    mesh(g, bx(0.02, 0.1, 0.02), mMetal, 0, 0.1, 0);
  } else {
    // simplified ghost: box body, two wheels, mast with puck, small depth camera and front camera
    let g = addPart('chassis', 0, 0.24, 0);
    mesh(g, bx(0.9, 0.12, 0.44));
    for (const [side, zs] of [['L', -1], ['R', 1]]) {
      const w = addPart('wheel' + side, -0.3, 0.152, zs * 0.29);
      mesh(w, cylZ(0.152, 0.152, 0.08, 14));
      mesh(w, bx(0.3, 0.02, 0.085));
      wheelParts[side] = w;
    }
    g = addPart('mast', 0.3, 0.59, 0);
    mesh(g, cylY(0.015, 0.015, 0.58, 6));
    g = addPart('lidar', 0.3, 0.55, 0);
    mesh(g, cylY(0.05, 0.05, 0.05, 12));
    sensors.lidar = frame(g, 'lidarFrame');
    g = addPart('depthCam', 0.3, 0.65, -0.045);
    mesh(g, bx(0.12, 0.03, 0.03));
    sensors.depthCam = frame(g, 'depthCamFrame', 0, 0, -0.0155);
    g = addPart('frontCam', 0.34, 0.86, 0);
    g.rotation.z = -rad(20);
    mesh(g, bx(0.07, 0.05, 0.09));
    sensors.frontCam = frame(g, 'frontCamFrame', 0.046, 0, 0);
    g = addPart('controlBox', -0.22, 0.38, -0.04);
    sensors.controlBox = frame(g, 'controlBoxFrame', 0, 0.06, 0);
    g = addPart('uwbTag', -0.3, 0.44, -0.12);
    sensors.uwbTag = frame(g, 'uwbTagFrame', 0, 0.19, 0);
    // keep every contract part name addressable; unmodeled ones are empty groups
    const pos = {
      imu: [-0.22, 0.446, -0.04], encoderL: [-0.3, 0.152, -0.345], encoderR: [-0.3, 0.152, 0.345],
      deadWheel: [-0.36, 0.08, 0], driverBox: [-0.22, 0.34, 0.14], motorL: [-0.3, 0.152, -0.2], motorR: [-0.3, 0.152, 0.2],
      bumper: [0.52, 0.2, 0], bumperSwitches: [0.47, 0.2, 0], eStop: [-0.42, 0.6, 0.25], blade: [0.08, 0.07, 0],
      deck: [0.08, 0.16, 0], engine: [0.08, 0.4, 0], battery: [-0.38, 0.36, 0], casterL: [0.36, 0.1, -0.25],
      casterR: [0.36, 0.1, 0.25],
    };
    for (const [n, p] of Object.entries(pos)) addPart(n, p[0], p[1], p[2]);
    // a flat bumper bar so a ghost still reads as having a front
    mesh(parts.bumper, bx(0.05, 0.1, 0.6));
  }

  // ---- layout: base + explode + extra offsets ----
  let explodeF = 0;
  const _v = new THREE.Vector3();
  function layout() {
    for (const name of Object.keys(parts)) {
      const e = EXPLODE[name] || [0, 0, 0];
      _v.copy(base[name]).add(extra[name]);
      parts[name].position.set(_v.x + e[0] * explodeF, _v.y + e[1] * explodeF, _v.z + e[2] * explodeF);
    }
  }

  // ---- opacity ----
  let opacity = 1;
  const hlEntries = [];
  const applyOpacity = (m) => {
    const b = m.userData.base ?? 1;
    const o = b * opacity;
    m.opacity = o;
    m.transparent = o < 1;
    m.depthWrite = o >= 1;
    m.needsUpdate = true;
  };
  function setOpacity(a) {
    opacity = a;
    for (const m of mats) applyOpacity(m);
    for (const h of hlEntries) applyOpacity(h.clone);
  }
  if (ghost) setOpacity(opts.opacity ?? 0.35);

  // ---- state ----
  let poseX = 0;
  let poseZ = 0;
  let poseH = 0;
  let bladeOn = false;
  let bladeAngle = 0;
  let time = 0;
  let hlColor = new THREE.Color(pal.lime);
  let hlPulse = true;

  function setPose(x, z, heading, { pitch = 0, roll = 0, lift = 0 } = {}) {
    poseX = x; poseZ = z; poseH = heading;
    object.position.set(x, lift, z);
    object.rotation.set(-roll, headingToRotY(heading), pitch);
  }

  function setWheelRotation(left, right) {
    if (wheelParts.L) wheelParts.L.rotation.z = -left;
    if (wheelParts.R) wheelParts.R.rotation.z = -right;
    if (encoderDiscs.L) encoderDiscs.L.rotation.z = -left;
    if (encoderDiscs.R) encoderDiscs.R.rotation.z = -right;
  }

  function setDeadWheel({ rotation = 0, lift = 0 } = {}) {
    parts.deadWheel.rotation.z = -rotation;
    extra.deadWheel.set(0, lift, 0);
    layout();
  }

  function setBumperPush(m) {
    const d = Math.max(0, Math.min(0.03, m));
    extra.bumper.set(-d, 0, 0);
    layout();
  }

  function setBladeAngle(a) {
    bladeAngle = a;
    if (blade) blade.rotation.y = -a;
  }

  function setBlade(on) {
    bladeOn = !!on;
  }

  function applyHighlightPulse() {
    if (!hlEntries.length) return;
    const k = hlPulse ? 0.55 + 0.45 * Math.sin(time * 6) : 0.7;
    for (const h of hlEntries) h.clone.emissiveIntensity = k;
  }

  function tick(dt) {
    time += dt;
    if (bladeOn && blade) {
      bladeAngle += dt * 28;
      blade.rotation.y = -bladeAngle;
    }
    applyHighlightPulse();
  }

  function clearHighlight() {
    for (const h of hlEntries) {
      h.mesh.material = h.orig;
      h.clone.dispose();
    }
    hlEntries.length = 0;
  }

  function highlight(names, { color = '#d7ed87', pulse = true } = {}) {
    clearHighlight();
    hlColor = new THREE.Color(color);
    hlPulse = pulse;
    const list = Array.isArray(names) ? names : [names];
    for (const n of list) {
      const p = parts[n];
      if (!p) continue;
      p.traverse((o) => {
        if (!o.isMesh || !o.material || !('emissive' in o.material)) return;
        const clone = o.material.clone();
        clone.emissive = new THREE.Color(hlColor);
        clone.emissiveIntensity = 0.7;
        clone.color.lerp(hlColor, 0.35);
        hlEntries.push({ mesh: o, orig: o.material, clone });
        o.material = clone;
        applyOpacity(clone);
      });
    }
    applyHighlightPulse();
  }

  function explode(f) {
    explodeF = Math.max(0, Math.min(1, f));
    layout();
  }

  // ---- labels ----
  let labels = [];
  function showPartLabels(world, on) {
    if (on) {
      if (labels.length || ghost || !world || !world.labels) return;
      for (const [name, tone] of LABELED) {
        const p = parts[name];
        if (!p) continue;
        labels.push(world.labels.add(p, PART_NAMES[name], { tone, offset: LABEL_OFFSET[name] || [0, 0.12, 0] }));
      }
    } else {
      for (const l of labels) l.remove();
      labels = [];
    }
  }

  flush();
  layout();
  setPose(0, 0, 0);

  let triangles = 0;
  object.traverse((o) => {
    if (o.isMesh) {
      const g = o.geometry;
      triangles += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    }
  });

  return {
    object, parts, sensors, triangles,
    setPose,
    getPose() { return { x: poseX, z: poseZ, heading: poseH }; },
    setWheelRotation, setDeadWheel, setBumperPush, setBlade, setBladeAngle, tick,
    highlight, clearHighlight, explode, showPartLabels, setOpacity,
    dispose() {
      clearHighlight();
      for (const l of labels) l.remove();
      labels = [];
      object.removeFromParent();
      disposeObject(object);
    },
  };
}
