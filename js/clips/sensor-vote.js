// sensor-vote.js (T4) - clip for p2-7 (variants normal | encoder | deadwheel | motor), 12 s.
//
// NOTES:
//  - Also exports the data and the vote rule used by js/part2/p2-7-fusion.js (SENSORS, VOTE_CASES, vote) so the 3D HUD and the
//    clip always agree. Rule (TASKS T4): median of the 4 values; outlier if |v - median| > max(0.3 m, 5% of median);
//    fused = weighted mean of the rest (weights: ล้ออิสระ 1.5, ล้อขับ 1.0, มอเตอร์ 0.5, IMU 0.3). All values are illustrative.

import { rect, text, withAlpha } from './draw2d.js';
import { wrapped, wrappedHeight } from './p2b-kit.js';
import { clamp, easeInOut, seg } from '../core/anim.js';

export const SENSORS = [
  { key: 'imu', label: 'IMU', w: 0.3 },
  { key: 'drive', label: 'ล้อขับ', w: 1.0 },
  { key: 'motor', label: 'มอเตอร์', w: 0.5 },
  { key: 'dead', label: 'ล้ออิสระ', w: 1.5 },
];

// distance (m) each sensor reports after the 10 m drive
export const VOTE_CASES = {
  normal: { imu: 9.9, drive: 10.1, motor: 9.8, dead: 10.0 },
  encoder: { imu: 10.0, drive: 12.4, motor: 9.9, dead: 10.0 },
  deadwheel: { imu: 10.0, drive: 10.1, motor: 9.9, dead: 9.2 },
  motor: { imu: 10.0, drive: 10.1, motor: 8.6, dead: 10.0 },
};

export const SLAM_DRIFT = 0.6;

export function vote(values) {
  const arr = SENSORS.map((s) => values[s.key]).sort((a, b) => a - b);
  const median = (arr[1] + arr[2]) / 2;
  const thr = Math.max(0.3, 0.05 * median);
  const outliers = {};
  let nOut = 0;
  let sw = 0;
  let sv = 0;
  for (const s of SENSORS) {
    const o = Math.abs(values[s.key] - median) > thr;
    outliers[s.key] = o;
    if (o) nOut++;
    else { sw += s.w; sv += s.w * values[s.key]; }
  }
  return { median, thr, outliers, nOut, fused: sw > 0 ? sv / sw : median };
}

const TITLES = {
  normal: 'โหวตค่าระยะ: ทุกตัวตรงกัน',
  encoder: 'โหวตค่าระยะ: ตัวนับรอบล้อผิด',
  deadwheel: 'โหวตค่าระยะ: ล้ออิสระลอย',
  motor: 'โหวตค่าระยะ: กระแสมอเตอร์หลอก',
};
const RULE = 'กติกา: หาค่ากลางของ 4 ตัว ตัวที่ต่างจากค่ากลางเกิน 5% (อย่างน้อย 0.3 ม.) ไม่นับ ที่เหลือเฉลี่ยแบบถ่วงน้ำหนัก';
const WEIGHTS = 'น้ำหนัก: ล้ออิสระ 1.5 · ล้อขับ 1.0 · มอเตอร์ 0.5 · IMU 0.3 (ตัวอย่าง)';
const FOOTER = 'ใช้ IMU วัดทิศและบอกว่ารถเคลื่อนจริงไหม ระยะจาก IMU เชื่อได้แค่ช่วงสั้น';

export default function sensorVote({ variant = 'normal' } = {}) {
  const vals = VOTE_CASES[variant] || VOTE_CASES.normal;
  const res = vote(vals);

  function draw(ctx, t, w, h, col) {
    const pad = 10;
    const W = w - pad * 2;
    const ruleH = wrappedHeight(ctx, RULE, W, 13, 600);
    const wH = wrappedHeight(ctx, WEIGHTS, W, 13, 600);
    const fH = wrappedHeight(ctx, FOOTER, W, 13, 600);
    const gap = 8;
    const chartH = Math.max(150, h - pad * 2 - ruleH - wH - fH - gap * 3);
    const rows = 7; // 4 sensors, the note line, fused + SLAM, room for the "แก้ค่าเพี้ยน" label
    const rowH = chartH / rows;
    const labW = 72;
    const valW = 58;
    const x0 = pad + labW;
    const barW = W - labW - valW;
    const maxV = 13;
    const bw = (v) => (barW * v) / maxV;
    const bh = Math.min(22, rowH * 0.62);

    rect(ctx, pad, pad, W, chartH, { fill: col.surface, stroke: col.line, radius: 8 });
    const grow = easeInOut(seg(t, 0, 6));
    const showMedian = seg(t, 6, 7);
    const outK = seg(t, 8, 9);
    const fuseK = seg(t, 10, 10.6);
    const pull = easeInOut(seg(t, 10.8, 11.8));

    // median line + tolerance band behind the bars
    if (showMedian > 0) {
      const mx = x0 + bw(res.median);
      ctx.save();
      ctx.globalAlpha = showMedian;
      rect(ctx, x0 + bw(res.median - res.thr), pad + 4, bw(res.thr * 2), rowH * 4 + 2, { fill: withAlpha(col.lidar, 0.2), stroke: withAlpha(col.lidar, 0.7), width: 1, dash: [4, 3] });
      ctx.beginPath();
      ctx.strokeStyle = col.ink;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.moveTo(mx, pad + 4);
      ctx.lineTo(mx, pad + rowH * 4);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = showMedian;
      text(ctx, 'ค่ากลางของกลุ่ม', mx, pad + rowH * 4 + 15, { size: 13, weight: 700, color: col.ink, align: 'center', bg: withAlpha(col.surface, 0.9), pad: 3 });
      ctx.restore();
    }

    SENSORS.forEach((s, i) => {
      const cy = pad + rowH * i + rowH / 2;
      const v = vals[s.key] * grow;
      const out = res.outliers[s.key] && outK > 0;
      const c = out ? col.danger : col.depth;
      text(ctx, s.label, pad + 8, cy, { size: 14, weight: 700, color: col.ink, baseline: 'middle' });
      rect(ctx, x0, cy - bh / 2, Math.max(1, bw(v)), bh, { fill: out ? c : withAlpha(c, 0.85), radius: 4 });
      text(ctx, `${v.toFixed(1)} ม.`, x0 + bw(v) + 6, cy, { size: 13, weight: 700, color: out ? col.danger : col.ink, baseline: 'middle' });
    });

    // result text between the sensor rows and the fused rows
    const noteY = pad + rowH * 4 + 15;
    if (outK > 0) {
      const anyOut = res.nOut > 0;
      ctx.save();
      ctx.globalAlpha = outK;
      text(ctx, anyOut ? 'ต่างจากกลุ่ม → ไม่นับ' : 'ทุกตัวอยู่ในแถบ → นับทั้งหมด', pad + 8, noteY, { size: 13, weight: 700, color: anyOut ? col.danger : col.ink, align: 'left', bg: withAlpha(col.surface, 0.9), pad: 3 });
      ctx.restore();
    }

    // fused bar and Visual SLAM bar
    if (fuseK > 0) {
      ctx.save();
      ctx.globalAlpha = fuseK;
      const fy = pad + rowH * 4 + rowH / 2 + 6;
      text(ctx, 'รวม', pad + 8, fy + rowH * 0.15, { size: 14, weight: 700, color: col.ink, baseline: 'middle' });
      rect(ctx, x0, fy + rowH * 0.15 - bh / 2, bw(res.fused), bh, { fill: col.brand, stroke: col.lime, width: 1.5, radius: 4 });
      text(ctx, `${res.fused.toFixed(1)} ม.`, x0 + bw(res.fused) + 6, fy + rowH * 0.15, { size: 13, weight: 700, color: col.ink, baseline: 'middle' });
      const sy = fy + rowH * 0.9;
      const slam = res.fused + SLAM_DRIFT * (1 - pull);
      text(ctx, 'Visual SLAM', pad + 8, sy, { size: 13, weight: 700, color: col.uwb, baseline: 'middle', maxWidth: labW - 6 });
      rect(ctx, x0, sy - bh / 2, bw(slam), bh, { fill: withAlpha(col.uwb, 0.8), radius: 4 });
      text(ctx, `${slam.toFixed(1)} ม.`, x0 + bw(slam) + 6, sy, { size: 13, weight: 700, color: col.uwb, baseline: 'middle' });
      if (pull < 1) {
        const ax = x0 + bw(res.fused);
        ctx.beginPath();
        ctx.strokeStyle = col.lime;
        ctx.lineWidth = 2.5;
        ctx.moveTo(x0 + bw(slam) + 2, sy - bh / 2 - 3);
        ctx.lineTo(ax, sy - bh / 2 - 3);
        ctx.stroke();
      }
      ctx.restore();
      if (pull > 0.2) text(ctx, 'แก้ค่าเพี้ยนของ SLAM', pad + W - 8, pad + chartH - 8, { size: 13, weight: 700, color: col.ink, align: 'right' });
    }

    // footer blocks
    let y = pad + chartH + gap;
    y += wrapped(ctx, RULE, pad, y, W, { size: 13, weight: 600, color: col.ink });
    y += gap;
    if (fuseK > 0) wrapped(ctx, WEIGHTS, pad, y, W, { size: 13, weight: 600, color: col.muted });
    y += wH + gap;
    wrapped(ctx, FOOTER, pad, y, W, { size: 13, weight: 600, color: col.muted });
  }

  return { posterAtEnd: true, duration: 12, aspect: 0.78, title: TITLES[variant] || TITLES.normal, draw };
}

export { clamp };
