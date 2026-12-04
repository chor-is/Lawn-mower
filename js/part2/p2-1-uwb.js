// p2-1-uwb.js (T3): start point from 3 UWB anchors (trilateration). Cases: a ok, b NLOS (blocked), c collinear anchors.
//
// NOTES
// - Ranges are computed from geometry (dist from CP to each anchor). NLOS adds +0.6 m to A2 (illustrative). The residual comes
//   from geom.trilaterate. Threshold for "too inconsistent" = 0.10 m (ตัวอย่าง): PLAN gives no number for the UWB residual.
// - The orchard's own anchor layer is hidden; this module draws its own posts (so they can move in case c).
// - Case b/c timelines are compressed/reshaped slightly so ring growth always finishes before the next phase (see WINDOWS).

import { buildOrchard3D } from '../core/orchard3d.js';
import { createMower } from '../core/mower.js';
import { makeRangeCircle, makePulse, makeWheelbarrow, palette } from '../core/fx.js';
import { circleCircle, trilaterate, dist } from '../core/geom.js';
import { seg, easeInOut } from '../core/anim.js';
import createTrilateration from '../clips/trilateration.js';
import { prepareMap, makeScope, makeDisc, makeAnchorPost, makeDashLine, fitView, f1, f2 } from './p2a-common.js';

const THR = 0.10;
const NLOS_EXTRA = 0.6;
const LINEAR = [{ x: -4, z: -3 }, { x: 4, z: -3 }, { x: 0, z: -3 }];
const WINDOWS = {
  a: [[1, 3.2], [4, 6.2], [7, 9.2]],
  b: [[0.7, 2.2], [2.5, 4.0], [4.3, 5.8]],
  c: [[0.5, 2.5], [2.5, 4.5], [4.5, 6.5]],
};
const VIEW = {
  a: { pos: [-9, 11, 13], target: [0, 0.5, 0] },
  b: { pos: [-9, 11, 13], target: [0, 0.5, 0] },
  c: { pos: [0, 14, 12], target: [0, 0, -2] },
};

let ctx = null;
let world = null;
let orchard = null;
let mower = null;
let scope = null;
let rawMap = null;
let S = null; // per-case state

function disposeCase() {
  scope.clear();
  S = null;
}

function buildCase(id, info) {
  const pal = palette();
  const map = info.map;
  const base = map.anchors.map((a) => ({ id: a.id, x: a.x, z: a.z }));
  const st = {
    id,
    base,
    P: { x: 0, z: 0 },
    win: WINDOWS[id],
    posts: [],
    rings: [],
    holders: [],
    rlabels: [],
    pulses: [],
  };
  st.R0 = base.map((a) => dist(a.x, a.z, 0, 0));
  if (id === 'c') st.R0 = LINEAR.map((a) => dist(a.x, a.z, 0, 0));
  const startPos = id === 'c' ? LINEAR : base;

  for (let i = 0; i < 3; i++) {
    const post = makeAnchorPost();
    post.position.set(startPos[i].x, 0, startPos[i].z);
    scope.obj(post);
    scope.label(post, `A${i + 1}`, { className: 'p2a-uwb', offset: [0, 2.3, 0] });
    st.posts.push(post);

    const ring = makeRangeCircle(startPos[i].x, startPos[i].z, { color: pal.uwb });
    ring.setRadius(0.001);
    scope.fx(ring);
    st.rings.push(ring);

    const holder = scope.obj(new world.THREE.Object3D());
    st.holders.push(holder);
    const lab = scope.label(holder, '', { className: 'p2a-uwb', offset: [0, 0.5, 0] });
    lab.setVisible(false);
    st.rlabels.push(lab);

    const pulse = makePulse({ color: pal.uwb, maxR: 1.3, period: 1.0 });
    pulse.object.position.set(base[i].x, 0, base[i].z);
    scope.fx(pulse);
    st.pulses.push(pulse);
  }

  if (id === 'c') {
    base.forEach((a) => {
      const ghost = makeAnchorPost({ ghost: true });
      ghost.position.set(a.x, 0, a.z);
      scope.obj(ghost);
    });
    st.sym = scope.fx(makeDashLine([{ x: -7, z: -3 }, { x: 7, z: -3 }], { width: 0.1, color: pal.warn, y: 0.05 }));
  }

  if (id === 'b') {
    const wb = makeWheelbarrow();
    wb.position.set(2, 0, -1.5);
    scope.obj(wb);
    st.bent = scope.fx(makeDashLine([{ x: 4, z: -3 }, { x: 2, z: -3 }, { x: 0, z: 0 }], { width: 0.1, color: pal.uwb, y: 0.06 }));
    // residual gap triangle (static: nothing moves in this case)
    const A = base;
    const R = st.R0.map((r, i) => (i === 1 ? r + NLOS_EXTRA : r));
    const fix = trilaterate(A, R);
    const near = (pts) => pts.reduce((b, p) => (!b || dist(p.x, p.z, fix.x, fix.z) < dist(b.x, b.z, fix.x, fix.z) ? p : b), null);
    const p12 = near(circleCircle(A[0].x, A[0].z, R[0], A[1].x, A[1].z, R[1]));
    const p13 = near(circleCircle(A[0].x, A[0].z, R[0], A[2].x, A[2].z, R[2]));
    const p23 = near(circleCircle(A[1].x, A[1].z, R[1], A[2].x, A[2].z, R[2]));
    st.R = R;
    st.fix = fix;
    if (p12 && p13 && p23) {
      const T = world.THREE;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute([p12.x, 0.08, p12.z, p13.x, 0.08, p13.z, p23.x, 0.08, p23.z], 3));
      g.setIndex([0, 1, 2]);
      const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: new T.Color(pal.danger), transparent: true, opacity: 0.6, side: T.DoubleSide, depthWrite: false }));
      m.renderOrder = 4;
      m.visible = false;
      st.tri = scope.obj(m);
    }
  }

  // solution markers
  st.dotA = scope.obj(makeDisc(pal.warn, 0.22));
  st.dotB = scope.obj(makeDisc(pal.warn, 0.22));
  st.dotL = scope.obj(makeDisc(pal.lime, 0.26));
  st.qA = scope.label(st.dotA, '?', { className: 'p2a-q', offset: [0, 0.55, 0] });
  st.qB = scope.label(st.dotB, '?', { className: 'p2a-q', offset: [0, 0.55, 0] });
  st.limePulse = scope.fx(makePulse({ color: pal.lime, maxR: 1.1, period: 1.2 }));
  st.limePulse.object.position.set(0, 0, 0);
  for (const d of [st.dotA, st.dotB, st.dotL, st.limePulse.object]) d.visible = false;
  st.qA.setVisible(false);
  st.qB.setVisible(false);
  return st;
}

function setDot(dot, label, p, vis, scale = 1) {
  dot.visible = vis;
  if (label) label.setVisible(vis);
  if (vis) {
    dot.position.set(p.x, 0.07, p.z);
    dot.scale.setScalar(scale);
  }
}

export default {
  id: 'p2-1',
  title: 'จุดเริ่มด้วยบีคอน UWB',
  cases: [
    {
      id: 'a', title: 'หาตำแหน่งจาก 3 บีคอน', duration: 12, loop: false, panel: 'clip',
      caption: 'เสาบีคอน UWB 3 ต้นปักรอบจุดจอด ตัวรถวัดระยะถึงแต่ละต้นจากเวลาที่คลื่นวิทยุเดินทาง ระยะจากบีคอนหนึ่งต้นคือวงกลมหนึ่งวง สามวงตัดกันที่จุดเดียวคือตำแหน่งรถ',
    },
    {
      id: 'b', title: 'บีคอนถูกบัง', duration: 12, loop: false, panel: 'clip',
      caption: 'ถ้ามีของบังระหว่างรถกับบีคอน คลื่นต้องอ้อม ระยะที่วัดได้จะยาวกว่าจริง วงกลมจึงไม่ตัดกันที่จุดเดียว รถจะไม่ออกตัวและแจ้งคนให้มาตรวจ',
    },
    {
      id: 'c', title: 'ปักบีคอนเรียงเส้นตรง', duration: 12, loop: false, panel: 'clip',
      caption: 'ถ้าปักบีคอนเรียงเป็นแนวเดียวกัน วงกลมจะตัดกันได้สองจุดซ้ายขวาที่ดูถูกพอๆ กัน ระบบแยกไม่ออกว่ารถอยู่ฝั่งไหน จึงต้องปักให้ล้อมจุดจอดเป็นสามเหลี่ยม',
    },
  ],

  mount(c) {
    ctx = c;
    world = c.world;
    scope = makeScope(world);
    const info = prepareMap(c.store);
    rawMap = info.raw;
    orchard = buildOrchard3D(world, info.map, { canopyOpacity: 0.85 });
    world.root.add(orchard.group);
    orchard.setLayerVisible('anchors', false);
    mower = createMower();
    mower.setPose(0, 0, 0);
    world.root.add(mower.object);
    c.registerMower(mower);
    mower.highlight(['uwbTag'], { color: palette().uwb });
  },

  setCase(id, { replay } = {}) {
    void replay;
    disposeCase();
    const info = prepareMap(ctx.store);
    if (info.raw !== rawMap) {
      rawMap = info.raw;
      orchard.update(info.map, 'reset');
      orchard.setLayerVisible('anchors', false);
    }
    S = buildCase(id, info);
    world.setView(fitView(world, VIEW[id]), 1.0);
    if (!replay) ctx.createClip(createTrilateration({ variant: id === 'a' ? 'ok' : id === 'b' ? 'nlos' : 'collinear' }));
  },

  update(t, dt) {
    if (!S) return;
    mower.tick(dt);
    const st = S;
    const id = st.id;
    const P = st.P;

    // anchor positions (case c: move toward the triangle during 7-10 s)
    let A = st.base;
    if (id === 'c') {
      const k = easeInOut(seg(t, 7, 10));
      A = LINEAR.map((a, i) => ({ id: st.base[i].id, x: a.x + (st.base[i].x - a.x) * k, z: a.z + (st.base[i].z - a.z) * k }));
    }
    const R = A.map((a, i) => dist(a.x, a.z, P.x, P.z) + (id === 'b' && i === 1 ? NLOS_EXTRA : 0));
    const live = id === 'c' && t >= 7;
    const prog = st.win.map(([s, e]) => easeInOut(seg(t, s, e)));
    const done = st.win.map(([, e]) => t >= e);

    for (let i = 0; i < 3; i++) {
      st.posts[i].position.set(A[i].x, 0, A[i].z);
      const r = live ? R[i] : R[i] * prog[i];
      st.rings[i].setPosition(A[i].x, A[i].z);
      st.rings[i].setRadius(Math.max(r, 0.001));
      st.rings[i].object.visible = r > 0.01;
      if (id === 'b' && i === 1) st.rings[i].setColor(palette().danger);
      // range label rides on the ring edge facing away from the car (the near edge would pile all three labels on the start point)
      const dx = A[i].x - P.x;
      const dz = A[i].z - P.z;
      const L = Math.hypot(dx, dz) || 1;
      st.holders[i].position.set(A[i].x + (dx / L) * r, 0.1, A[i].z + (dz / L) * r);
      const showLab = done[i] && !live;
      st.rlabels[i].setVisible(showLab);
      if (showLab) st.rlabels[i].setText(`${f1(R[i])} ม.`);
      // 0-1 s pulse around the anchors
      const pul = st.pulses[i];
      const pulseOn = id === 'a' ? t < 1 : t < 0.7;
      pul.object.visible = pulseOn;
      if (pulseOn) pul.update(t);
    }

    const rows = [];
    const rangeRows = () => {
      for (let i = 0; i < 3; i++) if (done[i]) rows.push({ label: `A${i + 1}`, value: `${f1(R[i])} ม.`, tone: id === 'b' && i === 1 ? 'danger' : undefined });
    };

    // markers / HUD / banner per case
    setDot(st.dotA, st.qA, P, false);
    setDot(st.dotB, st.qB, P, false);
    setDot(st.dotL, null, P, false);
    st.limePulse.object.visible = false;
    let banner = null;
    let tone = 'info';

    if (id === 'a') {
      rangeRows();
      if (done[1] && !done[2]) {
        const pts = circleCircle(A[0].x, A[0].z, R[0], A[1].x, A[1].z, R[1]);
        if (pts[0]) setDot(st.dotA, st.qA, pts[0], true);
        if (pts[1]) setDot(st.dotB, st.qB, pts[1], true);
      }
      if (done[2]) {
        const tDone = st.win[2][1];
        setDot(st.dotL, null, P, true);
        st.limePulse.object.visible = true;
        st.limePulse.update(t - tDone);
      }
      if (t >= 10) {
        const fix = trilaterate(A, R);
        rows.push({ label: `ตำแหน่ง (${f2(fix.x)}, ${f2(fix.z)})` });
        banner = 'ยืนยันจุดเริ่มแล้ว';
        tone = 'ok';
      }
    } else if (id === 'b') {
      rangeRows();
      if (st.bent) st.bent.setProgress(seg(t, 2.5, 4.0));
      if (st.tri) st.tri.visible = t >= 6;
      if (t >= 6) {
        const res = st.fix.residual;
        rows.push({ label: `ระยะไม่สอดคล้องกัน ${f2(res)} ม. เกินเกณฑ์`, tone: 'danger' });
        rows.push({ label: `เกณฑ์ ${f2(THR)} ม. (ตัวอย่าง)`, tone: 'muted' });
      }
      if (t >= 9) { banner = 'ไม่ออกตัว · แจ้งคน'; tone = 'danger'; }
    } else {
      st.sym.object.visible = t < 9.5;
      if (done[1] && t < 9.6) {
        const pts = circleCircle(A[0].x, A[0].z, R[0], A[1].x, A[1].z, R[1]);
        const fade = 1 - seg(t, 8.2, 9.5);
        for (const p of pts) {
          const isCp = dist(p.x, p.z, P.x, P.z) < 0.3;
          if (isCp && t < 9.5) setDot(st.dotA, st.qA, p, true);
          else if (!isCp && fade > 0.02) setDot(st.dotB, st.qB, p, true, Math.max(fade, 0.05));
        }
      }
      if (t >= 9.5) {
        setDot(st.dotL, null, P, true);
        st.limePulse.object.visible = true;
        st.limePulse.update(t - 9.5);
      }
      if (done[1] && t < 9.5) rows.push({ label: 'มี 2 คำตอบ แยกไม่ออก', tone: 'warn' });
      if (t >= 9.5) {
        const fix = trilaterate(A, R);
        rows.push({ label: `ตำแหน่ง (${f2(fix.x)}, ${f2(fix.z)})` });
      }
      if (t >= 10) { banner = 'ล้อมเป็นสามเหลี่ยม = จุดเดียว'; tone = 'ok'; }
    }
    ctx.hud.set(rows);
    ctx.hud.banner(banner, tone);
  },

  unmount() {
    if (scope) scope.clear();
    S = null;
    if (mower) { mower.dispose(); mower = null; }
    if (orchard) { orchard.dispose(); orchard = null; }
    if (world) world.resetLights();
    scope = null;
    ctx = null;
    world = null;
    rawMap = null;
  },
};
