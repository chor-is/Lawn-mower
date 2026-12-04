// geom.js (T1B) - pure 2D geometry helpers. No DOM, no three.js: runs in Node too.
// Frame: x right, z down (top view). Heading h: direction (cos h, sin h) in (x, z).
//
// NOTE: extra exports beyond ARCHITECTURE 6.2: hash01, rng32 (tiny deterministic RNG helpers shared with
// orchard-data.js / fx.js so that T1B does not depend on anim.js).

export function dist(ax, az, bx, bz) {
  return Math.hypot(bx - ax, bz - az);
}

export function headingToRotY(h) {
  return -h;
}

export function angleDiff(a, b) {
  let d = (a - b) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

// Ray (unit direction) vs circle. Returns distance >= 0 to the first hit or null.
// If the origin is inside the circle the exit point is NOT reported (returns null) - LiDAR sits outside trunks.
export function rayCircle(ox, oz, dx, dz, cx, cz, r) {
  const fx = ox - cx;
  const fz = oz - cz;
  const b = fx * dx + fz * dz;
  const c = fx * fx + fz * fz - r * r;
  if (c > 0 && b > 0) return null; // outside and pointing away
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : null;
}

export function circleCircle(x1, z1, r1, x2, z2, r2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const d = Math.hypot(dx, dz);
  if (d < 1e-12) return [];
  if (d > r1 + r2 + 1e-12 || d < Math.abs(r1 - r2) - 1e-12) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h2 = r1 * r1 - a * a;
  const h = h2 > 0 ? Math.sqrt(h2) : 0;
  const mx = x1 + (a * dx) / d;
  const mz = z1 + (a * dz) / d;
  if (h < 1e-9) return [{ x: mx, z: mz }];
  const ox = (-dz * h) / d;
  const oz = (dx * h) / d;
  return [
    { x: mx + ox, z: mz + oz },
    { x: mx - ox, z: mz - oz },
  ];
}

// Gauss-Newton position fix from ranges to anchors. Returns { x, z, residual /* RMS m */ }.
export function trilaterate(anchors, ranges, init) {
  const n = anchors.length;
  let x;
  let z;
  if (init) {
    x = init.x;
    z = init.z;
  } else {
    x = 0;
    z = 0;
    for (let i = 0; i < n; i++) {
      x += anchors[i].x;
      z += anchors[i].z;
    }
    x /= n;
    z /= n;
  }
  for (let it = 0; it < 20; it++) {
    let a11 = 0;
    let a12 = 0;
    let a22 = 0;
    let g1 = 0;
    let g2 = 0;
    for (let i = 0; i < n; i++) {
      let dx = x - anchors[i].x;
      let dz = z - anchors[i].z;
      let d = Math.hypot(dx, dz);
      if (d < 1e-9) {
        dx = 1e-9;
        dz = 0;
        d = 1e-9;
      }
      const jx = dx / d;
      const jz = dz / d;
      const res = d - ranges[i];
      a11 += jx * jx;
      a12 += jx * jz;
      a22 += jz * jz;
      g1 += jx * res;
      g2 += jz * res;
    }
    // Levenberg-style damping keeps collinear anchors from blowing up
    const lam = 1e-9;
    a11 += lam;
    a22 += lam;
    const det = a11 * a22 - a12 * a12;
    if (Math.abs(det) < 1e-12) break;
    const sx = (a22 * g1 - a12 * g2) / det;
    const sz = (-a12 * g1 + a11 * g2) / det;
    x -= sx;
    z -= sz;
    if (Math.abs(sx) + Math.abs(sz) < 1e-10) break;
  }
  let ss = 0;
  for (let i = 0; i < n; i++) {
    const e = Math.hypot(x - anchors[i].x, z - anchors[i].z) - ranges[i];
    ss += e * e;
  }
  return { x, z, residual: Math.sqrt(ss / n) };
}

const EPS = 1e-9;

// Interval [x0, x1] of the horizontal line at z blocked by the obstacle, or null.
// Touching (|dz| == r, or z on a rect edge) counts as NOT blocked.
export function obstacleIntervalAtZ(ob, z) {
  if (ob.shape === 'circle') {
    const dz = Math.abs(z - ob.z);
    if (dz >= ob.r - EPS) return null;
    const hx = Math.sqrt(ob.r * ob.r - dz * dz);
    return [ob.x - hx, ob.x + hx];
  }
  if (z <= ob.z0 + EPS || z >= ob.z1 - EPS) return null;
  return [ob.x0, ob.x1];
}

// Strict interior test.
export function pointInObstacle(ob, x, z) {
  if (ob.shape === 'circle') {
    return Math.hypot(x - ob.x, z - ob.z) < ob.r - EPS;
  }
  return x > ob.x0 + EPS && x < ob.x1 - EPS && z > ob.z0 + EPS && z < ob.z1 - EPS;
}

export function polylineLength(pts) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return s;
}

// Arc-length sampler. at(s) clamps s to [0, length]; heading comes from the current segment
// (the last segment's heading is used at s = length; the first segment's for a single point).
export function makeSampler(pts) {
  const n = pts.length;
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    cum[i] = cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  }
  const length = n ? cum[n - 1] : 0;
  // heading of each segment i (from pts[i] to pts[i+1]); zero-length segments inherit the previous heading
  const segH = new Float64Array(Math.max(n - 1, 1));
  let last = 0;
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const dz = pts[i + 1].z - pts[i].z;
    if (Math.abs(dx) > 1e-12 || Math.abs(dz) > 1e-12) last = Math.atan2(dz, dx);
    segH[i] = last;
  }
  // zero-length leading segments take the first real heading
  let firstReal = 0;
  for (let i = 0; i < n - 1; i++) {
    if (cum[i + 1] - cum[i] > 1e-12) {
      firstReal = segH[i];
      break;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    if (cum[i + 1] - cum[i] > 1e-12) break;
    segH[i] = firstReal;
  }
  let cursor = 0;
  // at(s, out?) - pass a reusable `out` object to avoid per-frame allocation
  function at(s, out) {
    out = out || { x: 0, z: 0, heading: 0, i: 0, kind: undefined };
    if (n === 0) {
      out.x = 0; out.z = 0; out.heading = 0; out.i = 0; out.kind = undefined;
      return out;
    }
    if (n === 1) {
      out.x = pts[0].x; out.z = pts[0].z; out.heading = 0; out.i = 0; out.kind = pts[0].kind;
      return out;
    }
    s = s < 0 ? 0 : s > length ? length : s;
    // cursor walk (callers usually move monotonically); fall back to binary search on big jumps
    if (s < cum[cursor] || s > cum[Math.min(cursor + 1, n - 1)]) {
      let lo = 0;
      let hi = n - 2;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (cum[mid] <= s) lo = mid;
        else hi = mid - 1;
      }
      cursor = lo;
    }
    let i = cursor;
    // skip zero-length segments forward when exactly on a boundary
    while (i < n - 2 && cum[i + 1] <= s && cum[i + 1] - cum[i] < 1e-12) i++;
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = cum[i + 1] - cum[i];
    const k = segLen > 1e-12 ? (s - cum[i]) / segLen : 0;
    out.x = a.x + (b.x - a.x) * k;
    out.z = a.z + (b.z - a.z) * k;
    out.heading = segH[i];
    out.i = i;
    out.kind = k < 0.5 ? a.kind : b.kind;
    return out;
  }
  return { length, at };
}

// Four corners (CCW as seen in top view with z down is clockwise on screen; order: front-left, front-right, rear-right, rear-left
// in the mower frame, i.e. -z = left). Returned as world {x,z}.
export function footprint(x, z, h, len = 0.9, wid = 0.65) {
  const c = Math.cos(h);
  const s = Math.sin(h);
  const hl = len / 2;
  const hw = wid / 2;
  // local (fx forward, fz right) -> world: forward = (c, s), right = (-s, c)
  const pt = (fx, fz) => ({ x: x + fx * c - fz * s, z: z + fx * s + fz * c });
  return [pt(hl, -hw), pt(hl, hw), pt(-hl, hw), pt(-hl, -hw)];
}

// ---- tiny deterministic RNG helpers (shared by T1B files) ----
export function rng32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stateless hash of three integers -> [0,1)
export function hash01(a, b = 0, c = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
