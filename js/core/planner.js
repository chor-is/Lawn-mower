// planner.js (T1B) - deterministic zigzag (boustrophedon) coverage planner. Contract: ARCHITECTURE 6.5.
// Pure module (no DOM, no three.js).
//
// NOTE (interpretations):
//  - Row z centers come from the nominal grid (fieldOffset + S/2 + r*S); rings are at MEASURED tree positions.
//  - A pass that yields no intervals is skipped and does not flip the serpentine direction.
//  - `passes` counts passes that produced at least one interval.
//  - plan.ret starts at the last mow point (duplicate of mow[last]); plan.all drops duplicates at the joins.
//  - If a gap is caused by overlapping obstacles, the detour is built around the widest obstacle covering the gap;
//    gap end points are always the free-interval ends, so the path stays continuous.

import { DEFAULTS, confirmedTrees, zonesWorld, laneBands } from './orchard-data.js';
import { obstacleIntervalAtZ, pointInObstacle, polylineLength } from './geom.js';

export function inflateObstacles(map, halfWidth = DEFAULTS.mowerHalfWidth) {
  const obs = [];
  const R = map.ringRadius + halfWidth;
  for (const t of confirmedTrees(map)) {
    obs.push({ shape: 'circle', x: t.x, z: t.z, r: R, src: 'ring', id: t.detId });
  }
  for (const z of zonesWorld(map)) {
    if (z.shape === 'rect') {
      obs.push({
        shape: 'rect', x0: z.x0 - halfWidth, z0: z.z0 - halfWidth, x1: z.x1 + halfWidth, z1: z.z1 + halfWidth,
        src: 'zone', id: z.id,
      });
    } else {
      obs.push({ shape: 'circle', x: z.x, z: z.z, r: z.r + halfWidth, src: 'zone', id: z.id });
    }
  }
  return obs;
}

const MIN_PIECE = 0.2;

// Free x intervals of a pass at height z, in increasing x.
function freeIntervals(obstacles, z, xLo, xHi) {
  let free = [[xLo, xHi]];
  for (const ob of obstacles) {
    const iv = obstacleIntervalAtZ(ob, z);
    if (!iv) continue;
    const next = [];
    for (const [a, b] of free) {
      if (iv[1] <= a || iv[0] >= b) {
        next.push([a, b]);
        continue;
      }
      if (iv[0] > a) next.push([a, iv[0]]);
      if (iv[1] < b) next.push([iv[1], b]);
    }
    free = next;
  }
  return free.filter(([a, b]) => b - a >= MIN_PIECE);
}

function inBand(p, band) {
  return p.z >= band.lo - 0.01 && p.z <= band.hi + 0.01;
}

function blocked(obstacles, p, skip) {
  for (const ob of obstacles) {
    if (ob === skip) continue;
    if (pointInObstacle(ob, p.x, p.z)) return true;
  }
  return false;
}

// Detour points (exclusive of the gap end points) going around obstacle `ob` on the given side.
// side: 'low' (smaller z) or 'high'. dir: +1 travelling +x, -1 travelling -x.
function detourPoints(ob, z, side, dir, arcSegments) {
  if (ob.shape === 'circle') {
    const Rd = ob.r + 0.05;
    const dz = z - ob.z;
    const hx = Math.sqrt(Math.max(ob.r * ob.r - dz * dz, 0));
    // angles (atan2(dz, dx)) of entry (left, x = cx - hx) and exit (right, x = cx + hx) when travelling +x
    let ta = Math.atan2(dz, -hx);
    let tb = Math.atan2(dz, hx);
    if (side === 'low') {
      if (ta > 0) ta -= 2 * Math.PI; // via -pi/2 (low z)
    } else if (ta < 0) {
      ta += 2 * Math.PI; // keep in [pi/2, pi]
    }
    // low: ta in [-pi, -pi/2] -> tb in [-pi/2, 0] increasing. high: ta in [pi/2, pi] -> tb in [0, pi/2] decreasing.
    const pts = [];
    const n = Math.max(2, Math.round((arcSegments * Math.abs(tb - ta)) / Math.PI));
    for (let i = 0; i <= n; i++) {
      const a = ta + ((tb - ta) * i) / n;
      pts.push({ x: ob.x + Rd * Math.cos(a), z: ob.z + Rd * Math.sin(a), kind: 'detour' });
    }
    if (dir < 0) pts.reverse();
    return pts;
  }
  const zd = side === 'low' ? ob.z0 - 0.05 : ob.z1 + 0.05;
  const xa = ob.x0;
  const xb = ob.x1;
  const pts = [
    { x: xa, z, kind: 'detour' },
    { x: xa, z: zd, kind: 'detour' },
    { x: xb, z: zd, kind: 'detour' },
    { x: xb, z, kind: 'detour' },
  ];
  if (dir < 0) pts.reverse();
  return pts;
}

export function planCoverage(map, opts = {}) {
  const step = opts.step ?? DEFAULTS.demoStep;
  const hw = opts.halfWidth ?? DEFAULTS.mowerHalfWidth;
  const arcSegments = opts.arcSegments ?? 12;
  const f = map.field;
  const obstacles = inflateObstacles(map, hw);
  const bands = laneBands(map, hw);
  // Rings sit at the MEASURED trunk positions (about +-0.15 m off the nominal row z), so shrink each band so that
  // edge passes clear those rings instead of clipping them by a few cm and getting a tiny detour.
  for (const b of bands) {
    for (const ob of obstacles) {
      if (ob.src !== 'ring') continue;
      if (ob.z < b.lo && ob.z + ob.r > b.lo) b.lo = ob.z + ob.r + 1e-6;
      if (ob.z > b.hi && ob.z - ob.r < b.hi) b.hi = ob.z - ob.r - 1e-6;
    }
    b.center = (b.lo + b.hi) / 2;
  }
  const bandsOk = bands.filter((b) => b.hi >= b.lo);
  const xLo = f.xMin + hw;
  const xHi = f.xMax - hw;

  const mow = [];
  const uncovered = [];
  let mowArea = 0;
  let passCount = 0;
  let dir = 1;

  const push = (p, kind, band, pass) => {
    const q = mow[mow.length - 1];
    if (q && Math.abs(q.x - p.x) < 1e-9 && Math.abs(q.z - p.z) < 1e-9) return; // skip zero-length steps
    mow.push({ x: p.x, z: p.z, kind, band, pass });
  };

  for (const band of bandsOk) {
    const n = Math.max(1, Math.ceil((band.hi - band.lo) / step) + 1);
    const span = band.hi - band.lo;
    for (let k = 0; k < n; k++) {
      const z = span < 0.01 ? (band.lo + band.hi) / 2 : band.lo + (span * k) / (n - 1);
      let ivs = freeIntervals(obstacles, z, xLo, xHi);
      if (!ivs.length) continue;
      if (dir < 0) ivs = ivs.slice().reverse().map(([a, b]) => [b, a]); // travel order: from -> to
      else ivs = ivs.map(([a, b]) => [a, b]);
      const passIdx = passCount;
      passCount++;

      // turn from previous pass end
      if (mow.length) {
        const prev = mow[mow.length - 1];
        const start = { x: ivs[0][0], z };
        if (Math.abs(prev.z - start.z) > 1e-9 && Math.abs(prev.x - start.x) > 1e-9) {
          push({ x: prev.x, z: start.z }, 'turn', band.index, passIdx);
        }
        push(start, 'mow', band.index, passIdx);
      } else {
        push({ x: ivs[0][0], z }, 'mow', band.index, passIdx);
      }

      let ended = false;
      for (let i = 0; i < ivs.length && !ended; i++) {
        const [from, to] = ivs[i];
        push({ x: to, z }, 'mow', band.index, passIdx);
        mowArea += Math.abs(to - from) * step;
        if (i === ivs.length - 1) break;
        // gap to the next interval
        const next = ivs[i + 1];
        const gA = to;
        const gB = next[0];
        const gLo = Math.min(gA, gB);
        const gHi = Math.max(gA, gB);
        // causing obstacle: widest interval overlapping the gap
        let cause = null;
        let best = -1;
        for (const ob of obstacles) {
          const iv = obstacleIntervalAtZ(ob, z);
          if (!iv) continue;
          const ov = Math.min(iv[1], gHi) - Math.max(iv[0], gLo);
          if (ov > 1e-9 && iv[1] - iv[0] > best) {
            best = iv[1] - iv[0];
            cause = ob;
          }
        }
        let route = null;
        if (cause) {
          const cz = cause.shape === 'circle' ? cause.z : (cause.z0 + cause.z1) / 2;
          let sides;
          if (cause.shape === 'circle') {
            sides = z <= cz ? ['low', 'high'] : ['high', 'low'];
          } else {
            sides = z - cause.z0 < cause.z1 - z ? ['low', 'high'] : ['high', 'low'];
          }
          for (const side of sides) {
            const pts = detourPoints(cause, z, side, dir, arcSegments);
            let ok = true;
            for (const p of pts) {
              if (!inBand(p, band) || blocked(obstacles, p, cause)) {
                ok = false;
                break;
              }
            }
            if (ok) {
              route = pts;
              break;
            }
          }
        }
        if (!route) {
          // cannot connect: end this pass here, report the rest as uncovered
          for (let j = i + 1; j < ivs.length; j++) {
            const [a, b] = ivs[j];
            uncovered.push({ z, x0: Math.min(a, b), x1: Math.max(a, b) });
          }
          ended = true;
          break;
        }
        for (const p of route) push(p, 'detour', band.index, passIdx);
        // enter the next interval at its start point
        push({ x: gB, z }, 'mow', band.index, passIdx);
      }
      dir = -dir;
    }
  }

  const origin = { x: map.checkpoint.x, z: map.checkpoint.z };
  const entry = [origin];
  if (mow.length) entry.push({ x: mow[0].x, z: mow[0].z });

  const ret = [];
  if (mow.length) {
    const P = mow[mow.length - 1];
    const xRoad = P.x > (f.xMin + f.xMax) / 2 ? f.xMax + DEFAULTS.roadOffset : f.xMin - DEFAULTS.roadOffset;
    const zN = f.zMin - DEFAULTS.roadOffset;
    const xW = f.xMin - DEFAULTS.roadOffset;
    const raw = [{ x: P.x, z: P.z }, { x: xRoad, z: P.z }, { x: xRoad, z: zN }, { x: xW, z: zN }, origin];
    for (const p of raw) {
      const q = ret[ret.length - 1];
      if (!q || Math.abs(p.x - q.x) > 1e-9 || Math.abs(p.z - q.z) > 1e-9) ret.push({ x: p.x, z: p.z });
    }
  } else {
    ret.push(origin);
  }

  const all = [];
  entry.forEach((p) => all.push({ x: p.x, z: p.z, kind: 'entry' }));
  for (let i = 1; i < mow.length; i++) all.push({ x: mow[i].x, z: mow[i].z, kind: mow[i].kind });
  for (let i = 1; i < ret.length; i++) all.push({ x: ret[i].x, z: ret[i].z, kind: 'return' });

  const lengths = { entry: polylineLength(entry), mow: polylineLength(mow), ret: polylineLength(ret) };
  lengths.total = lengths.entry + lengths.mow + lengths.ret;

  return {
    entry, mow, ret, all,
    bands: bandsOk.map((b) => ({ index: b.index, lo: b.lo, hi: b.hi })),
    obstacles, uncovered,
    passes: passCount,
    mowArea,
    lengths,
  };
}
