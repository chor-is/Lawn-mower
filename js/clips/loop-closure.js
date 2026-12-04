// loop-closure.js (T2): 2D clip, closing the loop corrects accumulated wheel-count drift (PLAN p1-1-c, 12 s).
// Takes { map }. The drift is drawn x4 larger than the 3D scene so it is visible in a small panel.

import { fitBounds, text, circle, line, arrow, mower2d, map2d, withAlpha } from './draw2d.js';
import { scanRoute } from '../core/orchard-data.js';
import { makeSampler } from '../core/geom.js';
import { seg, easeInOut } from '../core/anim.js';
import { driftRoute } from '../part1/p1-common.js';
import { getMap } from '../core/store.js';

const EXAGGERATE = 4;

function polyTo(pts, k, tf) {
  // vertices of the polyline up to fraction k of its length
  const sm = makeSampler(pts);
  const L = sm.length;
  const out = [];
  const target = L * k;
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    if (s <= target) out.push([tf.x(pts[i].x), tf.y(pts[i].z)]);
    else {
      const p = sm.at(target);
      out.push([tf.x(p.x), tf.y(p.z)]);
      break;
    }
  }
  return out;
}

export default function loopClosure({ map } = {}) {
  const m = map || getMap();
  const route = scanRoute(m);
  const dr = driftRoute(route, EXAGGERATE);
  const est = dr.est;
  const trueS = makeSampler(route);
  const estS = makeSampler(est);
  const f = m.field;
  const bounds = { xMin: -4, xMax: f.xMax + 4, zMin: -4, zMax: f.zMax + 11 }; // extra room at the bottom for the legend

  // sample points for the little correction arrows (every ~7th vertex plus interpolated points)
  const samples = [];
  const nS = 14;
  for (let i = 1; i < nS; i++) samples.push(i / nS);

  return {
    duration: 12,
    title: 'ปิดวงที่จุดเริ่ม',
    aspect: (bounds.xMax - bounds.xMin) / (bounds.zMax - bounds.zMin),
    posterAtEnd: true,
    draw(ctx, t, w, h, col) {
      const tf = fitBounds(bounds, w, h, 12);
      map2d(ctx, tf, m, { layers: ['field', 'trees'], alpha: { field: 0.9, trees: 0.55 } });

      const k = easeInOut(seg(t, 7, 11)); // correction progress
      const drawK = seg(t, 0, 5);
      const cp = { x: m.checkpoint.x, z: m.checkpoint.z };

      // current estimate vertices (bend back onto the true route during the correction)
      const cur = est.map((p, i) => {
        const tp = route[i];
        return { x: p.x + (tp.x - p.x) * k, z: p.z + (tp.z - p.z) * k };
      });

      // true loop (green)
      line(ctx, polyTo(route, drawK, tf), { color: col.lidar, width: 3 });
      // drifting estimate (grey dashed)
      line(ctx, polyTo(cur, drawK, tf), { color: col.ghost, width: 2.5, dash: [7, 5] });

      // moving markers during 0..5
      if (drawK < 1) {
        const p = trueS.at(trueS.length * drawK);
        const q = estS.at(estS.length * drawK);
        mower2d(ctx, tf.x(p.x), tf.y(p.z), p.heading, 10, {});
        mower2d(ctx, tf.x(q.x), tf.y(q.z), q.heading, 10, { ghost: true });
      }

      // checkpoint
      circle(ctx, tf.x(cp.x), tf.y(cp.z), 8, { fill: col.cream, stroke: col.brand, width: 2.5 });
      text(ctx, 'จุดเริ่ม', tf.x(cp.x) + 12, tf.y(cp.z) + 22, { size: 13, weight: 600, bg: withAlpha(col.surface, 0.9), pad: 3 });

      // gap at CP (5..7) and correction arrows
      const endEst = cur[cur.length - 1];
      if (t >= 5 && t < 11.2) {
        const a = seg(t, 5, 5.8);
        ctx.save();
        ctx.globalAlpha = a * (1 - k);
        arrow(ctx, tf.x(endEst.x), tf.y(endEst.z), tf.x(cp.x), tf.y(cp.z), { color: col.danger, width: 2.5, head: 10 });
        text(ctx, 'คลาด', tf.x(endEst.x) + 10, tf.y(endEst.z) - 10, { size: 15, weight: 700, color: col.danger, bg: withAlpha(col.surface, 0.92), pad: 3 });
        ctx.restore();
        // ghost mower parked at the estimated end point
        if (t < 8) mower2d(ctx, tf.x(endEst.x), tf.y(endEst.z), 0, 10, { ghost: true });
      }
      if (t >= 7) {
        const a = seg(t, 7, 7.8) * (1 - seg(t, 10.6, 11.2));
        if (a > 0) {
          ctx.save();
          ctx.globalAlpha = a;
          for (const s of samples) {
            const sp = estS.at(estS.length * s);
            // correction vector at fraction s: estimate -> truth (grows with the distance driven)
            const i = sp.i;
            const e0 = est[i];
            const e1 = est[i + 1] || e0;
            const t0 = route[i];
            const t1 = route[i + 1] || t0;
            const kk = e0 === e1 ? 0 : Math.hypot(sp.x - e0.x, sp.z - e0.z) / (Math.hypot(e1.x - e0.x, e1.z - e0.z) || 1);
            const ox = (t0.x + (t1.x - t0.x) * kk) - sp.x;
            const oz = (t0.z + (t1.z - t0.z) * kk) - sp.z;
            if (Math.hypot(ox, oz) * tf.s < 3) continue;
            arrow(ctx, tf.x(sp.x + ox * k), tf.y(sp.z + oz * k), tf.x(sp.x + ox), tf.y(sp.z + oz), { color: col.warn, width: 1.8, head: 6 });
          }
          ctx.restore();
          text(ctx, 'แก้มากขึ้นตามระยะที่วิ่ง', tf.x(f.xMin + 2), tf.y(f.zMax + 2.5), { size: 13, weight: 600, color: col.ink, bg: withAlpha(col.surface, 0.92), pad: 4 });
        }
      }

      // legend (bottom left) and note (bottom right)
      const ly = h - 40;
      line(ctx, [[10, ly], [34, ly]], { color: col.lidar, width: 3 });
      text(ctx, 'เส้นทางจริง', 40, ly + 4, { size: 13, weight: 600 });
      line(ctx, [[10, ly + 22], [34, ly + 22]], { color: col.ghost, width: 2.5, dash: [7, 5] });
      text(ctx, 'เส้นทางที่นับจากล้อ', 40, ly + 26, { size: 13, weight: 600 });
      text(ctx, 'ขยายค่าคลาดให้เห็นชัด', w - 10, h - 12, { size: 13, weight: 400, color: col.muted, align: 'right' });

      if (t >= 11) {
        ctx.save();
        ctx.globalAlpha = seg(t, 11, 11.6);
        text(ctx, 'ปิดวง = กลับจุดที่รู้ตำแหน่งแน่นอน', w / 2, 26, {
          size: 15, weight: 700, align: 'center', bg: withAlpha(col.surface, 0.94), pad: 6,
        });
        ctx.restore();
      }
    },
  };
}
