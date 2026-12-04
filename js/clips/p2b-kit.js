// p2b-kit.js (T4) - small canvas helpers shared by the four T4 clips (risk-zone, bump-sequence, sensor-vote, return-check).
// Not in TASKS.md; kept inside js/clips/ next to its users. Pure functions of their arguments (no clock, no randomness).

import { FONT, withAlpha, rect, text } from './draw2d.js';
import { clamp } from '../core/anim.js';

const segmenter = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter('th', { granularity: 'word' }) : null;

function tokens(str) {
  if (segmenter) return Array.from(segmenter.segment(str), (s) => s.segment);
  return str.split(/(?<=\s)/);
}

// Greedy word wrap that also works for Thai (no spaces between words) through Intl.Segmenter.
export function wrapLines(ctx, str, maxW, size, weight = 600) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${FONT}`;
  const out = [];
  for (const para of String(str).split('\n')) {
    let line = '';
    for (const tk of tokens(para)) {
      const test = line + tk;
      if (line && ctx.measureText(test).width > maxW) {
        out.push(line.trimEnd());
        line = tk.trimStart();
      } else {
        line = test;
      }
    }
    // a single token wider than the box: break by characters
    if (ctx.measureText(line).width > maxW) {
      let cur = '';
      for (const ch of Array.from(line)) {
        if (cur && ctx.measureText(cur + ch).width > maxW) { out.push(cur); cur = ch; } else cur += ch;
      }
      line = cur;
    }
    out.push(line.trimEnd());
  }
  ctx.restore();
  return out;
}

// Draw wrapped text; returns the block height. align: 'left' | 'center'.
export function wrapped(ctx, str, x, y, maxW, { size = 14, weight = 600, color, align = 'left', lh = 1.42 } = {}) {
  const lines = wrapLines(ctx, str, maxW, size, weight);
  const step = size * lh;
  for (let i = 0; i < lines.length; i++) {
    text(ctx, lines[i], align === 'center' ? x + maxW / 2 : x, y + i * step + size, { size, weight, color, align, baseline: 'alphabetic' });
  }
  return lines.length * step;
}

export function wrappedHeight(ctx, str, maxW, size, weight = 600, lh = 1.42) {
  return wrapLines(ctx, str, maxW, size, weight).length * size * lh;
}

// true when a css color ('rgb(r, g, b)' or '#rrggbb') is light enough to need dark text on top
function isLight(c) {
  let r, g, b;
  if (typeof c === 'string' && c.startsWith('#')) {
    const n = parseInt(c.slice(1, 7), 16);
    r = (n >> 16) & 255; g = (n >> 8) & 255; b = n & 255;
  } else {
    const m = String(c).match(/[\d.]+/g);
    if (!m || m.length < 3) return false;
    r = +m[0]; g = +m[1]; b = +m[2];
  }
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.6;
}

// rounded "chip" box with centered text; state: 'idle' | 'active' | 'done'
export function chip(ctx, x, y, w, h, label, col, { state = 'idle', tone = 'brand', size = 13 } = {}) {
  const base = col[tone] || col.brand;
  let fill = col.surface;
  let stroke = col.line;
  let ink = col.muted;
  if (state === 'active') { fill = base; stroke = base; ink = isLight(base) ? '#10231a' : (tone === 'danger' ? '#ffffff' : col.cream); }
  else if (state === 'done') { fill = withAlpha(base, 0.16); stroke = base; ink = col.ink; }
  rect(ctx, x, y, w, h, { fill, stroke, width: 1.5, radius: h / 2 });
  text(ctx, label, x + w / 2, y + h / 2, { size, weight: 700, color: ink, align: 'center', baseline: 'middle', maxWidth: w - 8 });
}

export { clamp };
