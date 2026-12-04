// boustrophedon.js (T3): 2D clip, variants 'basic' (14 s) and 'detour' (10 s). Options: { variant, map }.
// 'basic' draws one lane between two tree rows at the REAL step (0.35 m) with 40 cm swaths; 'detour' replays the real planner
// output (planCoverage, demo step) around the first zone that forces a detour, so it follows the user's map.

import { text, circle, line, rect, mower2d, tree2d, arrow, fitBounds, withAlpha } from './draw2d.js';
import { DEFAULTS, generateMap, laneBands, zonesWorld } from '../core/orchard-data.js';
import { planCoverage } from '../core/planner.js';
import { seg } from '../core/anim.js';

const cumLen = (pts) => {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return c;
};

// point + heading at arc length s along pts ([[x,z]...]) with cumulative c
function at(pts, c, s) {
  const n = pts.length;
  s = Math.max(0, Math.min(c[n - 1], s));
  let i = 0;
  while (i < n - 2 && c[i + 1] < s) i++;
  const L = c[i + 1] - c[i] || 1;
  const k = (s - c[i]) / L;
  const dx = pts[i + 1][0] - pts[i][0];
  const dz = pts[i + 1][1] - pts[i][1];
  return { x: pts[i][0] + dx * k, z: pts[i][1] + dz * k, h: Math.atan2(dz, dx), i };
}

function basic(map) {
  const hw = DEFAULTS.mowerHalfWidth;
  const bands = laneBands(map, hw);
  const band = bands.find((b) => b.index === 1) || bands[Math.min(1, bands.length - 1)];
  const S = map.spacing;
  const rowTop = map.fieldOffset + S / 2 + (band.index - 1) * S;
  const rowBot = rowTop + S;
  const xc = map.fieldOffset + S / 2 + 2.5 * S;
  const win = { xMin: xc - 0.9 * S, xMax: xc + 0.9 * S, zMin: rowTop - 0.3 * S, zMax: rowBot + 0.3 * S };
  const treeX = [xc - S / 2, xc + S / 2];
  const n = Math.max(2, Math.ceil((band.hi - band.lo) / DEFAULTS.realStep) + 1);
  const zs = [];
  for (let k = 0; k < n; k++) zs.push(band.lo + ((band.hi - band.lo) * k) / (n - 1));
  const xa = win.xMin + 0.5;
  const xb = win.xMax - 0.5;
  const pts = [];
  zs.forEach((z, k) => {
    const fwd = k % 2 === 0;
    pts.push(fwd ? [xa, z] : [xb, z]);
    pts.push(fwd ? [xb, z] : [xa, z]);
  });
  const c = cumLen(pts);
  const total = c[c.length - 1];
  return {
    duration: 14,
    title: 'ตัดไปกลับทีละแถว (ซูมช่องเดียว)',
    aspect: 1.25,
    draw(ctx, t, w, h, col) {
      const top = 40;
      const bottom = 56;
      const hh = h - top - bottom;
      const tf = fitBounds(win, w, hh, 4);
      const head = t < 3 ? 'ช่องหนึ่งระหว่างสองแถวต้นไม้' : t < 10 ? 'วิ่งไปกลับทีละรอบ เหลื่อมกันเล็กน้อย' : 'ระยะวัดจากแถวต้นไม้';
      text(ctx, head, w / 2, 25, { size: 16, weight: 700, align: 'center', color: col.ink, maxWidth: w - 12 });

      ctx.save();
      ctx.translate(0, top);
      ctx.beginPath();
      ctx.rect(0, 0, w, hh);
      ctx.clip();
      rect(ctx, 0, 0, w, hh, { fill: withAlpha(col.grass, 0.18) });
      rect(ctx, tf.x(win.xMin), tf.y(band.lo), tf.len(win.xMax - win.xMin), tf.len(band.hi - band.lo), { fill: withAlpha(col.lime, 0.3) });
      for (const tz of [rowTop, rowBot]) {
        for (const tx of treeX) tree2d(ctx, tf.x(tx), tf.y(tz), Math.max(4, tf.len(0.25)), { state: 'tree', ringPx: tf.len(map.ringRadius) });
      }

      const s = total * seg(t, 3, 10);
      // swaths, one stroke per segment so overlaps between neighbouring passes show darker
      const bw = tf.len(DEFAULTS.bladeWidth);
      ctx.lineCap = 'butt';
      for (let i = 0; i < pts.length - 1; i++) {
        if (c[i] >= s) break;
        const e = Math.min(s, c[i + 1]);
        const p1 = at(pts, c, e);
        ctx.strokeStyle = withAlpha(col.mowed, 0.5);
        ctx.lineWidth = bw;
        ctx.beginPath();
        ctx.moveTo(tf.x(pts[i][0]), tf.y(pts[i][1]));
        ctx.lineTo(tf.x(p1.x), tf.y(p1.z));
        ctx.stroke();
      }
      // path centre line
      const drawn = [];
      for (let i = 0; i < pts.length; i++) {
        if (c[i] <= s) drawn.push([tf.x(pts[i][0]), tf.y(pts[i][1])]);
      }
      if (s > 0) {
        const p = at(pts, c, s);
        drawn.push([tf.x(p.x), tf.y(p.z)]);
      }
      line(ctx, drawn, { color: col.brand, width: 1 });
      if (t >= 3 && t < 10.2) {
        const p = at(pts, c, s);
        // a turn segment (vertical) is drawn with heading +90 degrees
        mower2d(ctx, tf.x(p.x), tf.y(p.z), p.h, tf.s, {});
      }

      if (t >= 10) {
        const a = Math.min(1, (t - 10) / 0.8);
        ctx.save();
        ctx.globalAlpha = a;
        const picks = [[0, -1.2], [Math.floor(n / 2), 0], [n - 1, 1.2]];
        for (const [k, dx] of picks) {
          arrow(ctx, tf.x(xc + dx), tf.y(rowTop), tf.x(xc + dx), tf.y(zs[k]), { color: col.brand, width: 1.8, head: 7, dash: [4, 3] });
        }
        text(ctx, 'จากแถวต้นไม้', tf.x(xc + 1.5), tf.y((rowTop + zs[0]) / 2), { size: 13, weight: 600, color: col.brand, bg: withAlpha(col.surface, 0.9), pad: 2 });
        ctx.restore();
      }
      ctx.restore();

      if (t >= 3) {
        const msg = t < 10
          ? 'ใบมีด 16 นิ้ว ≈ 40 ซม. · เหลื่อม ≈ 5 ซม. · ขยับ ≈ 35 ซม.'
          : 'ระยะแต่ละรอบวัดจากแถวต้นไม้ ไม่ใช่จากรอบก่อน\nความคลาดจึงไม่ทบ';
        text(ctx, msg, w / 2, h - (t < 10 ? 22 : 34), { size: 14, weight: 700, align: 'center', baseline: 'alphabetic', color: col.ink, maxWidth: w - 12 });
      }
    },
  };
}

function detour(map) {
  const plan = planCoverage(map, { step: DEFAULTS.demoStep });
  const hw = DEFAULTS.mowerHalfWidth;
  // runs of detour points
  const runs = [];
  let i = 0;
  while (i < plan.mow.length) {
    if (plan.mow[i].kind === 'detour') {
      let j = i;
      while (j + 1 < plan.mow.length && plan.mow[j + 1].kind === 'detour') j++;
      const seg_ = plan.mow.slice(i, j + 1);
      const cx = seg_.reduce((a, p) => a + p.x, 0) / seg_.length;
      const cz = seg_.reduce((a, p) => a + p.z, 0) / seg_.length;
      runs.push({ band: plan.mow[i].band, cx, cz });
      i = j + 1;
    } else i++;
  }
  const circles = plan.obstacles.filter((o) => o.shape === 'circle' && o.src === 'zone');
  let ob = null;
  let run = null;
  for (const r of runs) {
    for (const o of circles) {
      const d = Math.hypot(r.cx - o.x, r.cz - o.z);
      if (!ob || d < ob.d) { ob = { o, d }; run = r; }
    }
  }
  const has = !!(ob && run);
  const bandIdx = has ? run.band : 1;
  const band = plan.bands.find((b) => b.index === bandIdx) || plan.bands[Math.min(1, plan.bands.length - 1)];
  const cx = has ? ob.o.x : (map.field.xMin + map.field.xMax) / 2;
  const win = { xMin: cx - 7.5, xMax: cx + 7.5, zMin: band.lo - 0.8, zMax: band.hi + 0.8 };
  const pts = plan.mow.filter((p) => p.band === bandIdx).map((p) => [p.x, p.z, p.kind]);
  const c = cumLen(pts);
  const total = c[c.length - 1] || 1;
  const zoneW = has ? zonesWorld(map).find((z) => z.id === ob.o.id) : null;
  const rings = plan.obstacles.filter((o) => o.shape === 'circle' && o.src === 'ring'
    && o.x > win.xMin - 2 && o.x < win.xMax + 2 && Math.abs(o.z - (band.lo + band.hi) / 2) < 4 * map.spacing / 8 + 4);

  return {
    duration: 10,
    posterAtEnd: true,
    title: 'หลบเขตแดงกลางเส้นทาง',
    aspect: 1.6,
    draw(ctx, t, w, h, col) {
      const top = 38;
      const bottom = 10;
      const hh = h - top - bottom;
      const tf = fitBounds(win, w, hh, 4);
      const head = !has ? 'ไม่มีเขตแดงขวางเส้นทางในผังนี้' : t < 1.5 ? 'มีเขตแดงขวางช่องตัด' : t < 7.5 ? 'เส้นแบ่งเป็นสองช่วงแล้วอ้อมเขต' : 'อ้อมตามขอบเขตที่ขยายแล้ว';
      text(ctx, head, w / 2, 24, { size: 16, weight: 700, align: 'center', color: col.ink, maxWidth: w - 12 });

      ctx.save();
      ctx.translate(0, top);
      ctx.beginPath();
      ctx.rect(0, 0, w, hh);
      ctx.clip();
      rect(ctx, 0, 0, w, hh, { fill: withAlpha(col.grass, 0.18) });
      rect(ctx, tf.x(win.xMin), tf.y(band.lo), tf.len(win.xMax - win.xMin), tf.len(band.hi - band.lo), { fill: withAlpha(col.lime, 0.3) });
      for (const r of rings) circle(ctx, tf.x(r.x), tf.y(r.z), tf.len(r.r - hw), { fill: withAlpha(col.danger, 0.12), stroke: col.danger, width: 1.5 });
      if (has && zoneW) {
        const zx = tf.x(zoneW.x), zz = tf.y(zoneW.z), zr = tf.len(zoneW.r);
        circle(ctx, zx, zz, zr, { fill: zoneW.type === 'pond' ? withAlpha('#3b7ea1', 0.85) : withAlpha('#1c1712', 0.8) });
        circle(ctx, zx, zz, zr, { fill: withAlpha(col.danger, 0.18), stroke: col.danger, width: 2, dash: [5, 4] });
        if (t >= 1.5) circle(ctx, zx, zz, tf.len(ob.o.r), { stroke: col.warn, width: 2, dash: [5, 4] });
      }
      const s = total * seg(t, 1.5, 7.5);
      for (let k = 0; k < pts.length - 1; k++) {
        if (c[k] >= s) break;
        const e = Math.min(s, c[k + 1]);
        const p1 = at(pts, c, e);
        const isDet = pts[k + 1][2] === 'detour' || pts[k][2] === 'detour';
        const a = [tf.x(pts[k][0]), tf.y(pts[k][1])];
        const b = [tf.x(p1.x), tf.y(p1.z)];
        if (isDet) line(ctx, [a, b], { color: withAlpha(col.lime, 0.95), width: 8 });
        line(ctx, [a, b], { color: col.brand, width: isDet ? 3 : 2 });
      }
      if (t >= 1.5 && t < 7.7 && pts.length > 1) {
        const p = at(pts, c, s);
        mower2d(ctx, tf.x(p.x), tf.y(p.z), p.h, tf.s * 0.9, {});
      }
      ctx.restore();
    },
  };
}

export default function boustrophedon({ variant = 'basic', map } = {}) {
  const m = map || generateMap();
  return variant === 'detour' ? detour(m) : basic(m);
}
