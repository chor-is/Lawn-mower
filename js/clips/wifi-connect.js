// wifi-connect.js (T2): phone connects to the ESP32 Wi-Fi and opens the setup page (PLAN p1-2-a, 10 s).
// The phone is drawn on the canvas; sizes follow the canvas width so text stays >= 13 px.

import { text, rect, circle, line, withAlpha } from './draw2d.js';
import { seg, easeInOut, clamp } from '../core/anim.js';

const URL_TEXT = '192.168.4.1';
const MENU = ['ตรวจต้นไม้', 'เขตแดง', 'ระยะปลูก', 'ดูแผนที่'];

export default function wifiConnect() {
  return {
    duration: 10,
    title: 'เชื่อมต่อ Wi-Fi ของรถ แล้วเปิดแอป',
    aspect: 0.9,
    posterAtEnd: true,
    draw(ctx, t, w, h, col) {
      const pw = Math.min(h * 0.46, w * 0.5);
      const ph = pw * 2;
      const slide = easeInOut(seg(t, 8, 8.8));
      const px = (w - pw) / 2 - slide * ((w - pw) / 2 - w * 0.04);
      const py = (h - ph) / 2;
      const pad = pw * 0.07;

      // phone body
      rect(ctx, px, py, pw, ph, { fill: '#1d2b24', radius: pw * 0.13 });
      const sx = px + pw * 0.04;
      const sy = py + pw * 0.04;
      const sw = pw * 0.92;
      const sh = ph - pw * 0.08;
      rect(ctx, sx, sy, sw, sh, { fill: col.surface, radius: pw * 0.1 });

      ctx.save();
      ctx.beginPath();
      ctx.rect(sx, sy, sw, sh);
      ctx.clip();

      const th = Math.max(13, Math.round(pw * 0.075));

      if (t < 4) {
        // --- Wi-Fi settings list ---
        text(ctx, 'การตั้งค่า Wi-Fi', sx + pad, sy + pw * 0.16, { size: Math.max(14, th + 1), weight: 700 });
        const rows = ['บ้าน-5G', 'TaSuan-Setup', 'สวน-ข้างบ้าน'];
        const rh = pw * 0.2;
        const y0 = sy + pw * 0.26;
        rows.forEach((name, i) => {
          const y = y0 + i * rh;
          const sel = i === 1;
          if (sel && t >= 2) {
            rect(ctx, sx + 4, y, sw - 8, rh - 4, { fill: withAlpha(col.lime, 0.45), radius: 8 });
          }
          line(ctx, [[sx + pad, y + rh - 2], [sx + sw - pad, y + rh - 2]], { color: col.line, width: 1 });
          text(ctx, name, sx + pad, y + rh * 0.45, { size: th, weight: sel ? 700 : 400, baseline: 'middle' });
          wifiIcon(ctx, sx + sw - pad - pw * 0.06, y + rh * 0.5, pw * 0.05, sel ? col.brand : col.muted);
          if (sel) {
            let sub = null;
            if (t >= 2 && t < 3) sub = 'กำลังเชื่อมต่อ…';
            else if (t >= 3) sub = 'เชื่อมต่อแล้ว\n(ไม่มีอินเทอร์เน็ต)';
            if (sub) text(ctx, sub, sx + pad, y + rh * 0.78, { size: 13, weight: 600, color: t >= 3 ? col.ok || col.brand : col.muted, baseline: 'middle' });
          }
        });
        // tap ripple on the TaSuan-Setup row at 2..3 s
        if (t >= 2 && t < 3) {
          const k = seg(t, 2, 3);
          const cx = sx + sw * 0.5;
          const cy = y0 + rh * 1.5;
          circle(ctx, cx, cy, pw * 0.05 + k * pw * 0.22, { stroke: withAlpha(col.brand, 1 - k), width: 3 });
          circle(ctx, cx, cy, pw * 0.04, { fill: withAlpha(col.brand, 0.35 * (1 - k)) });
        }
      } else {
        // --- browser ---
        const bar = pw * 0.15;
        rect(ctx, sx + pad * 0.6, sy + pw * 0.08, sw - pad * 1.2, bar, { fill: withAlpha(col.line, 0.6), radius: bar / 2 });
        const typed = clamp(Math.floor(((t - 4) / 1.5) * URL_TEXT.length), 0, URL_TEXT.length);
        const caret = t < 6 && Math.floor(t * 3) % 2 === 0 ? '|' : '';
        text(ctx, (t >= 4 ? URL_TEXT.slice(0, typed) : '') + caret, sx + pad * 1.4, sy + pw * 0.08 + bar / 2, { size: th, weight: 600, baseline: 'middle' });

        if (t < 6) {
          // blank page while typing
          text(ctx, 'เชื่อมต่อแล้ว (ไม่มีอินเทอร์เน็ต)', sx + sw / 2, sy + sh * 0.5, { size: 13, weight: 400, color: col.muted, align: 'center', maxWidth: sw - pad * 2 });
        } else {
          // app home page
          appHome(ctx, sx, sy + pw * 0.08 + bar + pad * 0.6, sw, sh - pw * 0.08 - bar - pad, col, th, seg(t, 6, 7.4));
        }
      }
      ctx.restore();

      // --- laptop silhouette at 8 s ---
      if (t >= 8) {
        const a = seg(t, 8.2, 9);
        const lx = px + pw + w * 0.04;
        const lw = w - lx - w * 0.03;
        const lh = lw * 0.62;
        const ly = py + ph * 0.3;
        ctx.save();
        ctx.globalAlpha = a;
        rect(ctx, lx, ly, lw, lh, { fill: '#1d2b24', radius: 6 });
        rect(ctx, lx + lw * 0.04, ly + lw * 0.04, lw * 0.92, lh - lw * 0.08, { fill: col.surface, radius: 3 });
        ctx.save();
        ctx.beginPath();
        ctx.rect(lx + lw * 0.04, ly + lw * 0.04, lw * 0.92, lh - lw * 0.08);
        ctx.clip();
        rect(ctx, lx + lw * 0.07, ly + lw * 0.07, lw * 0.86, lw * 0.07, { fill: withAlpha(col.line, 0.7), radius: lw * 0.035 });
        text(ctx, 'ตาสวน · ตั้งค่า', lx + lw * 0.07, ly + lw * 0.3, { size: 13, weight: 700, color: col.ink });
        for (let i = 0; i < 4; i++) {
          rect(ctx, lx + lw * 0.07, ly + lw * (0.36 + i * 0.075), lw * 0.86, lw * 0.055, { fill: withAlpha(col.lime, 0.55), radius: 3 });
        }
        ctx.restore();
        // base
        rect(ctx, lx - lw * 0.05, ly + lh, lw * 1.1, lw * 0.045, { fill: '#2b3a34', radius: 3 });
        text(ctx, 'เปิดจากโน้ตบุ๊กก็ได้', lx + lw / 2, ly + lh + lw * 0.2, { size: 13, weight: 700, color: col.ink, align: 'center', maxWidth: w - lx });
        ctx.restore();
      }
    },
  };
}

function wifiIcon(ctx, x, y, r, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(x, y + r, r * i * 0.9, -Math.PI * 0.75, -Math.PI * 0.25);
    ctx.stroke();
  }
  ctx.restore();
}

function appHome(ctx, x, y, w, h, col, th, a) {
  ctx.save();
  ctx.globalAlpha = a;
  const pad = w * 0.06;
  rect(ctx, x, y, w, Math.max(34, th * 2.6), { fill: col.brand });
  text(ctx, 'ตาสวน · ตั้งค่า', x + pad, y + Math.max(34, th * 2.6) / 2, { size: Math.max(14, th), weight: 700, color: col.cream, baseline: 'middle' });
  const top = y + Math.max(34, th * 2.6) + pad;
  const rh = Math.min(w * 0.17, (h - Math.max(34, th * 2.6) - pad * 2) / MENU.length);
  MENU.forEach((m, i) => {
    const yy = top + i * (rh + 6);
    rect(ctx, x + pad, yy, w - pad * 2, rh, { fill: withAlpha(col.lime, 0.35), stroke: col.line, radius: 8 });
    text(ctx, m, x + pad * 2, yy + rh / 2, { size: th, weight: 600, baseline: 'middle' });
    text(ctx, '›', x + w - pad * 2, yy + rh / 2, { size: th + 3, weight: 700, color: col.muted, align: 'right', baseline: 'middle' });
  });
  ctx.restore();
}
