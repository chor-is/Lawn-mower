// draw2d.js: 2D canvas helpers shared by every clip (ARCHITECTURE 6.12).
// Top-view convention: x to the right, z downward, so world -> canvas is a plain scale + offset.
// Heading h (radians) is a clockwise rotation on screen, which matches ctx.rotate(h) with y down.
//
// NOTE: extra exports beyond the contract: withAlpha(), refreshColors(), tf.wx()/tf.wz() inverse mapping,
// and an optional 'detections' layer in map2d().

import { DEFAULTS, zoneToWorld, zoneThai, confirmedTrees, laneBands } from '../core/orchard-data.js';

export const FONT = '"Noto Sans Thai", system-ui, sans-serif';

// ---------------------------------------------------------------------------
// Colors: CSS tokens resolved to concrete rgb() strings.
// light-dark() inside custom properties is not resolved by getPropertyValue(), so each token is
// resolved through a hidden probe element's computed `color`.
// ---------------------------------------------------------------------------

const TOKENS = {
  bg: '--bg', surface: '--surface', ink: '--ink', muted: '--muted', line: '--line',
  brand: '--brand', cream: '--cream', lime: '--lime', danger: '--danger', warn: '--warn',
  lidar: '--lidar', depth: '--depth', front: '--front', uwb: '--uwb', ghost: '--ghost',
  grass: '--grass', mowed: '--mowed', trunk: '--trunk', canopy: '--canopy', sceneBg: '--scene-bg',
};

const FALLBACK = {
  bg: '#fbfaf1', surface: '#ffffff', ink: '#10231a', muted: '#5b6b61', line: '#d9dccb',
  brand: '#013927', cream: '#fff8c6', lime: '#d7ed87', danger: '#c84b31', warn: '#c98a12',
  lidar: '#5aa83a', depth: '#2f7fd1', front: '#138a8a', uwb: '#7a55c7', ghost: '#8d978f',
  grass: '#5f8b3a', mowed: '#8fb85a', trunk: '#6b4a2f', canopy: '#2f6b3a', sceneBg: '#e9efd9',
};

let cache = null;
let probe = null;

function resolveAll() {
  const out = {};
  if (!probe) {
    probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed;left:-9999px;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none';
    document.documentElement.appendChild(probe);
  }
  for (const key in TOKENS) {
    probe.style.color = '';
    probe.style.color = `var(${TOKENS[key]})`;
    const v = getComputedStyle(probe).color;
    out[key] = v && v.startsWith('rgb') ? v : FALLBACK[key];
  }
  return out;
}

// Cached token values: bg, surface, ink, muted, line, brand, cream, lime, danger, warn, lidar, depth,
// front, uwb, ghost, grass, mowed, trunk, canopy, sceneBg. Cache clears on window 'themechange'.
export function colors(refresh = false) {
  if (!cache || refresh) cache = resolveAll();
  return cache;
}
export function refreshColors() { return colors(true); }

if (typeof window !== 'undefined') {
  window.addEventListener('themechange', () => { cache = null; });
}

// 'rgb(r, g, b)' or '#rrggbb' -> 'rgba(r, g, b, a)'.
export function withAlpha(color, a) {
  if (typeof color !== 'string') return `rgba(0,0,0,${a})`;
  if (color.startsWith('#')) {
    let h = color.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  const m = color.match(/[\d.]+/g);
  if (!m || m.length < 3) return color;
  return `rgba(${m[0]}, ${m[1]}, ${m[2]}, ${a})`;
}

// ---------------------------------------------------------------------------
// Transform
// ---------------------------------------------------------------------------

// Fit world bounds {xMin,xMax,zMin,zMax} into a w x h canvas, centered, with padding.
export function fitBounds(bounds, w, h, pad = 16) {
  const bw = Math.max(1e-6, bounds.xMax - bounds.xMin);
  const bh = Math.max(1e-6, bounds.zMax - bounds.zMin);
  const s = Math.max(1e-6, Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh));
  const ox = (w - bw * s) / 2 - bounds.xMin * s;
  const oy = (h - bh * s) / 2 - bounds.zMin * s;
  return {
    s,
    x: (wx) => ox + wx * s,
    y: (wz) => oy + wz * s,
    len: (m) => m * s,
    wx: (px) => (px - ox) / s,
    wz: (py) => (py - oy) / s,
  };
}

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  if (r === 0) { ctx.rect(x, y, w, h); return; }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function text(ctx, str, x, y, {
  size = 14, weight = 600, color, align = 'left', baseline = 'alphabetic', bg = null, pad = 4, maxWidth,
} = {}) {
  if (str === undefined || str === null || str === '') return;
  const col = colors();
  const lines = String(str).split('\n');
  const lh = size * 1.5;
  ctx.save();
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  // vertical offset so that the whole block is anchored at y by `baseline`
  let y0 = y;
  if (lines.length > 1) {
    if (baseline === 'bottom' || baseline === 'alphabetic') y0 = y - lh * (lines.length - 1);
    else if (baseline === 'middle') y0 = y - (lh * (lines.length - 1)) / 2;
  }
  for (let i = 0; i < lines.length; i++) {
    const ly = y0 + i * lh;
    let w = ctx.measureText(lines[i]).width;
    if (maxWidth && w > maxWidth) w = maxWidth;
    if (bg) {
      const bh = size * 1.35 + pad;
      let top;
      if (baseline === 'middle') top = ly - bh / 2;
      else if (baseline === 'top') top = ly - pad / 2;
      else if (baseline === 'bottom') top = ly - bh + pad / 2;
      else top = ly - size * 1.0 - pad / 2;
      let left = x - pad;
      if (align === 'center') left = x - w / 2 - pad;
      else if (align === 'right') left = x - w - pad;
      ctx.fillStyle = bg;
      roundRectPath(ctx, left, top, w + pad * 2, bh, 6);
      ctx.fill();
    }
    ctx.fillStyle = color || col.ink;
    if (maxWidth) ctx.fillText(lines[i], x, ly, maxWidth);
    else ctx.fillText(lines[i], x, ly);
  }
  ctx.restore();
}

export function arrow(ctx, x1, y1, x2, y2, { color, width = 2, head = 8, dash = null } = {}) {
  const col = colors();
  const c = color || col.ink;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.hypot(x2 - x1, y2 - y1);
  ctx.save();
  ctx.strokeStyle = c;
  ctx.fillStyle = c;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.setLineDash(dash || []);
  // stop the shaft short of the head so a dashed shaft does not poke through it
  const h = Math.min(head, len);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2 - Math.cos(ang) * h * 0.6, y2 - Math.sin(ang) * h * 0.6);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - Math.cos(ang - 0.4) * h, y2 - Math.sin(ang - 0.4) * h);
  ctx.lineTo(x2 - Math.cos(ang + 0.4) * h, y2 - Math.sin(ang + 0.4) * h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function circle(ctx, x, y, r, { fill, stroke, width = 1.5, dash = null } = {}) {
  if (r <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.setLineDash(dash || []);
    ctx.stroke();
  }
  ctx.restore();
}

export function rect(ctx, x, y, w, h, { fill, stroke, width = 1.5, radius = 0, dash = null } = {}) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, radius);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.setLineDash(dash || []);
    ctx.stroke();
  }
  ctx.restore();
}

export function line(ctx, pts, { color, width = 2, dash = null } = {}) {
  if (!pts || pts.length < 2) return;
  const col = colors();
  ctx.save();
  ctx.strokeStyle = color || col.ink;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash(dash || []);
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Domain shapes
// ---------------------------------------------------------------------------

// Top-view mower at canvas (x, y). Body 0.90 x 0.65 m. Depth cone points to the left (-z local),
// front cone along +x. Drawn at 'pxPerM' scale.
export function mower2d(ctx, x, y, heading, pxPerM, {
  fill, stroke, ghost = false, depthCone = false, frontCone = false, coneLen = 3,
} = {}) {
  const col = colors();
  const L = DEFAULTS.mowerLength * pxPerM;
  const W = DEFAULTS.mowerWidth * pxPerM;
  const cl = coneLen * pxPerM;
  const half = Math.PI / 6; // 60 degree cone (illustrative)
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  if (depthCone) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, cl, -Math.PI / 2 - half, -Math.PI / 2 + half);
    ctx.closePath();
    ctx.fillStyle = withAlpha(col.depth, 0.2);
    ctx.fill();
    ctx.strokeStyle = withAlpha(col.depth, 0.7);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (frontCone) {
    ctx.beginPath();
    ctx.moveTo(L / 2, 0);
    ctx.arc(L / 2, 0, cl, -half, half);
    ctx.closePath();
    ctx.fillStyle = withAlpha(col.front, 0.18);
    ctx.fill();
    ctx.strokeStyle = withAlpha(col.front, 0.7);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // wheels (drive wheels at the rear, casters at the front)
  const wheel = ghost ? withAlpha(col.ghost, 0.7) : col.ink;
  const ww = Math.max(2, 0.08 * pxPerM);
  const wl = 0.30 * pxPerM;
  rect(ctx, -0.30 * pxPerM - wl / 2, -0.29 * pxPerM - ww / 2 - 0.02 * pxPerM, wl, ww, { fill: wheel, radius: 1 });
  rect(ctx, -0.30 * pxPerM - wl / 2, 0.29 * pxPerM - ww / 2 + 0.02 * pxPerM, wl, ww, { fill: wheel, radius: 1 });
  // body
  const bodyFill = fill || (ghost ? withAlpha(col.ghost, 0.35) : col.brand);
  const bodyStroke = stroke || (ghost ? col.ghost : col.lime);
  rect(ctx, -L / 2, -W / 2, L, W, {
    fill: bodyFill, stroke: bodyStroke, width: ghost ? 1.5 : 1.5, radius: Math.min(4, W * 0.15),
    dash: ghost ? [4, 3] : null,
  });
  // front marker (cream triangle) so the heading is readable at a glance
  const tri = Math.min(L, W) * 0.28;
  ctx.beginPath();
  ctx.moveTo(L / 2 - tri * 0.3, 0);
  ctx.lineTo(L / 2 - tri * 1.5, -tri * 0.8);
  ctx.lineTo(L / 2 - tri * 1.5, tri * 0.8);
  ctx.closePath();
  ctx.fillStyle = ghost ? withAlpha(col.ghost, 0.9) : col.lime;
  ctx.fill();
  ctx.restore();
}

// Tree / detection marker with optional no-go ring. rPx is the marker disc radius in pixels.
export function tree2d(ctx, x, y, rPx, { state = 'tree', ringPx = 0 } = {}) {
  const col = colors();
  if (ringPx > 0) {
    circle(ctx, x, y, ringPx, { fill: withAlpha(col.danger, 0.12), stroke: col.danger, width: 2 });
  }
  if (state === 'hidden') {
    circle(ctx, x, y, rPx, { stroke: col.ghost, width: 1.5, dash: [4, 3] });
    return;
  }
  if (state === 'nottree') {
    circle(ctx, x, y, rPx, { fill: withAlpha(col.ghost, 0.85), stroke: col.ink, width: 1.5 });
    const d = rPx * 0.45;
    line(ctx, [[x - d, y - d], [x + d, y + d]], { color: col.surface, width: Math.max(2, rPx * 0.2) });
    line(ctx, [[x - d, y + d], [x + d, y - d]], { color: col.surface, width: Math.max(2, rPx * 0.2) });
    return;
  }
  if (state === 'unknown') {
    circle(ctx, x, y, rPx, { fill: col.warn, stroke: col.ink, width: 1.5 });
    text(ctx, '?', x, y, { size: Math.max(13, rPx * 1.3), weight: 700, color: '#10231a', align: 'center', baseline: 'middle' });
    return;
  }
  // 'tree'
  circle(ctx, x, y, rPx, { fill: col.lidar, stroke: col.brand, width: 1.5 });
  circle(ctx, x, y, Math.max(1.5, rPx * 0.35), { fill: col.trunk });
}

// Draw one zone given zoneToWorld(map, zone) output. tf = fitBounds(...).
export function zone2d(ctx, tf, zw) {
  const col = colors();
  const red = col.danger;
  if (zw.shape === 'circle') {
    const cx = tf.x(zw.x), cy = tf.y(zw.z), r = tf.len(zw.r);
    let fill;
    if (zw.type === 'pond') fill = withAlpha('#3b7ea1', 0.85);
    else fill = withAlpha('#1c1712', 0.8); // hole
    circle(ctx, cx, cy, r, { fill });
    circle(ctx, cx, cy, r, { fill: withAlpha(red, 0.18), stroke: red, width: 2, dash: [5, 4] });
    text(ctx, zoneThai(zw.type), cx, cy - r - 4, { size: 13, weight: 600, align: 'center', color: col.ink, bg: withAlpha(col.surface, 0.9), pad: 3 });
  } else {
    const x0 = tf.x(zw.x0), y0 = tf.y(zw.z0), x1 = tf.x(zw.x1), y1 = tf.y(zw.z1);
    rect(ctx, x0, y0, x1 - x0, y1 - y0, { fill: withAlpha('#1c1712', 0.8) });
    rect(ctx, x0, y0, x1 - x0, y1 - y0, { fill: withAlpha(red, 0.18), stroke: red, width: 2, dash: [5, 4] });
    text(ctx, zoneThai(zw.type), (x0 + x1) / 2, y0 - 4, { size: 13, weight: 600, align: 'center', color: col.ink, bg: withAlpha(col.surface, 0.9), pad: 3 });
  }
}

// Draw selected layers of the map. layers: field, grid, lanes, trees, rings, zones, anchors, checkpoint,
// detections (optional: all detections as tree / nottree / unknown markers, by review state).
// alpha: { layerName: 0..1 } multiplier per layer (for build-up animations).
export function map2d(ctx, tf, map, {
  layers = ['field', 'grid', 'lanes', 'trees', 'rings', 'zones', 'anchors', 'checkpoint'], alpha = {},
} = {}) {
  const col = colors();
  const f = map.field;
  const withLayer = (name, fn) => {
    if (!layers.includes(name)) return;
    const a = alpha[name] === undefined ? 1 : alpha[name];
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha *= a;
    fn();
    ctx.restore();
  };

  withLayer('lanes', () => {
    const bands = laneBands(map, DEFAULTS.mowerHalfWidth);
    for (const b of bands) {
      const x0 = tf.x(f.xMin), x1 = tf.x(f.xMax);
      const y0 = tf.y(b.lo), y1 = tf.y(b.hi);
      rect(ctx, x0, y0, x1 - x0, Math.max(1, y1 - y0), { fill: withAlpha(col.lime, 0.15) });
    }
  });

  withLayer('field', () => {
    rect(ctx, tf.x(f.xMin), tf.y(f.zMin), tf.len(f.xMax - f.xMin), tf.len(f.zMax - f.zMin), {
      stroke: col.muted, width: 1.5, dash: [6, 4],
    });
  });

  withLayer('grid', () => {
    const xs = map.trees.filter((t) => t.row === 0).map((t) => t.x);
    const zs = map.trees.filter((t) => t.col === 0).map((t) => t.z);
    for (const x of xs) line(ctx, [[tf.x(x), tf.y(f.zMin)], [tf.x(x), tf.y(f.zMax)]], { color: col.lime, width: 2 });
    for (const z of zs) line(ctx, [[tf.x(f.xMin), tf.y(z)], [tf.x(f.xMax), tf.y(z)]], { color: col.lime, width: 2 });
  });

  const confirmed = confirmedTrees(map);
  const canopyOf = new Map(map.trees.map((t) => [t.id, t.canopyR]));

  withLayer('trees', () => {
    for (const c of confirmed) {
      const cr = canopyOf.get(c.treeId);
      if (cr) circle(ctx, tf.x(c.x), tf.y(c.z), tf.len(cr), { fill: withAlpha(col.canopy, 0.3) });
    }
    for (const c of confirmed) tree2d(ctx, tf.x(c.x), tf.y(c.z), Math.max(3.5, tf.len(c.r || 0.2)), { state: 'tree' });
  });

  withLayer('rings', () => {
    for (const c of confirmed) {
      circle(ctx, tf.x(c.x), tf.y(c.z), tf.len(map.ringRadius), {
        fill: withAlpha(col.danger, 0.12), stroke: col.danger, width: 1.5,
      });
    }
  });

  withLayer('detections', () => {
    for (const d of map.detections) {
      const isTree = d.userIsTree === null || d.userIsTree === undefined ? d.autoIsTree : d.userIsTree;
      let state = isTree ? 'tree' : 'nottree';
      if ((d.userIsTree === null || d.userIsTree === undefined) && !d.autoIsTree && d.kind === 'tree') state = 'unknown';
      tree2d(ctx, tf.x(d.x), tf.y(d.z), Math.max(5, tf.len(d.r || 0.2)), { state });
    }
  });

  withLayer('zones', () => {
    for (const z of map.zones) zone2d(ctx, tf, zoneToWorld(map, z));
  });

  withLayer('anchors', () => {
    for (const a of map.anchors) {
      const ax = tf.x(a.x), ay = tf.y(a.z);
      circle(ctx, ax, ay, 6, { fill: col.uwb, stroke: col.surface, width: 2 });
      text(ctx, a.id, ax, ay - 10, { size: 13, weight: 700, color: col.uwb, align: 'center' });
    }
  });

  withLayer('checkpoint', () => {
    const cx = tf.x(map.checkpoint.x), cy = tf.y(map.checkpoint.z);
    circle(ctx, cx, cy, 9, { fill: col.cream, stroke: col.brand, width: 2.5 });
    circle(ctx, cx, cy, 3.5, { fill: col.brand });
    text(ctx, 'จุดเริ่ม', cx + 13, cy + 4, { size: 13, weight: 600, color: col.ink });
  });
}

// Horizontal progress/value bar: k in 0..1.
export function bar(ctx, x, y, w, h, k, { color, bg } = {}) {
  const col = colors();
  k = Math.max(0, Math.min(1, k));
  const r = Math.min(h / 2, 6);
  rect(ctx, x, y, w, h, { fill: bg || col.line, radius: r });
  if (k > 0) rect(ctx, x, y, w * k, h, { fill: color || col.brand, radius: r });
}
