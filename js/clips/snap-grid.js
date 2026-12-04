// snap-grid.js (T2): measured trunk positions are snapped to the nearest grid node (PLAN p1-4-b, 10 s).
// Takes { map }. Zoomed on a 2 x 3 block of the default grid; dots are drawn x5 further from their node than
// the real error so the offsets are visible.

import { fitBounds, text, circle, line, withAlpha } from './draw2d.js';
import { treeXZ, snapToGrid } from '../core/orchard-data.js';
import { seg, easeInOut } from '../core/anim.js';
import { getMap } from '../core/store.js';

const EXAG = 5;

export default function snapGrid({ map } = {}) {
  const m = map || getMap();
  const S = m.spacing;
  const cols = [0, 1, 2];
  const rowsI = [0, 1];
  const nodes = [];
  for (const r of rowsI) for (const c of cols) nodes.push({ r, c, id: `R${r + 1}-T${c + 1}`, ...treeXZ(m, r, c) });
  const empty = nodes[nodes.length - 1]; // last node has no tree: "ต้นหาย?"

  const bounds = {
    xMin: nodes[0].x - S * 0.55, xMax: nodes[2].x + S * 0.55,
    zMin: nodes[0].z - S * 0.5, zMax: nodes[5].z + S * 0.5,
  };

  // measured dots from the map's detections (the real noisy positions), pushed out by EXAG
  const dots = [];
  for (const n of nodes) {
    if (n === empty) continue;
    const d = m.detections.find((x) => x.treeId === n.id);
    if (!d) continue;
    const ox = (d.x - n.x) * EXAG;
    const oz = (d.z - n.z) * EXAG;
    dots.push({ n, x: n.x + ox, z: n.z + oz, resid: Math.hypot(d.x - n.x, d.z - n.z), snap: snapToGrid(m, d.x, d.z) });
  }
  // dot that gets the residual callout: the one with the largest error
  let callout = dots[0];
  for (const d of dots) if (d.n.c < 2 && d.resid > callout.resid) callout = d; // not the last column (its label would be cut at the edge)
  // false object between nodes of row 1 (post)
  const post = m.detections.find((x) => x.kind === 'post');
  const off = post ? { x: post.x, z: post.z } : { x: (nodes[1].x + nodes[2].x) / 2, z: nodes[1].z };

  return {
    duration: 10,
    title: 'จัดจุดเข้าตาราง',
    aspect: (bounds.xMax - bounds.xMin) / (bounds.zMax - bounds.zMin),
    posterAtEnd: true,
    draw(ctx, t, w, h, col) {
      const tf = fitBounds(bounds, w, h, 16);
      const gridK = easeInOut(seg(t, 2, 4));
      const lineK = easeInOut(seg(t, 4, 7));
      const x = (v) => tf.x(v);
      const z = (v) => tf.y(v);

      // grid lines draw in
      if (gridK > 0) {
        const xa = x(bounds.xMin);
        const xb = x(bounds.xMax);
        const ya = z(bounds.zMin);
        const yb = z(bounds.zMax);
        for (const r of rowsI) {
          const yy = z(nodes[r * 3].z);
          line(ctx, [[xa, yy], [xa + (xb - xa) * gridK, yy]], { color: col.lidar, width: 2 });
        }
        for (const c of cols) {
          const xx = x(nodes[c].x);
          line(ctx, [[xx, ya], [xx, ya + (yb - ya) * gridK]], { color: col.lidar, width: 2 });
        }
        for (const n of nodes) circle(ctx, x(n.x), z(n.z), 4, { fill: col.surface, stroke: col.lidar, width: 2 });
      }

      // nearest-node lines
      if (lineK > 0) {
        for (const d of dots) {
          const ex = x(d.x) + (x(d.n.x) - x(d.x)) * lineK;
          const ey = z(d.z) + (z(d.n.z) - z(d.z)) * lineK;
          line(ctx, [[x(d.x), z(d.z)], [ex, ey]], { color: col.ink, width: 1.6, dash: [3, 3] });
        }
      }

      // measured dots (amber), fade in at 0..2
      const dotA = seg(t, 0, 1.2);
      ctx.save();
      ctx.globalAlpha = dotA;
      for (const d of dots) circle(ctx, x(d.x), z(d.z), 7, { fill: col.warn, stroke: col.ink, width: 1.2 });
      ctx.restore();

      // labels R#-T# after the lines
      if (t >= 5) {
        ctx.save();
        ctx.globalAlpha = seg(t, 5, 6);
        for (const d of dots) {
          text(ctx, d.n.id, x(d.x), z(d.z) - 12, { size: 13, weight: 700, align: 'center', bg: withAlpha(col.surface, 0.92), pad: 2 });
        }
        ctx.restore();
      }

      // residual callout
      if (t >= 5.2 && t < 9) {
        const a = seg(t, 5.2, 6.2);
        ctx.save();
        ctx.globalAlpha = a;
        text(ctx, `คลาด ${callout.resid.toFixed(2)} ม.`, x(callout.x), z(callout.z) + 24, { size: 13, weight: 700, align: 'center', color: col.brand, bg: withAlpha(col.cream, 0.97), pad: 4 });
        ctx.restore();
      }

      // off-grid dot (post between nodes)
      if (t >= 7) {
        const a = seg(t, 7, 7.8);
        ctx.save();
        ctx.globalAlpha = a;
        const sn = snapToGrid(m, off.x, off.z);
        circle(ctx, x(off.x), z(off.z), 7, { fill: col.warn, stroke: col.danger, width: 2.5 });
        const nn = nodes.find((n) => n.id === sn.id);
        if (nn) line(ctx, [[x(off.x), z(off.z)], [x(nn.x), z(nn.z)]], { color: col.danger, width: 1.6, dash: [3, 3] });
        text(ctx, 'ห่างจากช่องเกินเกณฑ์\n→ ไม่ใช่ต้นในผัง?', x(off.x), z(off.z) + 30, {
          size: 13, weight: 700, align: 'center', color: col.danger, bg: withAlpha(col.surface, 0.94), pad: 4,
        });
        ctx.restore();
      }

      // empty node: "ต้นหาย?"
      if (t >= 9) {
        const a = seg(t, 9, 9.5);
        const flash = 0.55 + 0.45 * Math.sin(t * 9);
        ctx.save();
        ctx.globalAlpha = a;
        circle(ctx, x(empty.x), z(empty.z), 16, { stroke: col.warn, width: 3, dash: [5, 4] });
        circle(ctx, x(empty.x), z(empty.z), 9 * flash + 3, { fill: withAlpha(col.warn, 0.5) });
        text(ctx, 'ต้นหาย?', x(empty.x), z(empty.z) - 24, { size: 14, weight: 700, align: 'center', color: col.brand, bg: withAlpha(col.cream, 0.97), pad: 4 });
        ctx.restore();
      }

      text(ctx, 'ขยายความคลาดให้เห็นชัด', w - 10, h - 10, { size: 13, weight: 400, color: col.muted, align: 'right' });
    },
  };
}
