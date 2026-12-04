// inflation.js (T2): why every red zone is grown by half the mower width (PLAN p1-3-c, 10 s).
// Top view, zoomed: a red circular zone, a path, and the mower footprint (0.90 x 0.65 m).

import { fitBounds, text, circle, line, rect, mower2d, withAlpha } from './draw2d.js';
import { seg, easeInOut, lerp } from '../core/anim.js';

const C = { x: 4, z: 3 };
const R = 1.5;          // zone radius (ring)
const HW = 0.33;        // mower half width
const L = 0.9;
const W = 0.65;
const BOUNDS = { xMin: -0.5, xMax: 8.5, zMin: -0.2, zMax: 5.4 };
const Z_OLD = C.z - R;           // path grazing the zone (centre line on the zone edge)
const Z_NEW = C.z - (R + HW);    // path along the inflated edge

function overlaps(xm, zm, r) {
  // axis-aligned footprint vs circle
  const nx = Math.max(xm - L / 2, Math.min(C.x, xm + L / 2));
  const nz = Math.max(zm - W / 2, Math.min(C.z, zm + W / 2));
  return Math.hypot(nx - C.x, nz - C.z) < r - 1e-6;
}

export default function inflation() {
  return {
    duration: 10,
    title: 'เว้นระยะเผื่อตัวรถ',
    aspect: 16 / 10,
    posterAtEnd: true,
    draw(ctx, t, w, h, col) {
      const tf = fitBounds(BOUNDS, w, h, 14);
      const cx = tf.x(C.x);
      const cy = tf.y(C.z);

      // phase values
      const grow = easeInOut(seg(t, 3, 5.2));
      const reroute = easeInOut(seg(t, 6, 6.8));
      const zPath = lerp(Z_OLD, Z_NEW, reroute);

      // mower position
      let xm;
      let zm;
      if (t < 3) { xm = lerp(0.3, 7.7, seg(t, 0, 3)); zm = Z_OLD; }
      else if (t < 6) { xm = 0.3; zm = Z_OLD; }
      else { xm = lerp(0.3, 7.7, seg(t, 6, 9)); zm = Z_NEW; }

      // zone (red), inflated ring (amber dashed)
      circle(ctx, cx, cy, tf.len(R), { fill: withAlpha(col.danger, 0.18), stroke: col.danger, width: 3 });
      circle(ctx, cx, cy, 3, { fill: col.danger });
      text(ctx, 'เขตแดง', cx, cy + 5, { size: 13, weight: 700, color: col.danger, align: 'center', baseline: 'top' });
      if (grow > 0) {
        const rr = R + HW * grow;
        circle(ctx, cx, cy, tf.len(rr), { stroke: col.warn, width: 2.5, dash: [8, 6] });
      }

      // paths: old (faded) and current
      const x0 = tf.x(0);
      const x1 = tf.x(8);
      if (reroute > 0) line(ctx, [[x0, tf.y(Z_OLD)], [x1, tf.y(Z_OLD)]], { color: withAlpha(col.ghost, 0.8), width: 2, dash: [5, 5] });
      line(ctx, [[x0, tf.y(zPath)], [x1, tf.y(zPath)]], { color: reroute > 0.5 ? col.lidar : col.ink, width: 2.5 });

      // footprint (filled), colour by state
      const bad = overlaps(xm, zm, R); // the footprint must stay out of the red zone itself
      const fx = tf.x(xm - L / 2);
      const fy = tf.y(zm - W / 2);
      rect(ctx, fx, fy, tf.len(L), tf.len(W), {
        fill: bad ? withAlpha(col.danger, 0.55) : withAlpha(col.lime, 0.7),
        stroke: bad ? col.danger : col.lidar,
        width: 2,
      });
      mower2d(ctx, tf.x(xm), tf.y(zm), 0, tf.s, {});

      // messages
      if (t < 3 && bad) {
        const flash = Math.floor(t * 4) % 2 === 0;
        text(ctx, 'ผิด: ตัวรถล้ำเขต', w / 2, 26, { size: 16, weight: 700, color: flash ? col.danger : col.ink, align: 'center', bg: withAlpha(col.surface, 0.94), pad: 6 });
      }
      if (t >= 3 && t < 6.2) {
        const a = seg(t, 3.2, 4.2);
        ctx.save();
        ctx.globalAlpha = a;
        text(ctx, 'ขยายเขต = ครึ่งความกว้างรถ', w / 2, 26, { size: 16, weight: 700, color: col.warn, align: 'center', bg: withAlpha(col.surface, 0.94), pad: 6 });
        ctx.restore();
        // half-width marker
        ctx.save();
        ctx.globalAlpha = a;
        line(ctx, [[cx + tf.len(R), cy + 8], [cx + tf.len(R + HW), cy + 8]], { color: col.warn, width: 3 });
        text(ctx, '0.33 ม.', cx + tf.len(R + HW) + 6, cy + 12, { size: 13, weight: 600, color: col.ink });
        ctx.restore();
      }
      if (t >= 6.8) {
        const a = seg(t, 7, 7.8);
        ctx.save();
        ctx.globalAlpha = a;
        text(ctx, 'ถูก: ขอบรถพอดีเขต', w / 2, 26, { size: 16, weight: 700, color: col.brand, align: 'center', bg: withAlpha(col.lime, 0.9), pad: 6 });
        ctx.restore();
      }
      if (t >= 6.8) {
        // touch point on the red ring
        const tx = tf.x(C.x);
        const ty = tf.y(C.z - R);
        circle(ctx, tx, ty, 4, { fill: col.lidar, stroke: col.ink, width: 1.5 });
      }
    },
  };
}
