// lidar-arc.js (T2): 2D clip, how LiDAR hits become a fitted trunk circle (PLAN p1-1-b, 12 s).
// Top view: x right, z down. All state is a pure function of t.

import { fitBounds, text, circle, line, mower2d, withAlpha } from './draw2d.js';
import { rayCircle } from '../core/geom.js';
import { seg, easeInOut, lerp } from '../core/anim.js';

const RANGE = 11;
const DRAW_DEG = 3;            // drawn rays: every 3 degrees
const N_RAYS = 480;            // computed rays: 0.75 degree (hit counting)
const DRAW_EVERY = Math.round(DRAW_DEG / (360 / N_RAYS));
const R = 0.35; // drawn trunk radius (a little larger than real so it reads at small sizes)

// world layout (metres)
const TRUNKS = [
  { id: 1, x: 5, z: 1.5 },
  { id: 2, x: 6, z: 3.5 },   // directly ahead of the mower at the start
  { id: 3, x: 5, z: 6.5 },
];
const HIDDEN = { id: 4, x: 10.5, z: 3.5 }; // behind trunk 2 as seen from the start
const TUFT = { x: 3.1, z: 0.7, dots: [[2.95, 0.75], [3.3, 0.58]] };
const BOUNDS = { xMin: 0, xMax: 13, zMin: -1.2, zMax: 9.6 }; // extra room at the bottom for the closing text

export default function lidarArc() {
  return {
    duration: 12,
    title: 'LiDAR หาลำต้นยังไง',
    aspect: 16 / 10,
    posterAtEnd: true,
    draw(ctx, t, w, h, col) {
      const tf = fitBounds(BOUNDS, w, h, 14);
      const px = (x) => tf.x(x);
      const pz = (z) => tf.y(z);

      // mower slides sideways (+z) 3 m during 7.2 .. 9.2
      const mz = lerp(3.5, 6.5, easeInOut(seg(t, 7.2, 9.2)));
      const mx = 2;

      const circles = [...TRUNKS.map((c) => ({ ...c, r: R })), { ...HIDDEN, r: R }];

      // --- rays (every 3 degrees) ---
      const rayK = seg(t, 0, 2);
      const reveal = seg(t, 2, 5);
      const hitsBy = new Map();
      const hitPts = [];
      for (let i = 0; i < N_RAYS; i++) {
        const a = (i / N_RAYS) * Math.PI * 2;
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        let best = RANGE;
        let who = null;
        for (const c of circles) {
          const d = rayCircle(mx, mz, dx, dz, c.x, c.z, c.r);
          if (d !== null && d < best) { best = d; who = c.id; }
        }
        if (i % DRAW_EVERY === 0) {
          const len = best * rayK;
          ctx.strokeStyle = withAlpha(col.lidar, who ? 0.5 : 0.18);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px(mx), pz(mz));
          ctx.lineTo(px(mx + dx * len), pz(mz + dz * len));
          ctx.stroke();
        }
        if (who) {
          hitsBy.set(who, (hitsBy.get(who) || 0) + 1);
          hitPts.push({ x: mx + dx * best, z: mz + dz * best, id: who, k: i / N_RAYS });
        }
      }

      // --- grass tuft: tiny cluster of scattered dots ---
      const tuftA = seg(t, 2, 5);
      if (tuftA > 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, tuftA * 1.5);
        for (let i = -2; i <= 2; i++) {
          line(ctx, [[px(TUFT.x + i * 0.12), pz(TUFT.z + 0.28)], [px(TUFT.x + i * 0.12 + i * 0.05), pz(TUFT.z - 0.05)]], { color: col.mowed, width: 2 });
        }
        ctx.restore();
      }
      const tuftGrey = seg(t, 5, 6);
      for (const [x, z] of TUFT.dots) {
        if (tuftA <= 0) continue;
        circle(ctx, px(x), pz(z), 3.2, { fill: tuftGrey > 0.5 ? col.ghost : col.lidar });
      }
      if (t >= 5.6) {
        text(ctx, 'กลุ่มเล็ก ไม่เป็นวง → ทิ้ง', px(TUFT.x) + 14, pz(TUFT.z) - 14, {
          size: 13, weight: 600, color: col.muted, bg: withAlpha(col.surface, 0.9), pad: 3,
        });
      }

      // --- trunks: ground-truth outline, hits, fitted circle ---
      const fitK = seg(t, 5, 6.5);
      const valid = (id) => (hitsBy.get(id) || 0) >= 3;
      for (const c of TRUNKS) {
        const x = px(c.x);
        const y = pz(c.z);
        circle(ctx, x, y, tf.len(R), { fill: withAlpha(col.trunk, 0.35), stroke: col.trunk, width: 1.5 });
        if (fitK > 0 && valid(c.id)) fitted(ctx, tf, c, col, fitK);
      }

      // hidden trunk (dashed grey, "ถูกบัง") until enough hits arrive
      const hid = HIDDEN;
      const hidValid = valid(hid.id);
      if (!hidValid) {
        const a = seg(t, 5.4, 6.4);
        if (a > 0) {
          ctx.save();
          ctx.globalAlpha = a;
          circle(ctx, px(hid.x), pz(hid.z), tf.len(R) + 1, { stroke: col.ghost, width: 2, dash: [4, 3] });
          text(ctx, 'ถูกบัง', px(hid.x), pz(hid.z) - tf.len(R) - 8, { size: 13, weight: 600, color: col.muted, align: 'center', bg: withAlpha(col.surface, 0.9), pad: 3 });
          ctx.restore();
        }
      } else {
        circle(ctx, px(hid.x), pz(hid.z), tf.len(R), { fill: withAlpha(col.trunk, 0.35), stroke: col.trunk, width: 1.5 });
        fitted(ctx, tf, hid, col, 1);
      }

      // hit dots (drawn after outlines, on the near side of each trunk)
      for (const p of hitPts) {
        if (p.k > reveal && t < 5) continue;
        const bad = !valid(p.id) && t >= 5;
        circle(ctx, px(p.x), pz(p.z), 2.2, { fill: bad ? col.ghost : col.lidar, stroke: col.brand, width: 0.8 });
      }

      // --- mower ---
      mower2d(ctx, px(mx), pz(mz), 0, tf.s);
      circle(ctx, px(mx), pz(mz), 3, { fill: col.lime, stroke: col.brand, width: 1 });

      // --- captions inside the clip ---
      if (t >= 10) {
        const k = seg(t, 10, 10.6);
        ctx.save();
        ctx.globalAlpha = k;
        text(ctx, 'ต้องเห็นจากหลายมุม และมีจุดพอ\nจึงหาลำต้นได้', w / 2, h - 12, {
          size: 15, weight: 700, color: col.ink, align: 'center', bg: withAlpha(col.surface, 0.92), pad: 6,
        });
        ctx.restore();
      }
    },
  };
}

function fitted(ctx, tf, c, col, k) {
  const x = tf.x(c.x);
  const y = tf.y(c.z);
  ctx.save();
  ctx.globalAlpha = k;
  circle(ctx, x, y, tf.len(R) * 1.9, { stroke: col.lidar, width: 2.5 });
  const d = 5;
  line(ctx, [[x - d, y], [x + d, y]], { color: col.ink, width: 2 });
  line(ctx, [[x, y - d], [x, y + d]], { color: col.ink, width: 2 });
  ctx.restore();
}
