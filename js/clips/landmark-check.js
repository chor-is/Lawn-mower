// landmark-check.js (T3): 2D clip, variants 'slip' (wheel odometry runs ahead of the real car) and 'hole' (car stalls, time-based
// arrival is wrong). 12 s each. Numbers are illustrative: the slip lag 1.6 m is "(ตัวอย่าง)" (SLIP_LAG, also used by the 3D scene p2-3-b).

import { text, circle, line, rect, arrow, mower2d, tree2d, fitBounds, withAlpha } from './draw2d.js';
import { seg, easeInOut, pulse, lerp } from '../core/anim.js';

const TAN_HALF_FOV = Math.tan(Math.PI / 6);

export const SLIP_LAG = 1.6; // example slip lag (m), shared with the 3D scene p2-3-b

function slip() {
  const tree = { x: 7, z: 0 };
  const laneZ = 4;
  const x0 = 1.5;
  const LAG = SLIP_LAG;
  const win = { xMin: -0.5, xMax: 10, zMin: -1.6, zMax: 5.4 };
  const real = (t) => (t < 4 ? x0 + ((tree.x - LAG - x0) * t) / 4 : t < 9 ? tree.x - LAG : lerp(tree.x - LAG, tree.x, easeInOut(seg(t, 9, 12))));
  const ghost = (t) => (t < 4 ? x0 + ((tree.x - x0) * t) / 4 : t < 7 ? tree.x : t < 9 ? lerp(tree.x, tree.x - LAG, easeInOut(seg(t, 7, 9))) : real(t));
  return {
    duration: 12,
    posterAtEnd: true,
    title: 'พื้นลื่น: ล้อบอกว่าถึง แต่กล้องบอกว่ายัง',
    aspect: 0.95,
    draw(ctx, t, w, h, col) {
      const topH = Math.round(h * 0.46);
      const tf = fitBounds(win, w, topH, 6);
      const xr = real(t);
      const xg = ghost(t);
      const dx = tree.x - xr;

      text(ctx, t < 4 ? 'ล้อหมุนฟรี ระยะที่นับจากล้อเกินจริง' : t < 7 ? 'กล้องซ้ายเทียบกับแผนที่' : t < 9 ? 'เชื่อต้นไม้ แก้ตำแหน่งกลับ' : 'วิ่งต่อจนต้นอยู่กลางภาพ', w / 2, 20, { size: 15, weight: 700, align: 'center', color: col.ink, maxWidth: w - 10 });

      // top view
      line(ctx, [[tf.x(win.xMin), tf.y(laneZ)], [tf.x(win.xMax), tf.y(laneZ)]], { color: col.line, width: 2, dash: [6, 5] });
      tree2d(ctx, tf.x(tree.x), tf.y(tree.z), Math.max(7, tf.len(0.35)), { state: 'tree' });
      text(ctx, 'ต้นไม้ในแผนที่', tf.x(tree.x) + 14, tf.y(tree.z) + 5, { size: 13, weight: 600, color: col.ink });
      // ghost (wheel odometry belief)
      mower2d(ctx, tf.x(xg), tf.y(laneZ), 0, tf.s, { ghost: true });
      text(ctx, 'ล้อบอก', tf.x(xg), tf.y(laneZ) + tf.len(0.9) + 12, { size: 13, weight: 600, color: col.muted, align: 'center' });
      // real car with left camera cone
      mower2d(ctx, tf.x(xr), tf.y(laneZ), 0, tf.s, { depthCone: true, coneLen: 4.6 });
      text(ctx, 'รถจริง', tf.x(xr) - tf.len(0.9), tf.y(laneZ) + tf.len(0.9) + 12, { size: 13, weight: 700, color: col.ink, align: 'center' });
      if (t >= 4 && t < 12) {
        line(ctx, [[tf.x(xr), tf.y(laneZ)], [tf.x(tree.x), tf.y(tree.z)]], { color: col.depth, width: 2 });
        if (t < 9) {
          const yd = tf.y(2.1);
          arrow(ctx, tf.x(xr), yd, tf.x(tree.x), yd, { color: col.danger, width: 2, head: 7 });
          text(ctx, `${dx.toFixed(1)} ม.`, (tf.x(xr) + tf.x(tree.x)) / 2, yd - 6, { size: 13, weight: 700, color: col.danger, align: 'center', bg: withAlpha(col.surface, 0.9), pad: 2 });
        }
      }
      if (t >= 7 && t < 9.5) {
        const yc = tf.y(laneZ) - tf.len(0.9);
        arrow(ctx, tf.x(tree.x), yc, tf.x(tree.x - LAG), yc, { color: col.danger, width: 2.5, head: 8 });
        text(ctx, 'แก้ตำแหน่ง', (tf.x(tree.x) + tf.x(tree.x - LAG)) / 2, yc - 6, { size: 13, weight: 700, color: col.danger, align: 'center', bg: withAlpha(col.surface, 0.9), pad: 2 });
      }

      // measured mismatch text
      if (t >= 4 && t < 9) {
        text(ctx, `แผนที่: ต้นควรอยู่กลางภาพ\nกล้อง: ต้นอยู่ข้างหน้า ${LAG.toFixed(1)} ม. (ตัวอย่าง)`, 8, 40, { size: 13, weight: 600, color: col.ink, baseline: 'top', bg: withAlpha(col.surface, 0.9), pad: 4 });
      }

      // camera strip (left camera image)
      const sy = topH + 14;
      const sh = Math.round(h * 0.24);
      const sx = 10;
      const sw = w - 20;
      text(ctx, 'ภาพจากกล้องซ้าย', sx, sy - 3, { size: 13, weight: 700, color: col.depth });
      rect(ctx, sx, sy, sw, sh, { fill: withAlpha(col.depth, 0.08), stroke: col.depth, width: 1.5, radius: 6 });
      rect(ctx, sx + 1, sy + sh * 0.7, sw - 2, sh * 0.3 - 1, { fill: withAlpha(col.grass, 0.35) });
      line(ctx, [[sx + sw / 2, sy], [sx + sw / 2, sy + sh]], { color: col.muted, width: 1.5, dash: [4, 4] });
      const k = Math.max(-1, Math.min(1, dx / 4 / TAN_HALF_FOV));
      const tx = sx + sw / 2 + k * (sw / 2) * 0.9;
      rect(ctx, tx - 9, sy + sh * 0.1, 18, sh * 0.78, { fill: col.trunk, stroke: col.ink, width: 1.5, radius: 3 });
      text(ctx, 'ขวาของภาพ = หน้ารถ', sx + sw - 6, sy + sh + 16, { size: 13, weight: 400, color: col.muted, align: 'right' });
      text(ctx, 'กลางภาพ', sx + sw / 2, sy + sh + 16, { size: 13, weight: 400, color: col.muted, align: 'center' });
      if (t >= 11.2) {
        text(ctx, 'ถึงจริง', sx + 6, sy + sh + 16, { size: 14, weight: 700, color: col.brand, bg: col.lime, pad: 4 });
      }

      text(ctx, 'ต้องรู้ก่อนว่าต้นนี้คือต้นไหนในแผนที่\nจึงใช้ยืนยันได้', w / 2, h - 30, { size: 13, weight: 600, color: col.ink, align: 'center', maxWidth: w - 12 });
    },
  };
}

function hole() {
  const D = 1; // normalised distance to the tree
  const TE = 5.5; // expected arrival (s)
  const T_STALL0 = 2.5;
  const T_ARR = 9;
  const xe = (t) => D * Math.min(1, t / TE);
  const xr = (t) => (t < T_STALL0 ? (D * t) / TE : t < TE ? (D * T_STALL0) / TE : lerp((D * T_STALL0) / TE, D, easeInOut(seg(t, TE, T_ARR))));
  return {
    duration: 12,
    posterAtEnd: true,
    title: 'ตกหลุม: เวลาไม่ใช่ตัวตัดสิน',
    aspect: 1.25,
    draw(ctx, t, w, h, col) {
      const L = 96, R = 18;
      const pw = w - L - R;
      const px = (d) => L + (d / 1.3) * pw;
      const y1 = Math.round(h * 0.22);
      const y2 = Math.round(h * 0.44);
      const yw = y2 + 56;

      text(ctx, 'เปรียบเทียบเวลาที่คาด กับสิ่งที่เกิดจริง', w / 2, 20, { size: 15, weight: 700, align: 'center', color: col.ink, maxWidth: w - 10 });

      const track = (y, label, d, stalled, trailColor) => {
        text(ctx, label, 10, y + 5, { size: 14, weight: 700, color: col.ink });
        line(ctx, [[px(0), y], [px(1.3), y]], { color: col.line, width: 3 });
        line(ctx, [[px(0), y], [px(d), y]], { color: trailColor, width: 4 });
        tree2d(ctx, px(D), y, 9, { state: 'tree' });
        circle(ctx, px(d), y, 7, { fill: col.brand, stroke: col.lime, width: 2 });
        if (stalled) circle(ctx, px(d), y, 11 + 5 * pulse(t, 0.9), { stroke: col.warn, width: 2.5 });
      };
      track(y1, 'คาดการณ์', xe(t), false, col.ghost);
      const stalled = t >= T_STALL0 && t < TE;
      track(y2, 'จริง', xr(t), stalled, stalled ? col.warn : col.brand);
      text(ctx, `เวลา ${t.toFixed(1)} วิ`, w - R, y1 - 16, { size: 13, weight: 600, color: col.muted, align: 'right' });

      if (t >= TE) text(ctx, 'ถึงตามเวลาที่คาด', px(D), y1 - 18, { size: 13, weight: 700, color: col.muted, align: 'center', bg: withAlpha(col.surface, 0.9), pad: 3 });
      if (stalled) text(ctx, 'ติดหลุม ล้อหมุนแต่รถไม่ไป', px(xr(t)), y2 - 20, { size: 13, weight: 700, color: col.warn, align: 'center', bg: withAlpha(col.surface, 0.9), pad: 3 });
      if (t >= TE && t < T_ARR) text(ctx, 'เวลาหมดแล้ว แต่ยังไม่เจอต้นไม้', px(0.5), y2 + 30, { size: 13, weight: 700, color: col.danger, align: 'center' });
      if (t >= T_ARR) text(ctx, 'เจอต้นไม้ในช่วงที่ยอมรับ → ยืนยัน', px(0.5), y2 + 30, { size: 13, weight: 700, color: col.brand, align: 'center' });

      // acceptance window 90-115 % of the expected distance
      const a = px(0.9), b = px(1.15);
      rect(ctx, a, yw, b - a, 14, { fill: withAlpha(col.lidar, 0.35), stroke: col.lidar, width: 1.5, radius: 4 });
      text(ctx, '90%', a, yw + 30, { size: 13, weight: 600, color: col.muted, align: 'center' });
      text(ctx, '115%', b, yw + 30, { size: 13, weight: 600, color: col.muted, align: 'center' });
      text(ctx, 'ช่วงที่ยอมรับ', (a + b) / 2, yw - 5, { size: 13, weight: 700, color: col.ink, align: 'center' });
      text(ctx, 'เกิน 115% ยังไม่เจอ = หยุด แจ้งคน (ตัวอย่าง)', px(1.3), yw + 52, { size: 13, weight: 400, color: col.muted, align: 'right' });

      if (t >= 9.5) {
        text(ctx, 'ยืนยันด้วยต้นไม้ ไม่ใช่ด้วยเวลา', w / 2, h - 12, { size: 15, weight: 700, color: col.ink, align: 'center', maxWidth: w - 10 });
      }
    },
  };
}

export default function landmarkCheck({ variant = 'slip' } = {}) {
  return variant === 'hole' ? hole() : slip();
}
