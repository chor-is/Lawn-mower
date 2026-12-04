// orchard-data.js (T1B) - map generation, grid math, scan route, lane bands, Thai name helpers.
// Pure data module: no DOM, no three.js. Contract: ARCHITECTURE sections 4, 5, 6.3.
//
// NOTE: extra export beyond the contract: applyTruthLabels(map) -> copy of the map where every detection is
// labelled with its ground truth (trees = tree, post/bucket/pipe = not tree). Used by dev pages and tests.

import { dist, rng32 } from './geom.js';

export const DEFAULTS = {
  rows: 4, cols: 6, spacing: 8, spacingMin: 6, spacingMax: 12, spacingStep: 0.5,
  fieldOffset: 2,
  ringRadius: 1.5, ringMin: 0.5,
  mowerHalfWidth: 0.33, mowerLength: 0.90, mowerWidth: 0.65,
  demoStep: 1.0, realStep: 0.35, bladeWidth: 0.40, overlap: 0.05,
  trunkRadius: [0.15, 0.22], detectionNoise: 0.15, seed: 42,
  anchors: [{ id: 'A1', x: -3, z: -3 }, { id: 'A2', x: 4, z: -3 }, { id: 'A3', x: -3, z: 4 }], anchorHeight: 1.8,
  lidarHeight: 0.55, lidarRange: 15, lidarRays: 720,
  roadOffset: 1.0,
};

const clampNum = (x, a, b) => (x < a ? a : x > b ? b : x);

export function ringMax(spacing) {
  return Math.min(3.0, spacing / 2 - 0.6);
}

function clampSpacing(S) {
  const step = DEFAULTS.spacingStep;
  const v = Math.round(S / step) * step;
  return clampNum(v, DEFAULTS.spacingMin, DEFAULTS.spacingMax);
}

// ---- grid helpers (work on any object carrying fieldOffset + spacing) ----
export function gridToWorld(map, gx, gz) {
  const m = map.spacing / 2;
  return { x: map.fieldOffset + m + gx * map.spacing, z: map.fieldOffset + m + gz * map.spacing };
}

export function worldToGrid(map, x, z) {
  const m = map.spacing / 2;
  return { gx: (x - map.fieldOffset - m) / map.spacing, gz: (z - map.fieldOffset - m) / map.spacing };
}

export function treeXZ(map, row, col) {
  return gridToWorld(map, col, row);
}

// Fixed physical false objects, in grid coordinates (positions follow the spacing).
const FALSE_OBJECTS = [
  { kind: 'post', gx: 1.5, gz: 0, r: 0.12, autoIsTree: true },
  { kind: 'bucket', gx: 4.5, gz: 2.4375, r: 0.2, autoIsTree: false },
  { kind: 'pipe', gx: 2.5, gz: 3.4, r: 0.05, autoIsTree: true },
];

// Default red zones in grid coordinates.
const DEFAULT_ZONES = [
  { id: 'Z1', type: 'hole', shape: 'circle', gx: 0.75, gz: 0.5, r: 0.6 },
  { id: 'Z2', type: 'pond', shape: 'circle', gx: 3, gz: 1.5, r: 1.2 },
  { id: 'Z3', type: 'ditch', shape: 'rect', gx: 4.375, gz: 3.40625, w: 10, h: 1.5 },
];

const pad2 = (n) => (n < 10 ? '0' + n : '' + n);

export function generateMap(opts = {}) {
  const rows = opts.rows ?? DEFAULTS.rows;
  const cols = opts.cols ?? DEFAULTS.cols;
  const spacing = clampSpacing(opts.spacing ?? DEFAULTS.spacing);
  const ringRadius = clampNum(opts.ringRadius ?? DEFAULTS.ringRadius, DEFAULTS.ringMin, ringMax(spacing));
  const fieldOffset = DEFAULTS.fieldOffset;
  const m = spacing / 2;
  const field = {
    xMin: fieldOffset,
    xMax: fieldOffset + 2 * m + (cols - 1) * spacing,
    zMin: fieldOffset,
    zMax: fieldOffset + 2 * m + (rows - 1) * spacing,
  };
  const map = {
    version: 1,
    rows, cols, spacing, ringRadius, fieldOffset,
    field,
    checkpoint: { x: 0, z: 0, heading: 0 },
    anchors: DEFAULTS.anchors.map((a) => ({ id: a.id, x: a.x, z: a.z, h: Math.atan2(-a.z, -a.x) })),
    trees: [],
    detections: [],
    zones: [],
  };

  // Seeded generation: a fixed number of draws per tree, so a given tree index keeps its attributes
  // regardless of spacing (respace only moves positions).
  const rng = rng32(DEFAULTS.seed);
  const [tr0, tr1] = DEFAULTS.trunkRadius;
  const noise = DEFAULTS.detectionNoise;
  let di = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = [rng(), rng(), rng(), rng(), rng(), rng(), rng()];
      const id = `R${r + 1}-T${c + 1}`;
      const p = treeXZ(map, r, c);
      const trunkR = tr0 + u[0] * (tr1 - tr0);
      const canopyR = 2.5 + u[1] * 0.7;
      const height = 4 + u[2] * 2;
      map.trees.push({ id, row: r, col: c, x: p.x, z: p.z, trunkR, canopyR, height });
      const weak = r === 2 && c === 4; // R3-T5: grass hides the trunk
      di++;
      map.detections.push({
        id: 'D' + pad2(di),
        kind: 'tree',
        treeId: id,
        x: p.x + (u[3] * 2 - 1) * noise,
        z: p.z + (u[4] * 2 - 1) * noise,
        r: trunkR + (u[5] - 0.5) * 0.04,
        confidence: weak ? 0.42 : 0.80 + u[6] * 0.17,
        autoIsTree: !weak,
        userIsTree: null,
      });
    }
  }
  for (const f of FALSE_OBJECTS) {
    const conf = 0.55 + rng() * 0.2;
    if (f.gx < -0.5 || f.gx > cols - 0.5 || f.gz < -0.5 || f.gz > rows - 0.5) continue;
    const p = gridToWorld(map, f.gx, f.gz);
    di++;
    map.detections.push({
      id: 'D' + pad2(di),
      kind: f.kind,
      treeId: null,
      x: p.x, z: p.z, r: f.r,
      confidence: conf,
      autoIsTree: f.autoIsTree,
      userIsTree: null,
    });
  }
  for (const z of DEFAULT_ZONES) {
    const gx = z.gx;
    const gz = z.gz;
    if (gx < -0.5 || gx > cols - 0.5 || gz < -0.5 || gz > rows - 0.5) continue;
    map.zones.push({ ...z });
  }
  return map;
}

export function respace(map, spacing) {
  const next = generateMap({ rows: map.rows, cols: map.cols, spacing, ringRadius: map.ringRadius });
  const labels = new Map();
  for (const d of map.detections) labels.set(d.id, d.userIsTree);
  for (const d of next.detections) {
    if (labels.has(d.id)) d.userIsTree = labels.get(d.id);
  }
  next.zones = map.zones.map((z) => ({ ...z }));
  return next;
}

export function applyTruthLabels(map) {
  return { ...map, detections: map.detections.map((d) => ({ ...d, userIsTree: d.treeId !== null })) };
}

export function isConfirmedTree(det) {
  return det.userIsTree ?? det.autoIsTree;
}

export function confirmedTrees(map) {
  const out = [];
  for (const d of map.detections) {
    if (isConfirmedTree(d)) out.push({ detId: d.id, treeId: d.treeId, x: d.x, z: d.z, r: d.r });
  }
  return out;
}

export function zoneToWorld(map, zone) {
  const c = gridToWorld(map, zone.gx, zone.gz);
  if (zone.shape === 'rect') {
    return {
      id: zone.id, type: zone.type, shape: 'rect',
      x0: c.x - zone.w / 2, z0: c.z - zone.h / 2, x1: c.x + zone.w / 2, z1: c.z + zone.h / 2,
    };
  }
  return { id: zone.id, type: zone.type, shape: 'circle', x: c.x, z: c.z, r: zone.r };
}

export function zonesWorld(map) {
  return map.zones.map((z) => zoneToWorld(map, z));
}

// Mowable bands between tree rows: z ranges for the mower CENTERLINE (see planner step 1).
export function laneBands(map, halfWidth) {
  const hw = halfWidth ?? DEFAULTS.mowerHalfWidth;
  const R = map.ringRadius + hw;
  const S = map.spacing;
  const zRow = (r) => map.fieldOffset + S / 2 + r * S;
  const last = map.rows - 1;
  const raw = [];
  raw.push([map.field.zMin + hw, zRow(0) - R]);
  for (let k = 1; k <= last; k++) raw.push([zRow(k - 1) + R, zRow(k) - R]);
  raw.push([zRow(last) + R, map.field.zMax - hw]);
  const out = [];
  raw.forEach(([lo, hi], index) => {
    if (hi >= lo) out.push({ index, lo, hi, center: (lo + hi) / 2 });
  });
  return out;
}

export function roadLoop(map) {
  const off = DEFAULTS.roadOffset;
  const f = map.field;
  return { xW: f.xMin - off, xE: f.xMax + off, zN: f.zMin - off, zS: f.zMax + off };
}

// RC mapping drive: serpentine through the lanes, then once around the road, back to CP.
export function scanRoute(map) {
  const S = map.spacing;
  const m = S / 2;
  const f = map.field;
  const off = Math.max(0, Math.min(1.6, 0.8 * (S / 2 - map.ringRadius - 0.33)));
  const lanes = [f.zMin + 0.8];
  for (let r = 1; r <= map.rows - 1; r++) lanes.push(map.fieldOffset + m + (r - 0.5) * S - off);
  lanes.push(f.zMax + 1);
  const xa = f.xMin + 1;
  const xb = f.xMax - 1;
  const route = [{ x: map.checkpoint.x, z: map.checkpoint.z }];
  let eastward = true;
  for (const z of lanes) {
    route.push({ x: eastward ? xa : xb, z });
    route.push({ x: eastward ? xb : xa, z });
    eastward = !eastward;
  }
  const road = roadLoop(map);
  const lastZ = lanes[lanes.length - 1];
  route.push({ x: road.xE, z: lastZ });
  route.push({ x: road.xE, z: road.zN });
  route.push({ x: road.xW, z: road.zN });
  route.push({ x: map.checkpoint.x, z: map.checkpoint.z });
  // drop consecutive duplicates
  const out = [route[0]];
  for (let i = 1; i < route.length; i++) {
    const p = route[i];
    const q = out[out.length - 1];
    if (Math.abs(p.x - q.x) > 1e-9 || Math.abs(p.z - q.z) > 1e-9) out.push(p);
  }
  return out;
}

// Nearest grid tree slot to a measured point.
export function snapToGrid(map, x, z) {
  const g = worldToGrid(map, x, z);
  const row = Math.round(g.gz);
  const col = Math.round(g.gx);
  const c = gridToWorld(map, col, row);
  const residual = dist(x, z, c.x, c.z);
  const inside = row >= 0 && row < map.rows && col >= 0 && col < map.cols;
  return {
    row, col,
    id: `R${row + 1}-T${col + 1}`,
    residual,
    onGrid: inside && residual <= 0.25 * map.spacing,
  };
}

export function kindThai(kind) {
  switch (kind) {
    case 'tree': return 'ต้นไม้';
    case 'post': return 'เสาไม้';
    case 'bucket': return 'ถังน้ำ';
    case 'pipe': return 'ท่อปั๊มน้ำ';
    default: return String(kind);
  }
}

export function zoneThai(type) {
  switch (type) {
    case 'hole': return 'หลุม';
    case 'pond': return 'บ่อน้ำ';
    case 'ditch': return 'คูน้ำ';
    default: return String(type);
  }
}
