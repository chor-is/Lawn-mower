// trilateration.js (T3): 2D clip, three variants: 'ok' | 'nlos' | 'collinear' (12 s each).
// Pure function of t. Anchors/ranges come from geometry (dist), NLOS adds +0.6 m to A2, residual from trilaterate().

import { colors, text, circle, line, rect, mower2d, fitBounds, withAlpha } from './draw2d.js';
import { DEFAULTS } from '../core/orchard-data.js';
import { circleCircle, trilaterate, dist } from '../core/geom.js';
import { seg, easeInOut, pulse } from '../core/anim.js';

const P = { x: 0, z: 0 };
const TRI = DEFAULTS.anchors.map((a) => ({ x: a.x, z: a.z }));
const LINEAR = [{ x: -4, z: -3 }, { x: 4, z: -3 }, { x: 0, z: -3 }];
const BOUNDS = { xMin: -8.8, xMax: 9.8, zMin: -8.8, zMax: 9.2 };
const NLOS_EXTRA = 0.6;

const WINDOWS = {
  ok: [[0.3, 2.6], [3.3, 5.6], [6.3, 8.6]],
  nlos: [[0.3, 1.9], [2.2, 3.8], [4.1, 5.7]],
  collinear: [[0.4, 2.2], [2.6, 4.4], [4.8, 6.6]],
};

const TITLES = {
  ok: 'หาตำแหน่งจากบีคอน 3 ต้น',
  nlos: 'ของบังบีคอน: ระยะที่วัดได้ยาวเกิน',
  collinear: 'บีคอนเรียงเส้นตรง: ได้ 2 คำตอบ',
};

function anchorsAt(variant, t) {
  if (variant !== 'collinear') return TRI;
  const k = easeInOut(seg(t, 7, 10));
  return LINEAR.map((a, i) => ({ x: a.x + (TRI[i].x - a.x) * k, z: a.z + (TRI[i].z - a.z) * k }));
}

// pairwise intersection nearest to `ref`
function nearest(pts, ref) {
  let best = null;
  let bd = Infinity;
  for (const p of pts) {
    const d = dist(p.x, p.z, ref.x, ref.z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

export default function trilateration({ variant = 'ok' } = {}) {
  const v = WINDOWS[variant] ? variant : 'ok';
  const win = WINDOWS[v];
  return {
    duration: 12,
    posterAtEnd: true,
    title: TITLES[v],
    aspect: 1.1,
    draw(ctx, t, w, h, col) {
      const top = 52;
      const bottom = 8;
      const hh = h - top - bottom;
      const tf = fitBounds(BOUNDS, w, hh, 6);
      const A = anchorsAt(v, t);
      const R = A.map((a, i) => dist(a.x, a.z, P.x, P.z) + (v === 'nlos' && i === 1 ? NLOS_EXTRA : 0));
      const prog = win.map(([s, e]) => easeInOut(seg(t, s, e)));
      const done = win.map(([, e]) => t >= e);
      const live = v === 'collinear' && t >= 7; // rings recomputed live as anchors move
      const rr = R.map((r, i) => (live ? r : r * prog[i]));

      // header text
      let head;
      if (v === 'ok') {
        head = t < 3 ? 'บีคอน 1 ต้น: อยู่ที่ไหนก็ได้บนวง' : t < 6 ? '2 ต้น: เหลือ 2 จุด' : '3 ต้น: เหลือจุดเดียว';
      } else if (v === 'nlos') {
        head = t < 6 ? 'วัดระยะถึงบีคอนทีละต้น' : t < 9 ? '3 วงไม่ตัดกันที่จุดเดียว' : 'ไม่ตรงกัน → ไม่เชื่อ';
      } else {
        head = t < 7 ? (t < 4.4 ? 'บีคอน 3 ต้นอยู่แนวเดียวกัน' : 'วงทั้ง 3 ตัดกัน 2 จุด ดูถูกพอๆ กัน') : t < 10 ? 'ย้ายบีคอนต้นที่ 3 ออกนอกแนว' : 'ล้อมเป็นสามเหลี่ยม = จุดเดียว';
      }
      text(ctx, head, w / 2, 24, { size: 16, weight: 700, align: 'center', color: col.ink, maxWidth: w - 16 });

      ctx.save();
      ctx.translate(0, top);
      ctx.beginPath();
      ctx.rect(0, 0, w, hh);
      ctx.clip();

      // faded original anchors (collinear variant)
      if (v === 'collinear') {
        for (const a of TRI) circle(ctx, tf.x(a.x), tf.y(a.z), 6, { stroke: withAlpha(col.uwb, 0.5), width: 1.5, dash: [3, 3] });
        if (t < 9.5) {
          const fade = 1 - seg(t, 8.2, 9.5);
          line(ctx, [[tf.x(-8), tf.y(-3)], [tf.x(8.6), tf.y(-3)]], { color: withAlpha(col.muted, 0.7 * fade), width: 1.5, dash: [6, 5] });
          if (t > 6.6) text(ctx, 'เส้นสมมาตร', tf.x(5), tf.y(-3) - 6, { size: 13, color: withAlpha(col.muted, fade), align: 'center' });
        }
      }

      // truth ring for the NLOS anchor (what the range should have been)
      if (v === 'nlos' && t >= 5.8) {
        circle(ctx, tf.x(A[1].x), tf.y(A[1].z), tf.len(R[1] - NLOS_EXTRA), { stroke: withAlpha(col.ghost, 0.9), width: 1.5, dash: [4, 4] });
      }

      // rings
      for (let i = 0; i < 3; i++) {
        if (rr[i] <= 0.01) continue;
        const bad = v === 'nlos' && i === 1;
        const c = bad ? col.danger : col.uwb;
        circle(ctx, tf.x(A[i].x), tf.y(A[i].z), tf.len(rr[i]), { fill: withAlpha(c, 0.05), stroke: c, width: 2.5 });
      }

      // residual gap triangle (NLOS)
      let fix = null;
      if (v === 'nlos' && t >= 5.7) {
        fix = trilaterate(A, R);
        const p12 = nearest(circleCircle(A[0].x, A[0].z, R[0], A[1].x, A[1].z, R[1]), fix);
        const p13 = nearest(circleCircle(A[0].x, A[0].z, R[0], A[2].x, A[2].z, R[2]), fix);
        const p23 = nearest(circleCircle(A[1].x, A[1].z, R[1], A[2].x, A[2].z, R[2]), fix);
        if (p12 && p13 && p23 && t >= 6) {
          ctx.beginPath();
          ctx.moveTo(tf.x(p12.x), tf.y(p12.z));
          ctx.lineTo(tf.x(p13.x), tf.y(p13.z));
          ctx.lineTo(tf.x(p23.x), tf.y(p23.z));
          ctx.closePath();
          ctx.fillStyle = withAlpha(col.danger, 0.55);
          ctx.fill();
          ctx.strokeStyle = col.danger;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }

      // anchors
      for (let i = 0; i < 3; i++) {
        circle(ctx, tf.x(A[i].x), tf.y(A[i].z), 7, { fill: col.uwb, stroke: col.surface, width: 2 });
        text(ctx, `A${i + 1}`, tf.x(A[i].x), tf.y(A[i].z) - 11, { size: 13, weight: 700, color: col.uwb, align: 'center' });
        if (done[i] && !live) {
          const dx = P.x - A[i].x;
          const dz = P.z - A[i].z;
          const L = Math.hypot(dx, dz) || 1;
          const lx = tf.x(A[i].x + (dx / L) * R[i] * 0.5);
          const lz = tf.y(A[i].z + (dz / L) * R[i] * 0.5);
          text(ctx, `${R[i].toFixed(1)} ม.`, lx, lz, { size: 13, weight: 600, color: i === 1 && v === 'nlos' ? col.danger : col.uwb, align: 'center', bg: withAlpha(col.surface, 0.85), pad: 2 });
        }
      }

      // the car
      mower2d(ctx, tf.x(P.x), tf.y(P.z), 0, tf.s, { ghost: true });

      // wheelbarrow (NLOS)
      if (v === 'nlos') {
        const bx = tf.x(2), bz = tf.y(-1.5);
        rect(ctx, bx - tf.len(0.4), bz - tf.len(0.3), tf.len(0.8), tf.len(0.6), { fill: col.danger, stroke: col.ink, width: 1.5, radius: 2 });
        text(ctx, 'ของบัง', bx, bz + tf.len(0.3) + 16, { size: 13, weight: 600, color: col.ink, align: 'center', bg: withAlpha(col.surface, 0.85), pad: 2 });
        if (t >= 5.8) {
          text(ctx, 'ของบัง: วัดได้ยาวเกิน', tf.x(A[1].x), tf.y(A[1].z) - 28, { size: 13, weight: 700, color: col.danger, align: 'center', bg: withAlpha(col.surface, 0.9), pad: 3 });
        }
      }

      // solution dots
      const amber = (p, q) => {
        circle(ctx, tf.x(p.x), tf.y(p.z), 7, { fill: col.warn, stroke: col.ink, width: 1.5 });
        if (q) text(ctx, '?', tf.x(p.x) + 11, tf.y(p.z) + 5, { size: 15, weight: 700, color: col.warn });
      };
      if (v === 'ok') {
        if (done[1] && !done[2]) {
          for (const p of circleCircle(A[0].x, A[0].z, R[0], A[1].x, A[1].z, R[1])) amber(p, true);
        }
        if (done[2]) lime(ctx, tf, P, t, 8.6, col, true);
      } else if (v === 'collinear') {
        if (done[1] && t < 9.6) {
          const pts = circleCircle(A[0].x, A[0].z, rr[0] || R[0], A[1].x, A[1].z, rr[1] || R[1]);
          const k = 1 - seg(t, 8.2, 9.5);
          for (const p of pts) {
            const isCp = dist(p.x, p.z, P.x, P.z) < 0.3;
            if (isCp && t >= 9.5) continue;
            if (!isCp && k <= 0) continue;
            ctx.save();
            ctx.globalAlpha = isCp ? 1 : k;
            amber(p, true);
            ctx.restore();
          }
        }
        if (t >= 9.5) lime(ctx, tf, P, t, 9.5, col, true);
      }
      ctx.restore();

      // NLOS residual text
      if (v === 'nlos' && fix && t >= 6) {
        text(ctx, `ระยะไม่สอดคล้องกัน ${fix.residual.toFixed(2)} ม.`, w / 2, h - 12, { size: 14, weight: 700, color: col.danger, align: 'center', maxWidth: w - 16 });
      }
      if (v === 'ok' && t >= 9) {
        text(ctx, 'ตำแหน่งรถ (0.00, 0.00)', w / 2, h - 12, { size: 14, weight: 700, color: col.ink, align: 'center', maxWidth: w - 16 });
      }
    },
  };
}

function lime(ctx, tf, p, t, t0, col, coords) {
  const k = pulse(t - t0, 1.2);
  const x = tf.x(p.x);
  const y = tf.y(p.z);
  circle(ctx, x, y, 8 + k * 9, { stroke: withAlpha(col.lime, 0.9 - 0.5 * k), width: 3 });
  circle(ctx, x, y, 7, { fill: col.lime, stroke: col.brand, width: 2 });
  if (coords) text(ctx, '(0.00, 0.00)', x + 14, y + 22, { size: 13, weight: 700, color: col.ink, bg: withAlpha(col.surface, 0.9), pad: 2 });
}
