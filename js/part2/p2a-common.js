// p2a-common.js (T3): helpers shared by p2-1 ... p2-4 (not part of the ARCHITECTURE file list; owned by T3).
// - prepareMap(): map used by Part 2. One per-detection rule everywhere (REVIEW P0-2): a label the user set explicitly is kept,
//   a detection never touched is resolved to the truth (reviewedMap from p1-common, same as p1-5). Optional clearPath drops red zones
//   that sit on the scripted straight drive (REVIEW P0-3).
// - makeScope(): tracks case-specific 3D objects / labels so setCase() can clean up before building the next case.
// - small geometry helpers for the lane L1 scene (row R1 on the mower's left).

import * as THREE from 'three';
import { reviewedMap as fillUnreviewed } from '../part1/p1-common.js';
import { inflateObstacles } from '../core/planner.js';
import { obstacleIntervalAtZ } from '../core/geom.js';
import { disposeObject, palette } from '../core/fx.js';

export const TRUTH_NOTE = 'แผนที่: ใช้ป้ายต้นไม้ตามจริง (ยังไม่ได้ตรวจในแอป)';
export const WHEEL_R = 0.152;

// path = { z, x0, x1 }: drop zones whose inflated footprint crosses the segment (margin 0.3 m)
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

// The straight drive along lane L1 used by p2-3 and p2-4 (from the raw map; trees and spacing do not depend on labels).
// x runs from the start (R1-T1 + S/4) to the furthest end any case reaches, plus 4 m.
export function l1DrivePath(map) {
  const trees = r1Trees(map);
  const x0 = trees[0].x + map.spacing / 4;
  const xEnd = Math.max(trees[0].x + 2.5 * map.spacing, x0 + 12);
  return { z: laneL1Z(map), x0, x1: xEnd + 4 };
}

export function prepareMap(store, opts = {}) {
  const raw = store.getMap();
  let map = fillUnreviewed(raw);
  if (opts.clearPath) map = dropZonesOnPath(map, opts.clearPath);
  return { raw, map, truth: raw.detections.some((d) => d.userIsTree == null) };
}

// Hook for the truth-label note. The note text is not in PLAN.md, so it is NOT shown (the HUD would carry unplanned Thai text on
// every case); set SHOW_TRUTH_NOTE = true to show it again.
const SHOW_TRUTH_NOTE = false;
export function withNote(rows, info) {
  if (SHOW_TRUTH_NOTE && info && info.truth) rows.push({ label: TRUTH_NOTE, tone: 'muted' });
  return rows;
}

export function makeScope(world) {
  const items = [];
  return {
    // fx handle ({object, dispose}) added under `parent` (default world.root)
    fx(handle, parent) {
      (parent || world.root).add(handle.object);
      items.push(handle);
      return handle;
    },
    // raw Object3D added under world.root, disposed with the scope
    obj(o, parent) {
      (parent || world.root).add(o);
      items.push({ dispose() { o.removeFromParent(); disposeObject(o); } });
      return o;
    },
    label(parent, text, opts) {
      const l = world.labels.add(parent, text, opts);
      items.push({ dispose() { l.remove(); } });
      return l;
    },
    track(handle) { items.push(handle); return handle; },
    clear() {
      for (const it of items.splice(0).reverse()) {
        try { (it.dispose || it.remove).call(it); } catch (_) { /* already gone */ }
      }
    },
  };
}

// Narrow (portrait phone) viewports see far less sideways than the desktop 16:10 view PLAN.md was written for. Scale the camera
// distance (from its target, or the follow offset) by refAspect / aspect so the same scene stays in frame. 1 on desktop.
export function viewScale(world, refAspect = 1.6) {
  const a = world.camera.aspect || refAspect;
  return Math.max(1, Math.min(2, refAspect / a));
}
export function fitView(world, view) {
  const k = viewScale(world);
  if (k === 1) return view;
  const [px, py, pz] = view.pos;
  const [tx, ty, tz] = view.target;
  return { pos: [tx + (px - tx) * k, ty + (py - ty) * k, tz + (pz - tz) * k], target: view.target };
}
export function fitOffset(world, offset) {
  const k = viewScale(world);
  return k === 1 ? offset : offset.map((v) => v * k);
}

export const rowZ = (map, r) => map.fieldOffset + map.spacing / 2 + r * map.spacing;
export const laneL1Z = (map) => rowZ(map, 0) + map.spacing / 2;
export const r1Trees = (map) => map.trees.filter((t) => t.row === 0).sort((a, b) => a.x - b.x);

// Physical circles seen by the LiDAR: real trunks (ground truth) + the three false objects.
export function lidarCircles(map) {
  const out = [];
  for (const t of map.trees) out.push({ x: t.x, z: t.z, r: t.trunkR, id: t.id });
  for (const d of map.detections) if (!d.treeId) out.push({ x: d.x, z: d.z, r: d.r, id: d.id });
  return out;
}

export const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
export const f2 = (x) => {
  const v = Math.round(x * 100) / 100;
  return (Object.is(v, -0) || v === 0 ? 0 : v).toFixed(2);
};

// Dashed ground line (one mesh). Own implementation because fx.makeRibbon({dashed:true}) can loop forever on some inputs
// (REQUEST(T1B): fx.js buildPieces, line ~128: `phase < dash` must be `phase < dash - 1e-9`, else t1 == t and the while loop never advances).
// points [{x,z}], returns { object, setProgress(k 0..1 by length), dispose() }.
export function makeDashLine(points, { width = 0.1, color, y = 0.05, opacity = 1, dash = 0.45, gap = 0.3 } = {}) {
  const quads = []; // [ax, az, bx, bz, s0, s1]
  let s = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-9) continue;
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    const period = dash + gap;
    for (let t = 0; t < len; t += period) {
      const t1 = Math.min(len, t + dash);
      quads.push([a.x + ux * t, a.z + uz * t, a.x + ux * t1, a.z + uz * t1, s + t, s + t1, ux, uz]);
    }
    s += len;
  }
  const N = quads.length;
  const pos = new Float32Array(N * 12);
  const idx = new Uint32Array(N * 6);
  const hw = width / 2;
  quads.forEach((q, i) => {
    const nx = -q[7] * hw;
    const nz = q[6] * hw;
    pos.set([q[0] + nx, y, q[1] + nz, q[0] - nx, y, q[1] - nz, q[2] + nx, y, q[3] + nz, q[2] - nx, y, q[3] - nz], i * 12);
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color || '#7a55c7'), transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  const object = new THREE.Group();
  object.add(mesh);
  return {
    object,
    length: s,
    setProgress(k) {
      const sm = Math.max(0, Math.min(1, k)) * s;
      let c = 0;
      while (c < N && quads[c][5] <= sm) c++;
      geo.setDrawRange(0, c * 6);
    },
    dispose() { object.removeFromParent(); geo.dispose(); mat.dispose(); },
  };
}

// Simple ground disc (flat, unlit) used for markers.
export function makeDisc(color, r = 0.2, opacity = 1) {
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color), transparent: opacity < 1, opacity, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 24).rotateX(-Math.PI / 2), mat);
  m.position.y = 0.07;
  m.renderOrder = 4;
  return m;
}

// UWB anchor post (1.8 m, violet cap). ghost = faded copy.
export function makeAnchorPost({ ghost = false } = {}) {
  const pal = palette();
  const g = new THREE.Group();
  const op = ghost ? 0.28 : 1;
  const mk = (color) => new THREE.MeshStandardMaterial({
    color: new THREE.Color(color), roughness: 0.8, metalness: 0, transparent: ghost, opacity: op, depthWrite: !ghost,
  });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 6).translate(0, 0.9, 0), mk('#59615c'));
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.06, 10).translate(0, 0.03, 0), mk('#59615c'));
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8).translate(0, 1.85, 0), mk(pal.uwb));
  g.add(post, base, cap);
  return g;
}
