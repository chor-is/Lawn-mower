// return-check.js (T4) - clip for p2-8 (variants ok | offset), 10 s.
//  - ok:     bar chart of the end error of 5 runs (illustrative values), threshold line, newest bar grows in green "ผ่าน".
//  - offset: decision flow "วัด UWB -> คลาด > เกณฑ์? -> ขยับเข้าหา -> วัดซ้ำ -> ผ่าน · บันทึก" lighting up in order,
//            with the dimmed alternative branch "ยังไม่ผ่าน / บีคอนขัดกัน -> หยุด แจ้งคน".
// Also exports the numbers shared with js/part2/p2-8-return.js (THRESHOLD, RUNS) so the 3D scene and the clip agree.
// Pure function of t (no clock, no randomness).

import { line, rect, text, withAlpha } from './draw2d.js';
import { chip, wrapped, wrappedHeight } from './p2b-kit.js';
import { clamp, easeInOut, seg } from '../core/anim.js';

export const THRESHOLD = 0.30; // m (illustrative)
export const RUNS = [0.11, 0.09, 0.16, 0.12, 0.13]; // m (illustrative); the last one is the newest run

const TITLES = {
  ok: 'คลาดตอนกลับถึงจุดเริ่ม ย้อนหลัง 5 รอบ (ตัวอย่าง)',
  offset: 'ขั้นตอนเมื่อกลับมาแล้วไม่ตรงจุดเริ่ม',
};

const FOOTER_OK = 'บันทึกค่าคลาดของทุกรอบไว้ใช้ปรับค่าในรอบถัดไป ค่าในภาพเป็นตัวอย่าง';
const FLOW = ['วัด UWB', 'คลาด > เกณฑ์?', 'ขยับเข้าหา', 'วัดซ้ำ', 'ผ่าน · บันทึก'];
const FLOW_AT = [0.8, 2.4, 4.2, 6.0, 7.8];
const FLOW_NOTE = [null, '0.60 > 0.30 ม.\n(ตัวอย่าง)', 'ค่อยๆ ขยับเข้าหา', '0.08 ม.\n(ตัวอย่าง)', 'จดว่าต้องแก้ 0.6 ม.'];
const ALT = 'ยังไม่ผ่าน / บีคอนขัดกัน → หยุด แจ้งคน';

// ------------------------------------------------------------------ variant: ok

function drawOk(ctx, t, w, h, col) {
  const pad = 12;
  const W = w - pad * 2;
  const fH = wrappedHeight(ctx, FOOTER_OK, W, 13, 600);
  const left = pad + 38;
  const top = pad + 8;
  const bottom = h - pad - fH - 12 - 38; // room for the x labels
  const right = w - pad;
  const chartH = Math.max(80, bottom - top);
  const yMax = 0.4;
  const yv = (v) => top + chartH - (chartH * v) / yMax;

  rect(ctx, pad, pad - 4, W, h - pad * 2 - fH - 6, { fill: col.surface, stroke: col.line, radius: 8 });

  // y axis gridlines
  for (const v of [0, 0.1, 0.2, 0.3, 0.4]) {
    line(ctx, [[left, yv(v)], [right - 4, yv(v)]], { color: withAlpha(col.line, v === 0 ? 1 : 0.7), width: v === 0 ? 2 : 1 });
    text(ctx, v.toFixed(1), left - 6, yv(v), { size: 13, weight: 600, color: col.muted, align: 'right', baseline: 'middle' });
  }
  text(ctx, 'ม.', left - 6, yv(0) + 18, { size: 13, weight: 600, color: col.muted, align: 'right' });

  const n = RUNS.length;
  const slot = (right - 8 - left) / n;
  const bw = Math.min(46, slot * 0.58);
  const thrK = seg(t, 4, 5);

  for (let i = 0; i < n; i++) {
    const newest = i === n - 1;
    const cx = left + slot * i + slot / 2;
    const k = newest ? easeInOut(seg(t, 5.4, 7.4)) : easeInOut(seg(t, 0.4 + i * 0.7, 1.1 + i * 0.7));
    const v = RUNS[i] * k;
    const c = newest ? col.lidar : withAlpha(col.muted, 0.55);
    if (k > 0.001) rect(ctx, cx - bw / 2, yv(v), bw, Math.max(1, yv(0) - yv(v)), { fill: c, radius: 4 });
    if (k > 0.35) {
      ctx.save();
      ctx.globalAlpha = clamp((k - 0.35) / 0.4, 0, 1);
      text(ctx, v.toFixed(2), cx, yv(v) - 6, { size: 13, weight: 700, color: newest ? col.ink : col.muted, align: 'center' });
      ctx.restore();
    }
    text(ctx, `รอบ ${i + 1}`, cx, yv(0) + 18, { size: 13, weight: 700, color: newest ? col.ink : col.muted, align: 'center' });
    if (newest) text(ctx, 'ล่าสุด', cx, yv(0) + 34, { size: 13, weight: 700, color: col.lidar, align: 'center' });
  }

  // threshold line draws from the left
  if (thrK > 0) {
    const x1 = left + (right - 4 - left) * thrK;
    line(ctx, [[left, yv(THRESHOLD)], [x1, yv(THRESHOLD)]], { color: col.danger, width: 2.5, dash: [7, 5] });
    if (thrK > 0.6) {
      ctx.save();
      ctx.globalAlpha = clamp((thrK - 0.6) / 0.4, 0, 1);
      text(ctx, 'เกณฑ์ (ตัวอย่าง) 0.30 ม.', right - 8, yv(THRESHOLD) - 7, { size: 13, weight: 700, color: col.danger, align: 'right', bg: withAlpha(col.surface, 0.9), pad: 3 });
      ctx.restore();
    }
  }

  // verdict on the newest bar
  const pass = easeInOut(seg(t, 7.4, 8.2));
  if (pass > 0) {
    const cx = left + slot * (n - 1) + slot / 2;
    const bx = cx - 38;
    const by = yv(THRESHOLD) + (yv(0) - yv(THRESHOLD)) * 0.12 + 6;
    ctx.save();
    ctx.globalAlpha = pass;
    rect(ctx, bx, by, 76, 28, { fill: col.lidar, radius: 14 });
    text(ctx, 'ผ่าน', cx, by + 14, { size: 15, weight: 800, color: '#ffffff', align: 'center', baseline: 'middle' });
    ctx.restore();
  }

  wrapped(ctx, FOOTER_OK, pad, h - pad - fH + 2, W, { size: 13, weight: 600, color: col.muted });
}

// ------------------------------------------------------------------ variant: offset

function drawOffset(ctx, t, w, h, col) {
  const pad = 12;
  const W = w - pad * 2;
  const altW = W;
  const altH = wrappedHeight(ctx, ALT, altW - 24, 14, 700) + 18;
  const n = FLOW.length;
  const gap = 20;
  const boxH = clamp((h - pad * 2 - altH - 16 - gap * (n - 1)) / n, 30, 46);
  const boxW = Math.min(W * 0.58, 230);
  const bx = pad + 4;
  const noteX = bx + boxW + 14;
  const noteW = w - pad - noteX;

  let idx = -1;
  for (let i = 0; i < n; i++) if (t >= FLOW_AT[i]) idx = i;

  for (let i = 0; i < n; i++) {
    const y = pad + i * (boxH + gap);
    const state = i === idx ? 'active' : (i < idx ? 'done' : 'idle');
    const tone = i === n - 1 ? 'lidar' : (i === 1 ? 'warn' : 'brand');
    chip(ctx, bx, y, boxW, boxH, FLOW[i], col, { state, tone, size: 14 });
    if (i < n - 1) {
      const lit = i < idx;
      const ax = bx + boxW / 2;
      const y0 = y + boxH + 2;
      const y1 = y + boxH + gap - 3;
      line(ctx, [[ax, y0], [ax, y1]], { color: lit ? col.brand : col.line, width: 2.5 });
      line(ctx, [[ax - 5, y1 - 6], [ax, y1], [ax + 5, y1 - 6]], { color: lit ? col.brand : col.line, width: 2.5 });
    }
    const note = FLOW_NOTE[i];
    if (note && state !== 'idle' && noteW > 60) {
      ctx.save();
      ctx.globalAlpha = clamp((t - FLOW_AT[i]) / 0.4, 0, 1);
      wrapped(ctx, note, noteX, y + boxH / 2 - 9, noteW, { size: 13, weight: 700, color: i === 1 ? col.danger : col.ink });
      ctx.restore();
    }
  }

  // alternative branch, always dimmed (brighter a little while "วัดซ้ำ" is the active step)
  const ay = pad + n * (boxH + gap) - gap + 14;
  const altIn = idx >= 3 ? 0.6 : 0.35; // dimmed always; a little less dim while "วัดซ้ำ" is on
  ctx.save();
  ctx.globalAlpha = altIn;
  line(ctx, [[bx + boxW * 0.2, pad + 3 * (boxH + gap) + boxH + 2], [bx + boxW * 0.2, ay - 2]], { color: col.danger, width: 2, dash: [5, 4] });
  rect(ctx, pad, ay, altW, altH, { fill: withAlpha(col.danger, 0.1), stroke: col.danger, width: 1.5, radius: 10, dash: [6, 4] });
  wrapped(ctx, ALT, pad + 12, ay + 9, altW - 24, { size: 14, weight: 700, color: col.ink });
  ctx.restore();
}

export default function returnCheck({ variant = 'ok' } = {}) {
  const draw = variant === 'offset' ? drawOffset : drawOk;
  return { posterAtEnd: true, duration: 10, aspect: variant === 'offset' ? 0.95 : 1.0, title: TITLES[variant] || TITLES.ok, draw };
}
