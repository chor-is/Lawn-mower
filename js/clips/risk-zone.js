// risk-zone.js (T4) - clip for p2-5 (variants person | animal | object | trees), 12 s.
// The clip replays the SAME scenario as the 3D case (14 s, compressed to 12 s) so both always agree.
//
// NOTES:
//  - Also exports the scenario data and the stop / slow / wait simulation used by js/part2/p2-5-frontcam.js
//    (RISK, WATCH, SCENARIOS, simulate, detourOffset). Coordinates: x absolute (mower starts at 8), z relative to the
//    lane centre (+z = right of the mower).
//  - Layout is adaptive: strip (top view) on top, two-row table, decision box, footer (wrapped, Thai-safe).

import { circle, line, mower2d, rect, text, withAlpha } from './draw2d.js';
import { wrapped, wrappedHeight } from './p2b-kit.js';
import { clamp, smoothstep } from '../core/anim.js';

export const RISK = { x0: 0.55, x1: 3.55, hw: 0.825 };      // from the bumper forward 3 m, width 0.65 + 2 x 0.5 = 1.65 m
export const WATCH = { x0: 0.55, x1: 6.55, hw: 2.0 };       // forward 6 m, width 4 m
export const CAM = { halfFov: Math.PI / 6, range: 15 };    // front camera, illustrative
export const CASE_DUR = 14;
const H = Math.PI / 2;

export const SCENARIOS = {
  person: {
    x0: 8,
    keys: [[0, 17, -4.0, H], [3, 17, -4.0, H], [6, 17, -0.6, H], [7, 17, -0.6, H], [7.6, 17, -0.6, -H], [11, 17, -4.0, -H], [14, 17, -4.0, -H]],
    sim: { vCruise: 1.2, vSlow: 0.5, latch: true, wait: 0, vRestart: 0.4, kill: 'risk' },
    cls: 'คน',
  },
  animal: {
    x0: 8,
    keys: [[0, 14.6, 3.8, -H], [3, 14.6, 3.8, -H], [4.5, 14.6, 0.8, -H], [6, 14.6, -0.1, -H], [6.5, 14.6, -0.1, -H], [7.5, 14.6, -0.9, -H], [9, 14.6, -3.4, -H], [14, 14.6, -3.4, -H]],
    sim: { vCruise: 1.2, vSlow: 0.5, latch: false, wait: 5, vRestart: 0.4, kill: 'close' },
    cls: 'สุนัข',
  },
  object: {
    x0: 8,
    bucketX: 16,
    offset: 1.0,
    speed: [[0, 1.2], [3, 1.2], [5, 0.6], [8, 0.9], [11, 0.9], [11.5, 1.2], [14, 1.2]],
    cls: 'ถัง (ไม่มีชีวิต)',
  },
  trees: { x0: 8, x1: 24, cls: 'ต้นไม้' },
};

// lateral offset (m, +z = right) of the local detour around an obstacle at xb
export function detourOffset(x, xb, off = 1.0) {
  return off * (smoothstep(xb - 3.2, xb - 0.8, x) - smoothstep(xb + 0.8, xb + 3.2, x));
}

function keyAt(keys, t, out) {
  const n = keys.length;
  if (t <= keys[0][0]) { out.x = keys[0][1]; out.z = keys[0][2]; out.h = keys[0][3]; return out; }
  if (t >= keys[n - 1][0]) { out.x = keys[n - 1][1]; out.z = keys[n - 1][2]; out.h = keys[n - 1][3]; return out; }
  let i = 0;
  while (i < n - 2 && t > keys[i + 1][0]) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const k = (t - a[0]) / (b[0] - a[0]);
  out.x = a[1] + (b[1] - a[1]) * k;
  out.z = a[2] + (b[2] - a[2]) * k;
  out.h = a[3] + (b[3] - a[3]) * k;
  return out;
}

export function actorAt(sc, t, out = { x: 0, z: 0, h: 0 }) { return keyAt(sc.keys, t, out); }

export const inFov = (mx, mz, mh, ax, az) => {
  const dx = ax - mx;
  const dz = az - mz;
  const c = Math.cos(mh);
  const s = Math.sin(mh);
  const fwd = dx * c + dz * s;       // along the mower heading
  const lat = -dx * s + dz * c;      // + = right
  return fwd > 0.4 && fwd < CAM.range && Math.abs(lat) < fwd * Math.tan(CAM.halfFov);
};

// States: 0 drive, 1 slow (living thing in watch zone), 2 stop (in risk zone), 3 wait (animal gone), 4 slow restart
export function simulate(sc) {
  const cfg = sc.sim;
  const dt = 1 / 60;
  const n = Math.ceil(CASE_DUR / dt) + 2;
  const X = new Float32Array(n);
  const V = new Float32Array(n);
  const ST = new Uint8Array(n);
  const CD = new Float32Array(n);
  const RK = new Uint8Array(n);
  const WT = new Uint8Array(n);
  const BL = new Uint8Array(n);
  const a = { x: 0, z: 0, h: 0 };
  let x = sc.x0;
  let v = cfg.vCruise;
  let state = 0;
  let waitStart = -1;
  let latched = false;
  let bladeOff = false;
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    actorAt(sc, t, a);
    const rel = a.x - x;
    const lat = Math.abs(a.z);
    const inRisk = rel >= RISK.x0 && rel <= RISK.x1 && lat < RISK.hw;
    const inWatch = rel >= WATCH.x0 && rel <= WATCH.x1 && lat < WATCH.hw;
    if (inRisk) {
      state = 2;
      waitStart = -1;
      if (cfg.latch) latched = true;
      if (cfg.kill === 'risk' || (cfg.kill === 'close' && rel - RISK.x0 < 1.2)) bladeOff = true;
    } else if (state === 2 && !latched) {
      state = 3;
      waitStart = t;
    }
    if (state === 3 && t - waitStart >= cfg.wait) state = 4;
    if (state <= 1) state = inWatch ? 1 : 0;
    let target = 0;
    let accel = 1.0;
    if (state === 0) target = cfg.vCruise;
    else if (state === 1) { target = cfg.vSlow; accel = 3; }
    else if (state === 4) { target = cfg.vRestart; accel = 0.27; }
    const dv = clamp(target - v, -3 * dt, accel * dt);
    v += dv;
    X[i] = x;
    V[i] = v;
    ST[i] = state;
    CD[i] = state === 3 ? Math.max(0, cfg.wait - (t - waitStart)) : 0;
    RK[i] = inRisk ? 1 : 0;
    WT[i] = inWatch ? 1 : 0;
    BL[i] = bladeOff ? 1 : 0;
    x += v * dt;
  }
  const out = { x: 0, v: 0, state: 0, countdown: 0, inRisk: false, inWatch: false, bladeOff: false };
  return {
    at(t) {
      const p = clamp(t, 0, CASE_DUR) / dt;
      const i = Math.min(n - 2, Math.floor(p));
      const f = p - i;
      out.x = X[i] + (X[i + 1] - X[i]) * f;
      out.v = V[i] + (V[i + 1] - V[i]) * f;
      out.state = ST[i];
      out.countdown = CD[i];
      out.inRisk = !!RK[i];
      out.inWatch = !!WT[i];
      out.bladeOff = !!BL[i];
      return out;
    },
  };
}

// speed -> position table for the object scenario
function objectTrack(sc) {
  const dt = 1 / 60;
  const n = Math.ceil(CASE_DUR / dt) + 2;
  const X = new Float32Array(n);
  let x = sc.x0;
  for (let i = 0; i < n; i++) {
    X[i] = x;
    const t = i * dt;
    let v = sc.speed[sc.speed.length - 1][1];
    for (let k = 0; k < sc.speed.length - 1; k++) {
      const a = sc.speed[k];
      const b = sc.speed[k + 1];
      if (t >= a[0] && t <= b[0]) { v = a[1] + (b[1] - a[1]) * ((t - a[0]) / (b[0] - a[0])); break; }
    }
    x += v * dt;
  }
  return (t) => {
    const p = clamp(t, 0, CASE_DUR) / dt;
    const i = Math.min(n - 2, Math.floor(p));
    return X[i] + (X[i + 1] - X[i]) * (p - i);
  };
}

export const objectX = objectTrack;

// ---------------------------------------------------------------- clip

const TITLES = {
  person: 'เขตเสี่ยงหน้ารถ: คนเดินเข้ามา',
  animal: 'เขตเสี่ยงหน้ารถ: สุนัขหรือแมว',
  object: 'เขตเสี่ยงหน้ารถ: ของขวางทาง',
  trees: 'เขตเสี่ยงหน้ารถ: ต้นไม้ข้างทาง',
};
const ROW1 = 'รู้ว่าคืออะไร (Object Recognition)';
const ROW2 = 'รู้ว่ามีของขวางไหม (Geometric Obstacle Detection)';
const FOOTER = 'ไม่มีระบบไหนจับได้ 100% จึงยังมีกันชน ปุ่มหยุดฉุกเฉิน และรีโมทเป็นชั้นป้องกันถัดไป';

export default function riskZone({ variant = 'person' } = {}) {
  const sc = SCENARIOS[variant] || SCENARIOS.person;
  const sim = (variant === 'person' || variant === 'animal') ? simulate(sc) : null;
  const objX = variant === 'object' ? objectTrack(sc) : null;
  const K = CASE_DUR / 12;
  const a = { x: 0, z: 0, h: 0 };

  // mower pose (world, lane-relative z) + simulation flags at case time tc
  function state(tc) {
    const s = { mx: sc.x0, mz: 0, mh: 0, ax: 0, az: 0, ah: 0, hasActor: true, dec: 'วิ่งต่อ', decTone: 'ok', sub: '', detected: false, inRisk: false, treesIn: 0 };
    if (sim) {
      const m = sim.at(tc);
      actorAt(sc, tc, a);
      s.mx = m.x; s.ax = a.x; s.az = a.z; s.ah = a.h;
      s.inRisk = m.inRisk;
      s.detected = inFov(s.mx, 0, 0, s.ax, s.az);
      if (m.state === 0) { s.dec = 'วิ่งต่อ'; s.decTone = 'ok'; }
      else if (m.state === 1) { s.dec = 'ชะลอ'; s.decTone = 'warn'; s.sub = 'สิ่งมีชีวิตในเขตเฝ้าระวัง'; }
      else if (m.state === 2) { s.dec = 'หยุด'; s.decTone = 'danger'; s.sub = variant === 'person' ? 'ดับเครื่องใบมีด · รอคนตรวจและสั่งเริ่มใหม่' : 'หยุดรอให้สัตว์ออกไป'; }
      else if (m.state === 3) { s.dec = 'หยุด'; s.decTone = 'danger'; s.sub = `พ้นเขตแล้ว รออีก ${Math.ceil(m.countdown)} วิ (ตัวอย่าง 5 วิ)`; }
      else { s.dec = 'ออกตัวช้าๆ'; s.decTone = 'ok'; s.sub = 'ถ้ามีของเข้ามาอีก จะหยุดอีกครั้ง'; }
      if (variant === 'person' && m.state === 2 && !m.inRisk) s.sub = 'คนออกไปแล้ว แต่รถยังไม่ออกตัวเอง ต้องมีคนสั่งเริ่มใหม่';
    } else if (objX) {
      s.mx = objX(tc);
      s.mz = detourOffset(s.mx, sc.bucketX, sc.offset);
      const dz = (detourOffset(s.mx + 0.05, sc.bucketX, sc.offset) - detourOffset(s.mx - 0.05, sc.bucketX, sc.offset)) / 0.1;
      s.mh = Math.atan(dz);
      s.ax = sc.bucketX; s.az = 0; s.ah = 0;
      const rel = s.ax - s.mx;
      s.detected = rel <= 6.2 && rel > -0.4;
      const c = Math.cos(s.mh);
      const sn = Math.sin(s.mh);
      const fwd = (s.ax - s.mx) * c + (s.az - s.mz) * sn;
      const lat = -(s.ax - s.mx) * sn + (s.az - s.mz) * c;
      s.inRisk = fwd >= RISK.x0 && fwd <= RISK.x1 && Math.abs(lat) < RISK.hw;
      if (s.mx < sc.bucketX + 3.2 && rel <= 6.2) { s.dec = 'อ้อม'; s.decTone = 'warn'; s.sub = 'ของไม่มีชีวิต ชะลอแล้ววางทางอ้อม'; }
      else if (s.mx >= sc.bucketX + 3.2) { s.dec = 'วิ่งต่อ'; s.decTone = 'ok'; s.sub = 'อ้อมแล้ว กลับเข้าเส้นเดิม'; }
    } else {
      // trees: mower-relative frame, nothing in the risk zone
      s.mx = sc.x0 + (sc.x1 - sc.x0) * (tc / CASE_DUR);
      s.hasActor = false;
      s.dec = 'วิ่งต่อ'; s.decTone = 'ok'; s.sub = 'ทางโล่ง';
    }
    return s;
  }

  function draw(ctx, t, w, h, col) {
    const tc = clamp(t * K, 0, CASE_DUR);
    const st = state(tc);
    const pad = 10;
    const maxW = w - pad * 2;
    // ---- measure lower blocks first, the strip gets the rest
    const rowTitleSize = 13;
    const t1 = wrappedHeight(ctx, ROW1, maxW - 20, rowTitleSize, 700);
    const t2 = wrappedHeight(ctx, ROW2, maxW - 20, rowTitleSize, 700);
    const rowH1 = t1 + 34;
    const rowH2 = t2 + 34;
    const decH = 58;
    const footH = wrappedHeight(ctx, FOOTER, maxW, 13, 600);
    const gap = 8;
    const bottom = rowH1 + rowH2 + decH + footH + gap * 4;
    const stripH = Math.max(110, h - pad * 2 - bottom);
    const sx = pad;
    const sy = pad;

    // ---- strip (top view)
    rect(ctx, sx, sy, maxW, stripH, { fill: withAlpha(col.grass, 0.14), stroke: col.line, radius: 8 });
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx, sy, maxW, stripH);
    ctx.clip();
    const relFrame = variant === 'trees';
    const xa = relFrame ? -1.5 : 7.0;
    const xb = relFrame ? 13.0 : (variant === 'object' ? 23.5 : 21.5);
    const zh = relFrame ? 4.9 : 2.5;
    const s = Math.min(maxW / (xb - xa), stripH / (2 * zh));
    const ox = sx + (maxW - s * (xb - xa)) / 2;
    const oy = sy + stripH / 2;
    const X = (xw) => ox + (xw - xa) * s;
    const Z = (zw) => oy + zw * s;
    // lane centre line
    line(ctx, [[X(xa), Z(0)], [X(xb), Z(0)]], { color: withAlpha(col.muted, 0.5), width: 1, dash: [3, 5] });

    const mxp = relFrame ? 0 : st.mx;
    const mzp = relFrame ? 0 : st.mz;
    // trees (trees variant): rows at lateral -4 / +4, spacing 8, relative to the moving mower
    if (relFrame) {
      let nIn = 0;
      for (let k = -1; k < 4; k++) {
        const xw = 14 + 8 * k - st.mx; // trunk x relative to the mower
        for (const zz of [-4, 4]) {
          if (xw < xa - 3 || xw > xb + 3) continue;
          circle(ctx, X(xw), Z(zz), s * 2.7, { fill: withAlpha(col.canopy, 0.28) });
          circle(ctx, X(xw), Z(zz), Math.max(3, s * 0.25), { fill: col.trunk });
          if (xw > 0.4 && xw < CAM.range && Math.abs(zz) < xw * Math.tan(CAM.halfFov)) {
            nIn++;
            bracket(ctx, X(xw), Z(zz), Math.max(12, s * 0.9), col.muted);
          }
        }
      }
      st.treesIn = nIn;
    }
    // zones attached to the mower
    ctx.save();
    ctx.translate(X(mxp), Z(mzp));
    ctx.rotate(relFrame ? 0 : st.mh);
    const watchCol = col.warn;
    rect(ctx, WATCH.x0 * s, -WATCH.hw * s, (WATCH.x1 - WATCH.x0) * s, WATCH.hw * 2 * s, { fill: withAlpha(watchCol, 0.16), stroke: withAlpha(watchCol, 0.8), width: 1.5, dash: [5, 4] });
    const riskCol = relFrame ? col.lidar : col.danger;
    rect(ctx, RISK.x0 * s, -RISK.hw * s, (RISK.x1 - RISK.x0) * s, RISK.hw * 2 * s, { fill: withAlpha(riskCol, relFrame ? 0.12 : 0.26), stroke: riskCol, width: 2 });
    ctx.restore();
    mower2d(ctx, X(mxp), Z(mzp), relFrame ? 0 : st.mh, s);

    // the thing in front
    if (st.hasActor) {
      const ax = X(st.ax);
      const az = Z(st.az);
      if (variant === 'person') {
        circle(ctx, ax, az, Math.max(5, s * 0.3), { fill: '#d4742c', stroke: col.ink, width: 1.5 });
        circle(ctx, ax, az, Math.max(2.5, s * 0.13), { fill: '#e0ac82' });
      } else if (variant === 'animal') {
        ctx.save();
        ctx.translate(ax, az);
        ctx.rotate(st.ah);
        rect(ctx, -s * 0.3, -s * 0.12, s * 0.6, s * 0.24, { fill: '#a9712f', stroke: col.ink, width: 1.2, radius: 3 });
        circle(ctx, s * 0.34, 0, Math.max(3, s * 0.12), { fill: '#a9712f', stroke: col.ink, width: 1.2 });
        ctx.restore();
      } else {
        circle(ctx, ax, az, Math.max(4, s * 0.24), { fill: '#2f7fd1', stroke: col.ink, width: 1.5 });
      }
      if (st.detected) bracket(ctx, ax, az, Math.max(13, s * 0.8), st.inRisk ? col.danger : col.front);
    }
    ctx.restore();
    // legend inside the strip
    text(ctx, 'เขตเสี่ยง', sx + 8, sy + stripH - 8, { size: 13, weight: 700, color: col.danger });
    text(ctx, 'เขตเฝ้าระวัง', sx + 8 + 70, sy + stripH - 8, { size: 13, weight: 700, color: col.warn });

    // ---- table rows
    let y = sy + stripH + gap;
    const detected = relFrame ? st.treesIn > 0 : st.detected;
    row(ctx, col, sx, y, maxW, rowH1, ROW1, detected ? sc.cls : '—', detected ? 'ink' : 'muted');
    y += rowH1 + gap;
    const risk2 = relFrame ? false : st.inRisk;
    row(ctx, col, sx, y, maxW, rowH2, ROW2, risk2 ? 'อยู่ในเขตเสี่ยง' : 'นอกเขต', risk2 ? 'danger' : 'ok');
    y += rowH2 + gap;

    // ---- decision
    const dc = col[st.decTone] || col.ink;
    rect(ctx, sx, y, maxW, decH, { fill: withAlpha(dc, 0.14), stroke: dc, width: 2, radius: 10 });
    text(ctx, st.dec, sx + 14, y + decH / 2 + 1, { size: 26, weight: 700, color: dc, baseline: 'middle' });
    if (st.sub) {
      const off = subOffset(ctx, st.dec);
      wrapped(ctx, st.sub, sx + 14 + off, y + 6, Math.max(80, maxW - 14 - off - 10), { size: 13, weight: 600, color: col.ink, lh: 1.3 });
    }
    y += decH + gap;

    // ---- footer
    wrapped(ctx, FOOTER, sx, y, maxW, { size: 13, weight: 600, color: col.muted });
  }

  return { posterAtEnd: true, duration: 12, aspect: 0.78, title: TITLES[variant] || TITLES.person, draw };
}

function subOffset(ctx, dec) {
  ctx.save();
  ctx.font = '700 26px "Noto Sans Thai", system-ui, sans-serif';
  const w = ctx.measureText(dec).width;
  ctx.restore();
  return w + 12;
}

function bracket(ctx, x, y, r, color) {
  const c = r * 0.45;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    ctx.beginPath();
    ctx.moveTo(x + sx * r, y + sy * (r - c));
    ctx.lineTo(x + sx * r, y + sy * r);
    ctx.lineTo(x + sx * (r - c), y + sy * r);
    ctx.stroke();
  }
  ctx.restore();
}

function row(ctx, col, x, y, w, h, title, value, tone) {
  rect(ctx, x, y, w, h, { fill: col.surface, stroke: col.line, width: 1.5, radius: 10 });
  const th = wrapped(ctx, title, x + 10, y + 5, w - 20, { size: 13, weight: 700, color: col.muted });
  text(ctx, value, x + 10, y + 5 + th + 20, { size: 17, weight: 700, color: tone === 'danger' ? col.danger : tone === 'ok' ? col.ink : tone === 'muted' ? col.muted : col.ink });
}

