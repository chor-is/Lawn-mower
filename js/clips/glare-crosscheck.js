// glare-crosscheck.js (T3): LiDAR vs depth camera distance to the same trunk under sun glare. Variants 'camera' (14 s) and 'both' (12 s).
// Also exports the shared deterministic sensor model used by the 3D scene (p2-4): lidarErr, camErr, travel/speedFrac/budget.
// All values are illustrative; noise is a pure function of t (12 Hz steps).

import { text, circle, line, rect, bar, fitBounds, withAlpha } from './draw2d.js';
import { seg, easeInOut, lerp } from '../core/anim.js';

export const GLARE = { truth: 4.0, thr: 0.30, budget: 3.0 };

function hash(n, s) {
  let h = (Math.imul(n | 0, 374761393) + Math.imul(s | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const noise = (t, seed) => hash(Math.floor(t * 12), seed) * 2 - 1;

// error of the LiDAR reading in metres at time t (strong jitter after the glare ramp 3-4 s)
export function lidarErr(t) {
  const k = seg(t, 3, 4);
  const n = noise(t, 11);
  const strong = (n >= 0 ? 1 : -1) * (0.5 + 0.5 * Math.abs(n)); // |value| in 0.5..1 so the jump is always visible
  return lerp(n, strong, k) * (0.04 + 0.66 * k);
}
// camera reading error: tiny; in the 'both' variant the camera is blinded too after 3 s
export function camErr(t, variant) {
  if (variant === 'both') {
    const k = seg(t, 3, 4);
    const n = noise(t, 23);
    const strong = (n >= 0 ? 1 : -1) * (0.5 + 0.5 * Math.abs(n));
    return lerp(n, strong, k) * (0.03 + 0.57 * k);
  }
  return noise(t, 23) * 0.03;
}

// ---- slow-down model of case p2-4-c: speed fraction and distance travelled without a landmark ----
export function speedFrac(t) {
  if (t < 6) return 1;
  if (t < 10) return lerp(1, 0.3, easeInOut(seg(t, 6, 6.6)));
  return 0;
}
export function travel(t) {
  if (t <= 6) return Math.max(0, t);
  let s = 6;
  const end = Math.min(t, 10);
  for (let x = 6; x < end; x += 0.01) s += speedFrac(x + 0.005) * Math.min(0.01, end - x);
  return s;
}
const V_NOM = GLARE.budget / (travel(10) - travel(6)); // m per unit travel(): budget reached exactly at t = 10 s
export const nominalSpeed = () => V_NOM;
// metres driven without a landmark since t = 6 s
export function budget(t) {
  return t <= 6 ? 0 : Math.min(GLARE.budget, V_NOM * (travel(Math.min(t, 10)) - travel(6)));
}

export default function glareCrosscheck({ variant = 'camera' } = {}) {
  const both = variant === 'both';
  const duration = both ? 12 : 14;
  return {
    duration,
    posterAtEnd: true,
    title: both ? 'แดดเข้าทั้งสองเซนเซอร์: เชื่อไม่ได้ทั้งคู่' : 'LiDAR กับกล้องวัดระยะถึงต้นเดียวกัน',
    aspect: both ? 1.05 : 1.2,
    draw(ctx, t, w, h, col) {
      const L = 50, R = 12, T = 44;
      const stripH = 30;
      const budgetH = both ? 46 : 0;
      const B = 30 + stripH + budgetH + 10;
      const pw = w - L - R;
      const ph = h - T - B;
      const Y0 = 2.8, Y1 = 5.2;
      const px = (s) => L + (s / duration) * pw;
      const py = (y) => T + ph - ((y - Y0) / (Y1 - Y0)) * ph;

      // legend
      let lx = L;
      const leg = (c, label) => {
        line(ctx, [[lx, 16], [lx + 18, 16]], { color: c, width: 3 });
        text(ctx, label, lx + 22, 21, { size: 13, weight: 600, color: col.ink });
        lx += 30 + label.length * 8.2;
      };
      leg(col.ghost, 'ระยะจริง');
      leg(col.lidar, 'LiDAR');
      leg(col.depth, 'กล้อง');

      // grid
      for (const yv of [3, 4, 5]) {
        line(ctx, [[L, py(yv)], [L + pw, py(yv)]], { color: col.line, width: 1 });
        text(ctx, `${yv}.0`, L - 6, py(yv) + 4, { size: 13, weight: 400, color: col.muted, align: 'right' });
      }
      line(ctx, [[L, T], [L, T + ph], [L + pw, T + ph]], { color: col.ink, width: 1.5 });
      const step = duration > 12 ? 2 : 2;
      for (let s = 0; s <= duration; s += step) text(ctx, String(s), px(s), T + ph + 15, { size: 13, weight: 400, color: col.muted, align: 'center' });
      text(ctx, 'เวลา (วิ)', L + pw / 2, T + ph + 29, { size: 13, weight: 600, color: col.ink, align: 'center' });
      ctx.save();
      ctx.translate(13, T + ph / 2);
      ctx.rotate(-Math.PI / 2);
      text(ctx, 'ระยะ (ม.)', 0, 0, { size: 13, weight: 600, color: col.ink, align: 'center' });
      ctx.restore();

      // samples (12 Hz)
      const n = Math.floor(t * 12);
      const lid = [];
      const cam = [];
      let firstBad = -1;
      for (let i = 0; i <= n; i++) {
        const s = i / 12;
        const l = GLARE.truth + lidarErr(s);
        const c = GLARE.truth + camErr(s, variant);
        lid.push([px(s), py(Math.max(Y0, Math.min(Y1, l)))]);
        cam.push([px(s), py(Math.max(Y0, Math.min(Y1, c)))]);
        if (Math.abs(l - c) > GLARE.thr) {
          if (firstBad < 0) firstBad = s;
          rect(ctx, px(s), T, Math.max(1, pw / (duration * 12)), ph, { fill: withAlpha(col.danger, 0.14) });
        }
      }
      line(ctx, [[px(0), py(GLARE.truth)], [px(duration), py(GLARE.truth)]], { color: col.ghost, width: 2.5, dash: [6, 4] });
      line(ctx, lid, { color: col.lidar, width: 2.5 });
      line(ctx, cam, { color: col.depth, width: 2.5 }); // camera on top: it stays readable over the LiDAR spikes
      if (firstBad >= 0) text(ctx, 'ต่างกันเกินเกณฑ์', px(firstBad) + 4, T + 15, { size: 13, weight: 700, color: col.danger, bg: withAlpha(col.surface, 0.9), pad: 2 });
      if (lid.length) {
        const p = lid[lid.length - 1];
        circle(ctx, p[0], p[1], 4, { fill: col.lidar });
        const q = cam[cam.length - 1];
        circle(ctx, q[0], q[1], 4, { fill: col.depth });
      }

      // source strip
      const sy = T + ph + 40;
      const segs = both
        ? [[0, 3, 'ใช้กล้อง', col.depth], [3, 10, 'ใช้ล้อ + IMU (ช่วงสั้น)', col.warn], [10, 12, 'หยุด', col.danger]]
        : [[0, 4, 'ใช้ LiDAR', col.lidar], [4, 14, 'ใช้กล้อง', col.depth]];
      text(ctx, 'ใช้ค่าจาก', 4, sy - 3, { size: 13, weight: 600, color: col.muted });
      for (const [a, b, label, c] of segs) {
        if (t <= a) continue;
        const e = Math.min(t, b);
        const x0 = px(a), x1 = px(e);
        rect(ctx, x0, sy, x1 - x0, stripH - 8, { fill: withAlpha(c, 0.35), stroke: c, width: 1.5, radius: 5 });
        if (x1 - x0 > 60) text(ctx, label, (x0 + x1) / 2, sy + 14, { size: 13, weight: 700, color: col.ink, align: 'center', maxWidth: x1 - x0 - 6 });
      }

      if (both) {
        const by = sy + stripH + 6;
        const d = budget(t);
        text(ctx, `วิ่งโดยไม่มีจุดอ้างอิง ${d.toFixed(1)} / ${GLARE.budget.toFixed(1)} ม. (ตัวอย่าง)`, 4, by + 4, { size: 13, weight: 600, color: col.ink });
        bar(ctx, 4, by + 12, w - 8, 12, d / GLARE.budget, { color: d >= GLARE.budget ? col.danger : col.warn, bg: col.line });
      }
    },
  };
}
