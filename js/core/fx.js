// fx.js (T1B) - reusable 3D effects. Contract: ARCHITECTURE 6.9. Every maker returns a handle with
// `object` (caller adds it to a parent) and `dispose()`.
//
// NOTES (interpretations / extras):
//  - Actor makers (makePerson, makeDog, makeBucket, makeStump, makeBranch, makeWheelbarrow) return the THREE.Group itself;
//    the group also carries `.object` (itself) and `.dispose()` so both `scene.add(actor)` and `actor.object` work.
//  - makeLidarScan().update(...) returns the shared `hits` array (reused every call, do not keep it across frames);
//    `hits.hitsById` is a Map(id -> count). Hit angle = world angle (rad); `rel` = angle relative to pose heading.
//    The scan origin is exactly the pose passed in (pass the LiDAR position, or add `pose.fwd` meters along heading).
//  - Extra exports: palette(), disposeObject(), dashedRingGeometry().

import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { rayCircle, angleDiff, hash01, rng32 } from './geom.js';
import { DEFAULTS } from './orchard-data.js';

// ---------------------------------------------------------------- palette

const FALLBACK = {
  brand: '#013927', cream: '#fff8c6', lime: '#d7ed87', danger: '#c84b31', bg: '#fbfaf1', surface: '#ffffff',
  ink: '#10231a', muted: '#5b6b61', line: '#d9dccb', warn: '#c98a12', lidar: '#5aa83a', depth: '#2f7fd1',
  front: '#138a8a', uwb: '#7a55c7', ghost: '#8d978f', grass: '#5f8b3a', mowed: '#8fb85a', trunk: '#6b4a2f',
  canopy: '#2f6b3a',
};

let paletteCache = null;
if (typeof window !== 'undefined') window.addEventListener('themechange', () => { paletteCache = null; });

function toHex(n) {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
}

function resolveToken(name, probe) {
  const fb = FALLBACK[name];
  try {
    const cs = getComputedStyle(document.documentElement);
    if (!cs.getPropertyValue('--' + name).trim()) return fb;
    probe.style.color = '';
    probe.style.color = `var(--${name})`;
    const c = getComputedStyle(probe).color;
    const m = /rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(c);
    if (m) return '#' + toHex(+m[1]) + toHex(+m[2]) + toHex(+m[3]);
    const m2 = /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(c);
    if (m2) return '#' + toHex(+m2[1] * 255) + toHex(+m2[2] * 255) + toHex(+m2[3] * 255);
  } catch (e) { /* fall through */ }
  return fb;
}

// Resolved CSS token colors as '#rrggbb' strings (light-dark() aware). Cached; cleared on 'themechange'.
export function palette() {
  if (paletteCache) return paletteCache;
  const out = { ...FALLBACK };
  if (typeof document !== 'undefined' && document.documentElement) {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
    document.documentElement.appendChild(probe);
    for (const k of Object.keys(FALLBACK)) out[k] = resolveToken(k, probe);
    probe.remove();
  }
  paletteCache = out;
  return out;
}

export function disposeObject(root) {
  if (!root) return;
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      for (const k of Object.keys(m)) {
        const v = m[k];
        if (v && v.isTexture) v.dispose();
      }
      m.dispose();
    }
  });
}

function basicMat(color, opacity = 1, extra = {}) {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(color),
    transparent: opacity < 1,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: opacity >= 1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    ...extra,
  });
}

// ---------------------------------------------------------------- strips (ribbon / swath)

// Pieces: quads described by A, B (center line ends) and half-width. Joint squares have s0 === s1.
function buildPieces(points, width, dashed) {
  const pieces = [];
  const n = points.length;
  let s = 0;
  const dash = Math.max(width * 4, 0.45);
  const gap = Math.max(width * 3, 0.3);
  let prevDir = null;
  for (let i = 0; i < n - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-9) continue;
    const ux = dx / len;
    const uz = dz / len;
    if (!dashed && prevDir) {
      // joint square at vertex a, aligned to the incoming direction
      const h = width / 2;
      pieces.push({
        ax: a.x - prevDir.x * h, az: a.z - prevDir.z * h, bx: a.x + prevDir.x * h, bz: a.z + prevDir.z * h,
        ux: prevDir.x, uz: prevDir.z, s0: s, s1: s,
      });
    }
    if (!dashed) {
      pieces.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, ux, uz, s0: s, s1: s + len });
    } else {
      // dash phase continues along the whole path
      let t = 0;
      while (t < len - 1e-9) {
        const period = dash + gap;
        const phase = (s + t) % period;
        if (phase < dash - 1e-9) {
          const t1 = Math.min(len, t + (dash - phase));
          pieces.push({
            ax: a.x + ux * t, az: a.z + uz * t, bx: a.x + ux * t1, bz: a.z + uz * t1,
            ux, uz, s0: s + t, s1: s + t1,
          });
          t = Math.max(t1, t + 1e-6); // REVIEW fix: always advance (float rounding could stall the loop)
        } else {
          t = Math.min(len, t + Math.max(period - phase, 1e-6));
        }
      }
    }
    prevDir = { x: ux, z: uz };
    s += len;
  }
  return { pieces, length: s };
}

function makeStrip(points, width, { color, y, opacity, dashed }) {
  const { pieces, length } = buildPieces(points, width, dashed);
  const N = pieces.length;
  const pos = new Float32Array(N * 12);
  const idx = new Uint32Array(N * 6);
  const hw = width / 2;
  for (let i = 0; i < N; i++) {
    const p = pieces[i];
    const nx = -p.uz;
    const nz = p.ux;
    const o = i * 12;
    pos[o] = p.ax + nx * hw; pos[o + 1] = y; pos[o + 2] = p.az + nz * hw;
    pos[o + 3] = p.ax - nx * hw; pos[o + 4] = y; pos[o + 5] = p.az - nz * hw;
    pos[o + 6] = p.bx + nx * hw; pos[o + 7] = y; pos[o + 8] = p.bz + nz * hw;
    pos[o + 9] = p.bx - nx * hw; pos[o + 10] = y; pos[o + 11] = p.bz - nz * hw;
    const v = i * 4;
    idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
  }
  const full = pos.slice();
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.setDrawRange(0, 0);
  const mat = basicMat(color, opacity);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  let lastPartial = -1;
  let lastS = -1;

  function setLength(sm) {
    sm = sm < 0 ? 0 : sm > length ? length : sm;
    if (sm === lastS) return;
    lastS = sm;
    if (lastPartial >= 0) {
      const o = lastPartial * 12;
      for (let j = 0; j < 12; j++) pos[o + j] = full[o + j];
      lastPartial = -1;
      attr.needsUpdate = true;
    }
    // c = number of pieces with s1 <= sm
    let lo = 0;
    let hi = N;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pieces[mid].s1 <= sm) lo = mid + 1;
      else hi = mid;
    }
    let count = lo;
    if (count < N && pieces[count].s0 < sm && pieces[count].s1 > sm) {
      const p = pieces[count];
      const f = (sm - p.s0) / (p.s1 - p.s0);
      const o = count * 12;
      for (let j = 0; j < 2; j++) {
        const q = o + 6 + j * 3; // far vertices
        const r = o + j * 3; // near vertices
        pos[q] = full[r] + (full[q] - full[r]) * f;
        pos[q + 1] = full[r + 1];
        pos[q + 2] = full[r + 2] + (full[q + 2] - full[r + 2]) * f;
      }
      lastPartial = count;
      attr.needsUpdate = true;
      count += 1;
    }
    geo.setDrawRange(0, count * 6);
  }
  return { mesh, mat, geo, length, setLength };
}

export function makeRibbon(points, { width = 0.12, color, y = 0.02, opacity = 1, dashed = false } = {}) {
  const c = color ?? palette().brand;
  const strip = makeStrip(points, width, { color: c, y, opacity, dashed });
  strip.setLength(strip.length); // REVIEW fix: ribbons start fully drawn (callers that animate call setProgress themselves)
  const object = new THREE.Group();
  object.add(strip.mesh);
  return {
    object,
    length: strip.length,
    setProgress(k) { strip.setLength(Math.max(0, Math.min(1, k)) * strip.length); },
    setColor(col) { strip.mat.color.set(col); },
    setVisible(b) { object.visible = b; },
    dispose() { object.removeFromParent(); disposeObject(object); },
  };
}

export function makeSwathTrail(points, width, { color } = {}) {
  const c = color ?? palette().mowed;
  const strip = makeStrip(points, width, { color: c, y: 0.012, opacity: 1, dashed: false });
  const object = new THREE.Group();
  object.add(strip.mesh);
  return {
    object,
    length: strip.length,
    setDistance(s) { strip.setLength(s); },
    setColor(col) { strip.mat.color.set(col); },
    dispose() { object.removeFromParent(); disposeObject(object); },
  };
}

// ---------------------------------------------------------------- ground rings and rects

const RING_SEGS = 96;

export function dashedRingGeometry(r, w, dashes = 16, segs = RING_SEGS) {
  // dashes only: indices of an (inner,outer) vertex strip; helper for static dashed outlines
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array((segs + 1) * 6);
  const idx = [];
  const per = segs / dashes;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    pos.set([c * (r - w / 2), 0, s * (r - w / 2), c * (r + w / 2), 0, s * (r + w / 2)], i * 6);
  }
  for (let i = 0; i < segs; i++) {
    if (dashes && i % per >= per / 2) continue;
    idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export function makeGroundRing(x, z, r, { color, width = 0.05, opacity = 1, dashed = false, fill = 0 } = {}) {
  const c = color ?? palette().danger;
  const segs = RING_SEGS;
  const pos = new Float32Array((segs + 1) * 6);
  const idx = [];
  const per = 6;
  for (let i = 0; i < segs; i++) {
    if (dashed && i % per >= per / 2) continue;
    idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
  }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3);
  geo.setAttribute('position', attr);
  geo.setIndex(idx);
  const ringMat = basicMat(c, opacity);
  const ring = new THREE.Mesh(geo, ringMat);
  ring.position.y = 0.03;
  ring.frustumCulled = false;
  ring.renderOrder = 2;
  const object = new THREE.Group();
  object.add(ring);
  let fillMesh = null;
  let fillMat = null;
  if (fill > 0) {
    fillMat = basicMat(c, fill);
    fillMesh = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), fillMat);
    fillMesh.position.y = 0.025;
    fillMesh.renderOrder = 1;
    object.add(fillMesh);
  }
  let radius = r;
  function setRadius(rr) {
    radius = rr;
    const ri = Math.max(rr - width / 2, 0);
    const ro = rr + width / 2;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const o = i * 6;
      pos[o] = cs * ri; pos[o + 1] = 0; pos[o + 2] = sn * ri;
      pos[o + 3] = cs * ro; pos[o + 4] = 0; pos[o + 5] = sn * ro;
    }
    attr.needsUpdate = true;
    if (fillMesh) fillMesh.scale.set(Math.max(rr, 1e-4), 1, Math.max(rr, 1e-4));
  }
  setRadius(r);
  object.position.set(x, 0, z);
  return {
    object,
    setRadius,
    getRadius() { return radius; },
    setPosition(px, pz) { object.position.set(px, object.position.y, pz); },
    setColor(col) { ringMat.color.set(col); if (fillMat) fillMat.color.set(col); },
    setVisible(b) { object.visible = b; },
    dispose() { object.removeFromParent(); disposeObject(object); },
  };
}

export function makeGroundRect(x0, z0, x1, z1, { color, opacity = 0.25, outline = true } = {}) {
  const c = color ?? palette().danger;
  const fillPos = new Float32Array(12);
  const fillGeo = new THREE.BufferGeometry();
  const fillAttr = new THREE.BufferAttribute(fillPos, 3);
  fillGeo.setAttribute('position', fillAttr);
  fillGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const fillMat = basicMat(c, opacity);
  const fillMesh = new THREE.Mesh(fillGeo, fillMat);
  fillMesh.position.y = 0.025;
  fillMesh.frustumCulled = false;
  fillMesh.renderOrder = 1;
  const object = new THREE.Group();
  object.add(fillMesh);

  let edgeAttr = null;
  let edgePos = null;
  let edgeMat = null;
  if (outline) {
    edgePos = new Float32Array(4 * 4 * 3);
    const g = new THREE.BufferGeometry();
    edgeAttr = new THREE.BufferAttribute(edgePos, 3);
    g.setAttribute('position', edgeAttr);
    const ix = [];
    for (let i = 0; i < 4; i++) ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
    g.setIndex(ix);
    edgeMat = basicMat(c, Math.min(1, opacity + 0.6));
    const m = new THREE.Mesh(g, edgeMat);
    m.position.y = 0.03;
    m.frustumCulled = false;
    m.renderOrder = 2;
    object.add(m);
  }
  function set(ax, az, bx, bz) {
    const xa = Math.min(ax, bx);
    const xb = Math.max(ax, bx);
    const za = Math.min(az, bz);
    const zb = Math.max(az, bz);
    fillPos.set([xa, 0, za, xb, 0, za, xb, 0, zb, xa, 0, zb]);
    fillAttr.needsUpdate = true;
    if (edgePos) {
      const t = 0.05;
      const q = (i, ax0, az0, ax1, az1, ax2, az2, ax3, az3) => {
        edgePos.set([ax0, 0, az0, ax1, 0, az1, ax2, 0, az2, ax3, 0, az3], i * 12);
      };
      q(0, xa, za, xa, za + t, xb, za, xb, za + t); // north
      q(1, xa, zb - t, xa, zb, xb, zb - t, xb, zb); // south
      q(2, xa, za, xa + t, za, xa, zb, xa + t, zb); // west
      q(3, xb - t, za, xb, za, xb - t, zb, xb, zb); // east
      edgeAttr.needsUpdate = true;
    }
  }
  set(x0, z0, x1, z1);
  return {
    object,
    set,
    setColor(col) { fillMat.color.set(col); if (edgeMat) edgeMat.color.set(col); },
    setVisible(b) { object.visible = b; },
    dispose() { object.removeFromParent(); disposeObject(object); },
  };
}

// Outline rectangle centered on the pose point; attach under mower.object (follows it).
export function makeFootprint(lengthM, widthM, { color } = {}) {
  const h = makeGroundRect(-lengthM / 2, -widthM / 2, lengthM / 2, widthM / 2, {
    color: color ?? palette().cream, opacity: 0.12, outline: true,
  });
  return h;
}

// ---------------------------------------------------------------- LiDAR scan

export function makeLidarScan({ rays = DEFAULTS.lidarRays, drawEvery = 4, range = DEFAULTS.lidarRange, color } = {}) {
  const pal = palette();
  const col = color ?? pal.lidar;
  const nDraw = Math.ceil(rays / drawEvery);
  const hitLinePos = new Float32Array(nDraw * 6);
  const missLinePos = new Float32Array(nDraw * 6);
  const hitPtPos = new Float32Array(rays * 3);
  const badPtPos = new Float32Array(rays * 3);
  const mk = (arr, dyn = true) => {
    const g = new THREE.BufferGeometry();
    const a = new THREE.BufferAttribute(arr, 3);
    if (dyn) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', a);
    g.setDrawRange(0, 0);
    return { g, a };
  };
  const hl = mk(hitLinePos);
  const ml = mk(missLinePos);
  const hp = mk(hitPtPos);
  const bp = mk(badPtPos);
  const hitLines = new THREE.LineSegments(hl.g, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthWrite: false }));
  const missLines = new THREE.LineSegments(ml.g, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.1, depthWrite: false }));
  const hitPts = new THREE.Points(hp.g, new THREE.PointsMaterial({ color: col, size: 0.2, sizeAttenuation: true, depthWrite: false }));
  const badPts = new THREE.Points(bp.g, new THREE.PointsMaterial({ color: pal.danger, size: 0.2, sizeAttenuation: true, depthWrite: false }));
  const object = new THREE.Group();
  for (const o of [missLines, hitLines, hitPts, badPts]) {
    o.frustumCulled = false;
    object.add(o);
  }
  hitPts.renderOrder = 3;
  badPts.renderOrder = 3;

  const hits = new Array(rays);
  for (let i = 0; i < rays; i++) hits[i] = { angle: 0, rel: 0, dist: null, x: 0, z: 0, id: null, bad: false };
  const hitsById = new Map();
  hits.hitsById = hitsById;
  const TAU = Math.PI * 2;

  function update(pose, circles, opts = {}) {
    const glare = opts.glare || null;
    const y = opts.y ?? DEFAULTS.lidarHeight;
    const rg = opts.range ?? range;
    const seed = (opts.seed ?? 1) | 0;
    const step = Math.floor((opts.t ?? 0) * 12);
    const fwd = pose.fwd || 0;
    const ox = pose.x + Math.cos(pose.heading) * fwd;
    const oz = pose.z + Math.sin(pose.heading) * fwd;
    hitsById.clear();
    let nh = 0;
    let nm = 0;
    let np = 0;
    let nb = 0;
    const nc = circles.length;
    for (let i = 0; i < rays; i++) {
      const rel = (i / rays) * TAU;
      const ang = pose.heading + rel;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      let best = -1;
      let bestId = null;
      for (let c = 0; c < nc; c++) {
        const ci = circles[c];
        const d = rayCircle(ox, oz, dx, dz, ci.x, ci.z, ci.r);
        if (d !== null && d <= rg && (best < 0 || d < best)) {
          best = d;
          bestId = ci.id ?? null;
        }
      }
      const h = hits[i];
      h.angle = ang;
      h.rel = rel;
      h.bad = false;
      if (glare && Math.abs(angleDiff(ang, glare.bearing)) < glare.halfWidth) {
        const u = hash01(seed + step, i, 7);
        if (u < glare.strength) {
          const u2 = hash01(seed + step, i, 13);
          const d = 0.8 + u2 * (rg - 0.8);
          h.dist = d;
          h.x = ox + dx * d;
          h.z = oz + dz * d;
          h.id = null;
          h.bad = true;
          best = d;
          bestId = null;
        }
      }
      if (!h.bad) {
        if (best >= 0) {
          h.dist = best;
          h.x = ox + dx * best;
          h.z = oz + dz * best;
          h.id = bestId;
          if (bestId !== null) hitsById.set(bestId, (hitsById.get(bestId) || 0) + 1);
        } else {
          h.dist = null;
          h.id = null;
          h.x = ox + dx * rg;
          h.z = oz + dz * rg;
        }
      }
      if (h.dist !== null) {
        if (h.bad) {
          badPtPos[nb++] = h.x; badPtPos[nb++] = y; badPtPos[nb++] = h.z;
        } else {
          hitPtPos[np++] = h.x; hitPtPos[np++] = y; hitPtPos[np++] = h.z;
        }
      }
      if (i % drawEvery === 0) {
        if (h.dist !== null) {
          hitLinePos[nh++] = ox; hitLinePos[nh++] = y; hitLinePos[nh++] = oz;
          hitLinePos[nh++] = h.x; hitLinePos[nh++] = y; hitLinePos[nh++] = h.z;
        } else {
          missLinePos[nm++] = ox; missLinePos[nm++] = y; missLinePos[nm++] = oz;
          missLinePos[nm++] = h.x; missLinePos[nm++] = y; missLinePos[nm++] = h.z;
        }
      }
    }
    hl.g.setDrawRange(0, nh / 3); hl.a.needsUpdate = true;
    ml.g.setDrawRange(0, nm / 3); ml.a.needsUpdate = true;
    hp.g.setDrawRange(0, np / 3); hp.a.needsUpdate = true;
    bp.g.setDrawRange(0, nb / 3); bp.a.needsUpdate = true;
    return hits;
  }

  return {
    object,
    update,
    setVisible(b) { object.visible = b; },
    setColor(c) { hitLines.material.color.set(c); missLines.material.color.set(c); hitPts.material.color.set(c); },
    dispose() { object.removeFromParent(); disposeObject(object); },
  };
}

// ---------------------------------------------------------------- FOV frustum

export function makeFov({ hFov = (60 * Math.PI) / 180, range = 4, color, opacity = 0.15, axis = '+x' } = {}) {
  const c = color ?? palette().depth;
  const hh = range * Math.tan(hFov / 2);
  const vh = hh * 0.6;
  const v = [
    0, 0, 0,
    range, vh, -hh,
    range, vh, hh,
    range, -vh, hh,
    range, -vh, -hh,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1, 1, 3, 2, 1, 4, 3]);
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(c), transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  const edgeIdx = [0, 1, 0, 2, 0, 3, 0, 4, 1, 2, 2, 3, 3, 4, 4, 1];
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  eg.setIndex(edgeIdx);
  const emat = new THREE.LineBasicMaterial({ color: new THREE.Color(c), transparent: true, opacity: Math.min(1, opacity * 4), depthWrite: false });
  const edges = new THREE.LineSegments(eg, emat);
  const object = new THREE.Group();
  object.add(mesh, edges);
  if (axis === '-z') object.rotation.y = Math.PI / 2; // +x -> -z
  return {
    object,
    setVisible(b) { object.visible = b; },
    setColor(col) { mat.color.set(col); emat.color.set(col); },
    dispose() { object.removeFromParent(); disposeObject(object); },
  };
}

// ---------------------------------------------------------------- pulses and waves

export function makePulse({ color, maxR = 1.5, period = 1.2 } = {}) {
  const c = color ?? palette().lime;
  const object = new THREE.Group();
  const geo = new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2);
  const rings = [0, 1].map(() => {
    const m = basicMat(c, 0.8, { depthWrite: false });
    m.transparent = true;
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.y = 0.04;
    object.add(mesh);
    return mesh;
  });
  function update(t) {
    for (let i = 0; i < rings.length; i++) {
      const k = (((t / period) + i * 0.5) % 1 + 1) % 1;
      rings[i].scale.setScalar(Math.max(k * maxR, 1e-3));
      rings[i].material.opacity = (1 - k) * 0.85;
    }
  }
  update(0);
  return {
    object, update,
    setColor(col) { for (const r of rings) r.material.color.set(col); },
    dispose() { object.removeFromParent(); disposeObject(object); },
  };
}

export function makeWifiWaves({ color, period = 1.5 } = {}) {
  const c = color ?? palette().uwb;
  const object = new THREE.Group();
  const geo = new THREE.RingGeometry(0.9, 1, 24, 1, -0.9, 1.8).rotateX(-Math.PI / 2);
  const arcs = [0, 1, 2].map(() => {
    const m = basicMat(c, 0.9, { depthWrite: false });
    m.transparent = true;
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.y = 0.04;
    object.add(mesh);
    return mesh;
  });
  function update(t) {
    for (let i = 0; i < arcs.length; i++) {
      const k = (((t / period) + i / 3) % 1 + 1) % 1;
      arcs[i].scale.setScalar(0.3 + k * 1.2);
      arcs[i].material.opacity = (1 - k) * 0.9;
    }
  }
  update(0);
  return {
    object, update,
    setColor(col) { for (const a of arcs) a.material.color.set(col); },
    dispose() { object.removeFromParent(); disposeObject(object); },
  };
}

// ---------------------------------------------------------------- arrow, range circle

export function makeArrow3D(from, to, { color, head = 0.3 } = {}) {
  const c = color ?? palette().danger;
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(c) });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8), mat);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1, 12), mat);
  const object = new THREE.Group();
  object.add(shaft, cone);
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const q = new THREE.Quaternion();
  function set(a, b) {
    dir.set(b.x - a.x, b.y - a.y, b.z - a.z);
    const L = dir.length();
    object.position.set(a.x, a.y, a.z);
    if (L < 1e-6) { object.visible = false; return; }
    object.visible = true;
    dir.divideScalar(L);
    q.setFromUnitVectors(up, dir);
    object.quaternion.copy(q);
    const h = Math.min(head, L * 0.8);
    const sl = Math.max(L - h, 1e-4);
    const r = Math.max(head * 0.09, 0.015);
    shaft.scale.set(r, sl, r);
    shaft.position.y = sl / 2;
    cone.scale.set(h * 0.8, h, h * 0.8);
    cone.position.y = sl + h / 2;
  }
  set(from, to);
  return {
    object, set,
    setColor(col) { mat.color.set(col); },
    dispose() { object.removeFromParent(); disposeObject(object); },
  };
}

export function makeRangeCircle(x, z, { color } = {}) {
  const ring = makeGroundRing(x, z, 1, { color: color ?? palette().uwb, width: 0.08, opacity: 0.9 });
  return {
    object: ring.object,
    setRadius: ring.setRadius,
    setPosition: ring.setPosition,
    setColor: ring.setColor,
    setVisible: ring.setVisible,
    dispose: ring.dispose,
  };
}

// ---------------------------------------------------------------- detection frame (CSS2D bracket)

const TONE_VAR = {
  default: ['--ink', '#10231a'], ok: ['--lidar', '#5aa83a'], warn: ['--warn', '#c98a12'], danger: ['--danger', '#c84b31'],
  info: ['--front', '#138a8a'], muted: ['--muted', '#5b6b61'],
};

export function makeDetectionFrame(world, target, text, tone = 'default') {
  const el = document.createElement('div');
  el.className = 'frame2d';
  el.style.cssText = 'position:absolute;width:64px;height:64px;pointer-events:none;';
  const corners = [];
  const defs = [
    ['top', 'left'], ['top', 'right'], ['bottom', 'left'], ['bottom', 'right'],
  ];
  for (const [v, h] of defs) {
    const d = document.createElement('div');
    d.style.cssText = `position:absolute;${v}:0;${h}:0;width:16px;height:16px;border:0 solid;` +
      `border-${v}-width:3px;border-${h}-width:3px;border-radius:2px;`;
    el.appendChild(d);
    corners.push(d);
  }
  const txt = document.createElement('div');
  txt.style.cssText = 'position:absolute;left:50%;top:-6px;transform:translate(-50%,-100%);white-space:nowrap;' +
    'background:var(--surface,#fff);color:var(--ink,#10231a);border:1px solid;border-radius:999px;' +
    'padding:1px 9px;font:600 13px/1.5 "Noto Sans Thai",system-ui,sans-serif;';
  txt.textContent = text;
  el.appendChild(txt);
  const obj = new CSS2DObject(el);
  obj.position.set(0, 0.9, 0);
  target.add(obj);
  function setTone(t) {
    const [v, fb] = TONE_VAR[t] || TONE_VAR.default;
    const col = `var(${v},${fb})`;
    for (const c of corners) c.style.borderColor = col;
    txt.style.borderColor = col;
  }
  setTone(tone);
  return {
    obj, el,
    setText(s) { txt.textContent = s; },
    setTone,
    setVisible(b) { obj.visible = b; el.style.display = b ? '' : 'none'; },
    setOffset(x, y, z) { obj.position.set(x, y, z); },
    remove() { obj.removeFromParent(); el.remove(); },
  };
}

// ---------------------------------------------------------------- sprites

function spriteTexture(kind) {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const h = S / 2;
  if (kind === 'sun') {
    const grad = g.createRadialGradient(h, h, 4, h, h, h);
    grad.addColorStop(0, 'rgba(255,240,170,1)');
    grad.addColorStop(0.35, 'rgba(255,210,90,0.95)');
    grad.addColorStop(1, 'rgba(255,190,60,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(255,214,102,0.9)';
    g.lineWidth = 4;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.moveTo(h + Math.cos(a) * 30, h + Math.sin(a) * 30);
      g.lineTo(h + Math.cos(a) * 54, h + Math.sin(a) * 54);
      g.stroke();
    }
    g.fillStyle = '#ffe58a';
    g.beginPath();
    g.arc(h, h, 24, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'flare') {
    const grad = g.createRadialGradient(h, h, 0, h, h, h);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.2, 'rgba(255,244,200,0.8)');
    grad.addColorStop(1, 'rgba(255,230,150,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
  } else if (kind === 'spark') {
    g.fillStyle = '#ffffff';
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 === 0 ? 56 : 10;
      g.lineTo(h + Math.cos(a) * r, h + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  } else {
    // alert: rounded warning triangle with "!"
    g.fillStyle = '#c84b31';
    g.strokeStyle = '#ffffff';
    g.lineWidth = 6;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(h, 10);
    g.lineTo(S - 10, S - 16);
    g.lineTo(10, S - 16);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#ffffff';
    g.fillRect(h - 5, 44, 10, 36);
    g.beginPath();
    g.arc(h, 94, 6, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeSprite(kind = 'spark', { size = 1 } = {}) {
  const tex = spriteTexture(kind);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(size, size, 1);
  sprite.renderOrder = 5;
  return {
    object: sprite,
    setSize(s) { sprite.scale.set(s, s, 1); },
    setOpacity(a) { mat.opacity = a; },
    dispose() { sprite.removeFromParent(); tex.dispose(); mat.dispose(); },
  };
}

// ---------------------------------------------------------------- grass patch

export function makeGrassPatch(x0, z0, x1, z1, { density = 6, height = 0.45 } = {}) {
  const w = 0.035;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    -w, 0, 0, w, 0, 0, 0.02, 1, 0,
    0, 0, -w, 0, 0, w, 0, 1, 0.02,
  ], 3));
  g.computeVertexNormals();
  const xa = Math.min(x0, x1);
  const xb = Math.max(x0, x1);
  const za = Math.min(z0, z1);
  const zb = Math.max(z0, z1);
  const count = Math.max(1, Math.min(Math.floor((xb - xa) * (zb - za) * density), 5500));
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(g, mat, count);
  const rng = rng32(7);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pv = new THREE.Vector3();
  const sv = new THREE.Vector3();
  const base = new THREE.Color(palette().grass);
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    pv.set(xa + rng() * (xb - xa), 0, za + rng() * (zb - za));
    e.set((rng() - 0.5) * 0.3, rng() * Math.PI, (rng() - 0.5) * 0.3);
    q.setFromEuler(e);
    const hs = height * (0.65 + rng() * 0.7);
    sv.set(1, hs, 1);
    m4.compose(pv, q, sv);
    mesh.setMatrixAt(i, m4);
    col.setHSL(hsl.h + (rng() - 0.5) * 0.04, hsl.s, Math.min(0.75, hsl.l * (0.8 + rng() * 0.5)));
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  const object = new THREE.Group();
  object.add(mesh);
  return {
    object, count,
    setVisible(b) { object.visible = b; },
    dispose() { object.removeFromParent(); mesh.dispose(); disposeObject(object); },
  };
}

// ---------------------------------------------------------------- actors (primitive groups, facing +x, origin on the ground)

function lam(color) {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.85, metalness: 0 });
}

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function cyl(rt, rb, h, seg, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function finishActor(group) {
  group.object = group;
  group.dispose = () => { group.removeFromParent(); disposeObject(group); };
  return group;
}

export function makePerson() {
  const g = new THREE.Group();
  const skin = lam('#e0ac82');
  const shirt = lam('#d4742c');
  const pants = lam('#3b4f6b');
  const hair = lam('#2a1d14');
  const legL = new THREE.Group();
  const legR = new THREE.Group();
  legL.position.set(0, 0.8, -0.1);
  legR.position.set(0, 0.8, 0.1);
  legL.add(box(0.14, 0.8, 0.14, pants, 0, -0.4, 0));
  legR.add(box(0.14, 0.8, 0.14, pants, 0, -0.4, 0));
  const armL = new THREE.Group();
  const armR = new THREE.Group();
  armL.position.set(0, 1.4, -0.26);
  armR.position.set(0, 1.4, 0.26);
  armL.add(box(0.1, 0.6, 0.1, skin, 0, -0.28, 0));
  armR.add(box(0.1, 0.6, 0.1, skin, 0, -0.28, 0));
  g.add(legL, legR, armL, armR);
  g.add(box(0.24, 0.62, 0.42, shirt, 0, 1.11, 0));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), skin);
  head.position.set(0, 1.55, 0);
  head.castShadow = true;
  g.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), hair);
  cap.position.set(0, 1.56, 0);
  g.add(cap);
  g.userData.height = 1.7;
  g.setWalk = (phase, amount = 1) => {
    const a = Math.sin(phase * Math.PI * 2) * 0.6 * amount;
    legL.rotation.z = a;
    legR.rotation.z = -a;
    armL.rotation.z = -a * 0.8;
    armR.rotation.z = a * 0.8;
  };
  return finishActor(g);
}

export function makeDog() {
  const g = new THREE.Group();
  const fur = lam('#a9712f');
  const dark = lam('#3b2a1a');
  g.add(box(0.55, 0.24, 0.22, fur, 0, 0.4, 0));
  g.add(box(0.2, 0.19, 0.17, fur, 0.36, 0.52, 0));
  g.add(box(0.1, 0.08, 0.1, dark, 0.49, 0.49, 0));
  g.add(box(0.05, 0.1, 0.05, dark, 0.34, 0.65, -0.07));
  g.add(box(0.05, 0.1, 0.05, dark, 0.34, 0.65, 0.07));
  const tail = box(0.22, 0.04, 0.04, fur, -0.38, 0.5, 0);
  tail.rotation.z = 0.7;
  g.add(tail);
  const legs = [];
  for (const [x, z] of [[0.2, -0.08], [0.2, 0.08], [-0.2, -0.08], [-0.2, 0.08]]) {
    const leg = new THREE.Group();
    leg.position.set(x, 0.3, z);
    leg.add(box(0.07, 0.3, 0.07, fur, 0, -0.15, 0));
    g.add(leg);
    legs.push(leg);
  }
  g.userData.height = 0.7;
  g.setWalk = (phase, amount = 1) => {
    const a = Math.sin(phase * Math.PI * 2) * 0.7 * amount;
    legs[0].rotation.z = a; legs[3].rotation.z = a;
    legs[1].rotation.z = -a; legs[2].rotation.z = -a;
  };
  return finishActor(g);
}

export function makeBucket() {
  const g = new THREE.Group();
  const body = cyl(0.24, 0.19, 0.4, 14, lam('#2f7fd1'), 0, 0.2, 0);
  g.add(body);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.015, 6, 14).rotateX(Math.PI / 2), lam('#235f9e'));
  rim.position.y = 0.4;
  g.add(rim);
  g.userData.height = 0.4;
  return finishActor(g);
}

export function makeStump() {
  const g = new THREE.Group();
  const wood = lam(palette().trunk);
  const top = lam('#c9a77c');
  g.add(cyl(0.11, 0.13, 0.25, 10, wood, 0, 0.125, 0));
  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.11, 10).rotateX(-Math.PI / 2), top);
  cap.position.y = 0.252;
  g.add(cap);
  for (let i = 0; i < 3; i++) {
    const r = box(0.14, 0.07, 0.04, wood, 0.12, 0.03, 0);
    const pivot = new THREE.Group();
    pivot.rotation.y = (i / 3) * Math.PI * 2 + 0.4;
    pivot.add(r);
    g.add(pivot);
  }
  g.userData.height = 0.25;
  return finishActor(g);
}

export function makeBranch() {
  const g = new THREE.Group();
  const wood = lam('#6b4a2f');
  const main = cyl(0.035, 0.05, 1.4, 6, wood, 0, 0.07, 0);
  main.rotation.z = Math.PI / 2;
  g.add(main);
  const t1 = cyl(0.015, 0.025, 0.4, 5, wood, 0.25, 0.1, 0.15);
  t1.rotation.set(Math.PI / 2.4, 0, Math.PI / 2.2);
  g.add(t1);
  const t2 = cyl(0.012, 0.022, 0.35, 5, wood, -0.3, 0.1, -0.14);
  t2.rotation.set(-Math.PI / 2.4, 0, Math.PI / 2.3);
  g.add(t2);
  g.userData.height = 0.14;
  return finishActor(g);
}

export function makeWheelbarrow() {
  // bounding box about 0.8 (x) x 0.7 (y) x 0.6 (z)
  const g = new THREE.Group();
  const tray = lam('#c84b31');
  const steel = lam('#4b5550');
  g.add(box(0.7, 0.3, 0.6, tray, 0.0, 0.5, 0));
  g.add(box(0.5, 0.05, 0.4, lam('#8d3a28'), 0, 0.64, 0));
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.07, 14).rotateX(Math.PI / 2), lam('#222a26'));
  wheel.position.set(0.3, 0.16, 0);
  wheel.castShadow = true;
  g.add(wheel);
  g.add(box(0.05, 0.3, 0.05, steel, -0.25, 0.15, -0.22));
  g.add(box(0.05, 0.3, 0.05, steel, -0.25, 0.15, 0.22));
  g.add(box(0.6, 0.04, 0.04, steel, -0.5, 0.42, -0.22));
  g.add(box(0.6, 0.04, 0.04, steel, -0.5, 0.42, 0.22));
  g.userData.height = 0.7;
  return finishActor(g);
}
