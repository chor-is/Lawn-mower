// error-sawtooth.js (T3): accumulated position error vs distance, reset at every tree (14 s). Options: { spacing }.
// All error magnitudes are illustrative ("(ตัวอย่าง)"): 0.03 m after a confirmation, growing to 0.25 m over one tree spacing.

import { text, circle, line, tree2d, withAlpha } from './draw2d.js';
import { DEFAULTS } from '../core/orchard-data.js';
import { seg, easeInOut } from '../core/anim.js';

export const ERR_AFTER_FIX = 0.03;
export const ERR_AT_NEXT_TREE = 0.25;

export default function errorSawtooth({ spacing = DEFAULTS.spacing } = {}) {
  const S = spacing;
  const X_MAX = S * 4;
  const Y_MAX = 1.0;
  const slope = (ERR_AT_NEXT_TREE - ERR_AFTER_FIX) / S;
  const free = (x) => ERR_AFTER_FIX + slope * x;
  const saw = (x) => ERR_AFTER_FIX + slope * (x % S);
  const trees = [1, 2, 3, 4].map((k) => k * S);

  return {
    duration: 14,
    posterAtEnd: true,
    title: 'ค่าคลาดสะสมกับการรีเซ็ตด้วยต้นไม้ (ตัวอย่าง)',
    aspect: 1.35,
    draw(ctx, t, w, h, col) {
      const L = 58, R = 14, T = 38, B = 64;
      const pw = w - L - R;
      const ph = h - T - B;
      const px = (x) => L + (x / X_MAX) * pw;
      const py = (y) => T + ph - (y / Y_MAX) * ph;

      // axes + grid
      for (const yv of [0, 0.25, 0.5, 0.75, 1.0]) {
        line(ctx, [[L, py(yv)], [L + pw, py(yv)]], { color: col.line, width: 1 });
        text(ctx, yv.toFixed(2), L - 6, py(yv) + 4, { size: 13, weight: 400, color: col.muted, align: 'right' });
      }
      line(ctx, [[L, T], [L, T + ph], [L + pw, T + ph]], { color: col.ink, width: 1.5 });
      for (const tx of trees) {
        line(ctx, [[px(tx), T], [px(tx), T + ph]], { color: withAlpha(col.line, 0.8), width: 1, dash: [3, 4] });
        text(ctx, String(tx), px(tx), T + ph + 15, { size: 13, weight: 400, color: col.muted, align: 'center' });
      }
      text(ctx, '0', px(0), T + ph + 15, { size: 13, weight: 400, color: col.muted, align: 'center' });
      text(ctx, 'ระยะที่วิ่ง (ม.)', L + pw / 2, h - 8, { size: 14, weight: 600, color: col.ink, align: 'center' });
      ctx.save();
      ctx.translate(14, T + ph / 2);
      ctx.rotate(-Math.PI / 2);
      text(ctx, 'ค่าคลาด (ม.)', 0, 0, { size: 14, weight: 600, color: col.ink, align: 'center' });
      ctx.restore();

      // trees on the x axis
      for (const tx of trees) tree2d(ctx, px(tx), T + ph + 34, 8, { state: 'tree' });

      const xNow = X_MAX * seg(t, 0.8, 12.5);
      const N = 160;
      // without trees (dashed grey)
      const f = [];
      for (let i = 0; i <= N; i++) {
        const x = (xNow * i) / N;
        f.push([px(x), py(Math.min(Y_MAX, free(x)))]);
      }
      line(ctx, f, { color: col.ghost, width: 2.5, dash: [7, 5] });
      // sawtooth (solid, brand)
      const s = [];
      for (let i = 0; i <= N; i++) {
        const x = (xNow * i) / N;
        const k = Math.floor(x / S);
        // draw the vertical drop at each tree as a separate vertex
        if (i > 0) {
          const xp = (xNow * (i - 1)) / N;
          if (Math.floor(xp / S) !== k) {
            const xt = k * S;
            s.push([px(xt), py(ERR_AT_NEXT_TREE)]);
            s.push([px(xt), py(ERR_AFTER_FIX)]);
          }
        }
        s.push([px(x), py(saw(x))]);
      }
      line(ctx, s, { color: col.brand, width: 3 });
      // reset flashes
      for (const tx of trees) {
        if (xNow >= tx) {
          const age = (xNow - tx) / X_MAX * 11.7; // seconds since the drop
          if (age < 1.2) circle(ctx, px(tx), py(ERR_AFTER_FIX), 7 + 12 * age, { stroke: withAlpha(col.lidar, 1 - age / 1.2), width: 3 });
        }
      }
      // head marker
      circle(ctx, px(xNow), py(saw(xNow)), 5, { fill: col.brand, stroke: col.lime, width: 2 });

      // labels
      if (t >= 3) {
        const a = easeInOut(seg(t, 3, 4));
        ctx.save();
        ctx.globalAlpha = a;
        text(ctx, 'ถ้าไม่มีต้นไม้ช่วย', px(X_MAX * 0.62), py(free(X_MAX * 0.62)) - 10, { size: 14, weight: 700, color: col.muted, align: 'right', bg: withAlpha(col.surface, 0.9), pad: 3 });
        ctx.restore();
      }
      if (t >= 6) {
        const a = easeInOut(seg(t, 6, 7));
        ctx.save();
        ctx.globalAlpha = a;
        text(ctx, 'รีเซ็ตเมื่อยืนยันกับต้นไม้', px(S * 2 + S * 0.5), py(0.5), { size: 14, weight: 700, color: col.brand, align: 'center', bg: withAlpha(col.surface, 0.92), pad: 3 });
        ctx.restore();
      }
    },
  };
}
