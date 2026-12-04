// p1-common.js (T2): helpers shared by the Part 1 sub-parts, the app mock and the Part 1 clips.
// Pure data helpers, no DOM and no three.js, so clips can import it too.
//
// NOTE: extra file beyond ARCHITECTURE section 2 (kept inside js/part1/, owned by T2).

import { DEFAULTS, confirmedTrees, isConfirmedTree, zonesWorld, laneBands, treeXZ, snapToGrid } from '../core/orchard-data.js';
import { rayCircle, makeSampler } from '../core/geom.js';

const RAD = Math.PI / 180;

// Map where every detection the user has not reviewed is resolved to its ground truth
// (real trees = tree; post / bucket / pipe = not tree). Explicit user edits are kept.
// Used by p1-5 ("the final map shows the reviewed result").
export function reviewedMap(map) {
  return {
    ...map,
    detections: map.detections.map((d) => (d.userIsTree === null || d.userIsTree === undefined ? { ...d, userIsTree: d.treeId !== null } : d)),
  };
}

// Marker state of a detection: 'tree' | 'nottree' | 'unknown' (amber "?": auto-labelled not tree, low confidence, not reviewed).
export function detectionState(d) {
  if (d.userIsTree === true) return 'tree';
  if (d.userIsTree === false) return 'nottree';
  if (d.autoIsTree) return 'tree';
  return d.confidence < 0.5 ? 'unknown' : 'nottree';
}

// Counters for the app mock: a = counted as tree, c = waiting for review (uncertain), b = counted as not a tree.
export function countDetections(map) {
  let a = 0;
  let b = 0;
  let c = 0;
  for (const d of map.detections) {
    if (isConfirmedTree(d)) a++;
    else if (detectionState(d) === 'unknown') c++;
    else b++;
  }
  return { a, b, c };
}

export function lerpAngle(a, b, k) {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * k;
}

// Heading averaged over s-w .. s+w so a polyline corner turns smoothly instead of snapping.
export function smoothHeading(sampler, s, w = 0.6) {
  const L = sampler.length;
  const a = sampler.at(Math.max(0, s - w));
  const b = sampler.at(s);
  const c = sampler.at(Math.min(L, s + w));
  const sx = Math.cos(a.heading) + Math.cos(b.heading) + Math.cos(c.heading);
  const sz = Math.sin(a.heading) + Math.sin(b.heading) + Math.sin(c.heading);
  return Math.atan2(sz, sx);
}

// Field bounds plus a margin (anchors and the checkpoint lie outside the field).
export function mapBounds(map, margin = 4) {
  const f = map.field;
  return { xMin: Math.min(-5, f.xMin - margin), xMax: f.xMax + margin, zMin: Math.min(-5, f.zMin - margin), zMax: f.zMax + margin };
}

// ---------------------------------------------------------------------------
// Loop-closure drift model (PLAN p1-1-c): the wheel-count route is the true route rotated 0.6 degrees and scaled
// 1.01 about CP, proportional to the distance driven, plus a linear walk so that it ends 0.8 m from CP.
// ---------------------------------------------------------------------------
export const DRIFT = { rotDeg: 0.6, scale: 0.01, endX: 0.55, endZ: -0.58 }; // |end| = 0.80 m

// Offset (estimate - truth) of point (px, pz) when it was visited at route fraction f (0..1); k scales the effect.
export function driftOffset(px, pz, f, k = 1) {
  const a = f * DRIFT.rotDeg * RAD;
  const s = 1 + f * DRIFT.scale;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const rx = s * (px * ca - pz * sa);
  const rz = s * (px * sa + pz * ca);
  return { x: (rx - px + f * DRIFT.endX) * k, z: (rz - pz + f * DRIFT.endZ) * k };
}

// route = [{x,z}] -> { total, fr: fraction at each vertex, est: drifted vertices, offset(i) }
export function driftRoute(route, k = 1) {
  const cum = [0];
  for (let i = 1; i < route.length; i++) cum.push(cum[i - 1] + Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z));
  const total = cum[cum.length - 1] || 1;
  const fr = cum.map((c) => c / total);
  const est = route.map((p, i) => {
    const o = driftOffset(p.x, p.z, fr[i], k);
    return { x: p.x + o.x, z: p.z + o.z };
  });
  return { total, cum, fr, est };
}

// ---------------------------------------------------------------------------
// LiDAR discovery simulation (PLAN p1-1-a): drive `route` and find the arc length s at which each detection first
// gets >= 3 hits within 12 m (720 rays = 0.5 degree, nearest circle wins so trunks hide each other).
// Returns Map(detId -> s metres), Infinity when never found.
// ---------------------------------------------------------------------------
export function computeFoundS(map, route, { stepM = 1, range = 12, rays = 720, minHits = 3 } = {}) {
  const sampler = makeSampler(route);
  const circles = map.detections.map((d) => ({ id: d.id, x: d.x, z: d.z, r: Math.max(d.r, 0.05) }));
  const found = new Map(circles.map((c) => [c.id, Infinity]));
  const cosT = new Float64Array(rays);
  const sinT = new Float64Array(rays);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    cosT[i] = Math.cos(a);
    sinT[i] = Math.sin(a);
  }
  const counts = new Map();
  const near = [];
  const n = Math.ceil(sampler.length / stepM);
  for (let st = 0; st <= n; st++) {
    const s = Math.min(sampler.length, st * stepM);
    const p = sampler.at(s);
    near.length = 0;
    for (const c of circles) if (Math.hypot(c.x - p.x, c.z - p.z) <= range + c.r) near.push(c);
    if (!near.length) continue;
    counts.clear();
    for (let i = 0; i < rays; i++) {
      let best = Infinity;
      let bestC = null;
      for (const c of near) {
        const d = rayCircle(p.x, p.z, cosT[i], sinT[i], c.x, c.z, c.r);
        if (d !== null && d <= range && d < best) { best = d; bestC = c; }
      }
      if (bestC) counts.set(bestC.id, (counts.get(bestC.id) || 0) + 1);
    }
    for (const [id, cnt] of counts) if (cnt >= minHits && found.get(id) === Infinity) found.set(id, s);
  }
  return found;
}

// ---------------------------------------------------------------------------
// Grid snapping used by p1-4-b and the snap-grid clip: per detection -> { det, snap, confirmed }, plus the grid
// nodes that have no confirmed tree.
// ---------------------------------------------------------------------------
export function snapAll(map) {
  const items = map.detections.map((d) => ({ det: d, snap: snapToGrid(map, d.x, d.z), confirmed: isConfirmedTree(d) }));
  const taken = new Set(items.filter((it) => it.confirmed && it.snap.onGrid).map((it) => it.snap.id));
  const missing = [];
  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      const id = `R${r + 1}-T${c + 1}`;
      if (!taken.has(id)) {
        const p = treeXZ(map, r, c);
        missing.push({ id, row: r, col: c, x: p.x, z: p.z });
      }
    }
  }
  return { items, missing };
}

// ---------------------------------------------------------------------------
// Summary numbers for the final-map legend.
// ---------------------------------------------------------------------------
// Approximate mowable area: lane band width x free length, minus the red zones (0.25 m cell sampling).
export function mowableArea(map) {
  const f = map.field;
  const bands = laneBands(map, DEFAULTS.mowerHalfWidth);
  const zones = zonesWorld(map);
  const cell = 0.25;
  let n = 0;
  for (const b of bands) {
    for (let z = b.lo + cell / 2; z < b.hi; z += cell) {
      for (let x = f.xMin + cell / 2; x < f.xMax; x += cell) {
        let blocked = false;
        for (const zw of zones) {
          if (zw.shape === 'circle') { if (Math.hypot(x - zw.x, z - zw.z) < zw.r) { blocked = true; break; } }
          else if (x >= zw.x0 && x <= zw.x1 && z >= zw.z0 && z <= zw.z1) { blocked = true; break; }
        }
        if (!blocked) n++;
      }
    }
  }
  return n * cell * cell;
}

export function summary(map) {
  return {
    trees: confirmedTrees(map).length,
    zones: map.zones.length,
    ring: map.ringRadius,
    spacing: map.spacing,
    area: mowableArea(map),
  };
}
