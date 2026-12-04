// bump-sequence.js (T4) - clip for p2-6 (variants hit | repeat | wire), 10 s.
// Top: side sketch of bumper + spring + roller switch. Middle: 4 normally-closed switches in series -> ESP32 input.
// Bottom: action chips ("หยุด -> ถอย -> เลี้ยว -> อ้อม -> ไปต่อ" / "... -> ชนซ้ำ -> หยุดรอคน" / "สายขาด -> หยุด").

import { circle, line, rect, text } from './draw2d.js';
import { chip, wrapped } from './p2b-kit.js';
import { clamp, easeInOut, seg } from '../core/anim.js';

const TITLES = {
  hit: 'กันชนโดน: ESP32 สั่งอะไรต่อ',
  repeat: 'ชนซ้ำ: ไม่พยายามดันไปเอง',
  wire: 'สายสวิตช์ขาด: จบที่การหยุด',
};

// chips: [label, time it becomes active, tone]
const CHIPS = {
  hit: [['หยุด', 2.6, 'danger'], ['ถอย', 4.0, 'brand'], ['เลี้ยว', 5.5, 'brand'], ['อ้อม', 7.0, 'brand'], ['ไปต่อ', 8.5, 'brand']],
  repeat: [['หยุด', 2.0, 'danger'], ['ถอย', 3.2, 'brand'], ['เลี้ยว', 4.2, 'brand'], ['อ้อม', 5.2, 'brand'], ['ชนซ้ำ', 6.8, 'danger'], ['หยุดรอคน', 7.6, 'danger']],
  wire: [['สายขาด', 2.4, 'danger'], ['หยุด', 3.4, 'danger']],
};

// bumper push 0..1 at clip time t
function pushAt(variant, t) {
  const pulse = (a, b, c, d) => easeInOut(seg(t, a, b)) - easeInOut(seg(t, c, d));
  if (variant === 'hit') return pulse(2, 2.4, 3.6, 4.2);
  if (variant === 'repeat') return pulse(1.5, 1.9, 2.6, 3.2) + pulse(6.5, 6.9, 8.4, 8.5) ;
  return 0;
}

export default function bumpSequence({ variant = 'hit' } = {}) {
  const chips = CHIPS[variant] || CHIPS.hit;

  function draw(ctx, t, w, h, col) {
    const pad = 10;
    const W = w - pad * 2;
    const push = clamp(pushAt(variant, t), 0, 1);
    const cutAt = variant === 'wire' ? 2.0 : Infinity;
    const cut = t >= cutAt;
    const hitOpen = push > 0.5;
    const open = hitOpen || (variant === 'wire' && t >= 2.4);
    const loopCol = open ? col.danger : col.lidar;

    // ---------------- top: side sketch
    const topH = Math.max(110, h * 0.32);
    rect(ctx, pad, pad, W, topH, { fill: col.surface, stroke: col.line, radius: 8 });
    text(ctx, 'ด้านข้างของกันชน', pad + 8, pad + 18, { size: 13, weight: 700, color: col.muted });
    const cy = pad + topH * 0.58;
    const bodyX = pad + 14;
    const bodyW = W * 0.34;
    const bodyH = topH * 0.5;
    rect(ctx, bodyX, cy - bodyH / 2, bodyW, bodyH, { fill: col.brand, stroke: col.lime, width: 1.5, radius: 6 });
    text(ctx, 'ตัวรถ', bodyX + bodyW / 2, cy, { size: 13, weight: 700, color: col.cream, align: 'center', baseline: 'middle' });
    const gap0 = W * 0.2;
    const gap = gap0 * (1 - 0.7 * push);
    const barX = bodyX + bodyW + gap;
    const barW = 10;
    // spring (zigzag) between body and bar
    const sx0 = bodyX + bodyW;
    const sx1 = barX;
    const zig = [];
    const nz = 8;
    for (let i = 0; i <= nz; i++) zig.push([sx0 + (sx1 - sx0) * (i / nz), cy + (i === 0 || i === nz ? 0 : (i % 2 ? -7 : 7))]);
    line(ctx, zig, { color: col.muted, width: 2 });
    rect(ctx, barX, cy - bodyH * 0.55, barW, bodyH * 1.1, { fill: '#2a2f2c', stroke: col.lime, width: 1.5, radius: 3 });
    // roller switch on the body, lever touches the bar rod
    const swY = cy - bodyH * 0.38;
    const swX = bodyX + bodyW - 26;
    rect(ctx, swX, swY - 9, 22, 18, { fill: col.cream, stroke: col.ink, width: 1.5, radius: 3 });
    const leverEnd = [barX - 4 + (hitOpen ? 3 : 0), swY];
    line(ctx, [[swX + 22, swY], [swX + 22 + 6, swY - (hitOpen ? 8 : 0)], leverEnd], { color: hitOpen ? col.danger : col.ink, width: 2.5 });
    circle(ctx, swX + 22 + 6, swY - (hitOpen ? 8 : 0), 4, { fill: hitOpen ? col.danger : col.muted });
    if (hitOpen) circle(ctx, swX + 11, swY, 14, { stroke: col.danger, width: 2, dash: [3, 3] });
    // obstacle pushing the bar
    if (variant !== 'wire') {
      const ox = barX + barW + 16 - push * 4;
      circle(ctx, ox, cy, 14, { fill: '#6b4a2f', stroke: col.ink, width: 1.5 });
    }
    // labels
    text(ctx, 'กันชน', barX + barW / 2, pad + topH - 8, { size: 13, weight: 700, color: col.ink, align: 'center' });
    text(ctx, 'สปริง', barX - 24, pad + topH - 8, { size: 13, weight: 600, color: col.muted, align: 'right' });
    text(ctx, 'สวิตช์ลูกกลิ้ง', swX + 24, swY - 14, { size: 13, weight: 600, color: col.ink, align: 'right' });
    if (variant !== 'wire') {
      const lx = barX + barW + 36;
      text(ctx, push > 0.5 ? 'ดันกันชนเข้า' : 'ของขวาง', lx, cy + 5, { size: 13, weight: 700, color: col.ink });
    }

    // ---------------- middle: circuit
    const y0 = pad + topH + 10;
    const midH = Math.max(110, h * 0.28);
    rect(ctx, pad, y0, W, midH, { fill: col.surface, stroke: col.line, radius: 8 });
    text(ctx, 'วงจรสวิตช์ปกติปิด 4 ตัวต่ออนุกรม', pad + 8, y0 + 18, { size: 13, weight: 700, color: col.muted });
    const ex = pad + 12;
    const ew = Math.min(70, W * 0.2);
    const eh = midH * 0.42;
    const ey = y0 + midH * 0.34;
    rect(ctx, ex, ey, ew, eh, { fill: col.brand, stroke: col.lime, width: 1.5, radius: 6 });
    text(ctx, 'ESP32', ex + ew / 2, ey + eh / 2, { size: 13, weight: 700, color: col.cream, align: 'center', baseline: 'middle' });
    const topY = ey + eh * 0.28;
    const botY = ey + eh * 0.78;
    const loopX0 = ex + ew;
    const loopX1 = pad + W - 14;
    const sw = 28;
    const nSw = 4;
    const span = loopX1 - loopX0 - 30;
    const swXs = [];
    for (let i = 0; i < nSw; i++) swXs.push(loopX0 + 26 + (span - sw) * (i / (nSw - 1)));
    // wire: ESP32 -> top line through switches -> right edge -> bottom line back
    const wlw = 3;
    const pts = [[loopX0, topY], [loopX1, topY], [loopX1, botY], [loopX0, botY]];
    line(ctx, pts, { color: loopCol, width: wlw });
    for (let i = 0; i < nSw; i++) {
      const x = swXs[i];
      const opened = hitOpen && i === 1;
      rect(ctx, x, topY - 11, sw, 22, { fill: col.surface, stroke: opened ? col.danger : col.ink, width: 2, radius: 4 });
      line(ctx, [[x + 4, topY + 2], [x + sw - 4, opened ? topY - 8 : topY + 2]], { color: opened ? col.danger : col.ink, width: 2.5 });
      text(ctx, String(i + 1), x + sw / 2, topY + 28, { size: 13, weight: 700, color: col.muted, align: 'center' });
    }
    if (cut) {
      const cx = (swXs[1] + swXs[2] + sw) / 2 + 4;
      rect(ctx, cx - 14, topY - 4, 28, 8, { fill: col.surface });
      line(ctx, [[cx - 10, topY + 8], [cx + 10, topY - 8]], { color: col.danger, width: 3 });
      circle(ctx, cx, topY, 3, { fill: col.danger });
    }
    const stateTxt = open ? 'ESP32 อ่านได้: เปิด → ถือว่าโดนชน' : 'ESP32 อ่านได้: ปิด (ปกติ)';
    text(ctx, stateTxt, pad + 12, y0 + midH - 10, { size: 14, weight: 700, color: open ? col.danger : col.ink, maxWidth: W - 24 });

    // ---------------- bottom: chips
    let y = y0 + midH + 12;
    const cw = [];
    ctx.save();
    ctx.font = '700 13px "Noto Sans Thai", system-ui, sans-serif';
    for (const c of chips) cw.push(ctx.measureText(c[0]).width + 22);
    ctx.restore();
    let x = pad;
    const ch = 30;
    const arrowW = 16;
    let idx = -1;
    for (let i = 0; i < chips.length; i++) if (t >= chips[i][1]) idx = i;
    for (let i = 0; i < chips.length; i++) {
      if (x + cw[i] > pad + W && x > pad) { x = pad; y += ch + 8; }
      const state = i === idx ? 'active' : (i < idx ? 'done' : 'idle');
      chip(ctx, x, y, cw[i], ch, chips[i][0], col, { state, tone: chips[i][2] });
      x += cw[i];
      if (i < chips.length - 1) {
        text(ctx, '→', x + arrowW / 2, y + ch / 2, { size: 14, weight: 700, color: col.muted, align: 'center', baseline: 'middle' });
        x += arrowW;
      }
    }
    y += ch + 10;
    const note = variant === 'hit' ? 'โดนชนที่จุดที่กล้องมองไม่เห็น เช่นตอไม้ในหญ้า'
      : variant === 'repeat' ? 'ถ้าอ้อมแล้วยังชนอีก แปลว่าทางนั้นไปต่อไม่ได้'
        : 'สายขาดมีผลเหมือนโดนชน จึงหยุดไว้ก่อน';
    if (y + 20 < h) wrapped(ctx, note, pad, y, W, { size: 13, weight: 600, color: col.muted });
  }

  return { posterAtEnd: true, duration: 10, aspect: 0.88, title: TITLES[variant] || TITLES.hit, draw };
}

