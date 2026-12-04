// p1-3-zones.js (T2): p1-3 กำหนดเขตห้ามเข้า. Cases a (ring radius slider), b (draw pond / ditch / hole), c (inflation).
//
// NOTES:
// - a and b are interactive: the phone mock writes to the store (setRingRadius, addZone, removeZone, resetZones) and the
//   orchard updates through store.subscribe. Edits persist (store -> localStorage).
// - c uses measured positions of R1-T2 and the live ring radius from the store (default 1.5 m + 0.33 m).

import { createMower, MOWER_DIMS } from '../core/mower.js';
import { makeRibbon, makeGroundRing, makeFootprint, palette } from '../core/fx.js';
import { DEFAULTS } from '../core/orchard-data.js';
import { makeSampler } from '../core/geom.js';
import { seg, lerp } from '../core/anim.js';
import { createAppMock } from './app-mock.js';
import { setLayers, makeScope, mountOrchard, anchorLabel } from './p1-scene.js';
import inflation from '../clips/inflation.js';

const CAPTION = {
  a: 'ทุกต้นมีวงห้ามเข้ารัศมี 1.5 เมตรจากกลางลำต้นเป็นค่าเริ่มต้น กันใบมีดโดนโคนและรากตื้นของทุเรียน ปรับรัศมีได้ในแอป วงจะเปลี่ยนตามทันที',
  b: 'เลือกชนิดเขต แล้วแตะบนแผนที่เพื่อวาง เขตสีแดงคือที่ที่รถห้ามเข้าและห้ามเข้าใกล้ แตะปุ่มลบแล้วแตะเขตเดิมเพื่อเอาออก',
  c: 'เส้นทางคิดจากจุดกลางรถ แต่ตัวรถกว้างราว 65 ซม. ระบบจึงขยายทุกเขตออกอีกครึ่งตัวรถก่อนวางเส้นทาง ขอบรถจึงไม่ล้ำเข้าเขตแดง',
};

let ctx = null;
let orchard = null;
let unsub = null;
let mower = null;
let scope = null;
let caseId = 'a';
let cs = null;

export default {
  id: 'p1-3',
  title: 'กำหนดเขตห้ามเข้า',
  cases: [
    { id: 'a', title: 'วงรอบโคนต้น', duration: null, panel: 'app', caption: CAPTION.a },
    { id: 'b', title: 'วาดบ่อน้ำ คูน้ำ หลุม', duration: null, panel: 'app', caption: CAPTION.b },
    { id: 'c', title: 'เว้นระยะเผื่อตัวรถ', duration: 12, loop: false, panel: 'clip', caption: CAPTION.c },
  ],

  mount(c) {
    ctx = c;
    scope = makeScope();
    const m = mountOrchard(c, {
      canopyOpacity: 0.35,
      onChange: (map, change) => { if (caseId === 'a' && cs && cs.refreshDim) cs.refreshDim(map, change); },
    });
    orchard = m.orchard;
    unsub = m.unsub;
    mower = createMower();
    c.world.root.add(mower.object);
    c.registerMower(mower);
  },

  setCase(id, { replay } = {}) {
    caseId = id;
    scope.clear();
    cs = { lastPhase: -1 };
    mower.clearHighlight();
    mower.setBlade(false);
    mower.object.visible = false;
    const dur = replay ? 0.4 : 1.0;
    if (id === 'a') setupA(dur, replay);
    else if (id === 'b') setupB(dur, replay);
    else setupC(dur, replay);
  },

  update(t, dt) {
    if (!cs) return;
    if (caseId === 'c') updateC(t, dt);
  },

  unmount() {
    if (scope) scope.clear();
    if (unsub) unsub();
    unsub = null;
    if (mower) mower.dispose();
    if (orchard) orchard.dispose();
    mower = null;
    orchard = null;
    ctx = null;
    cs = null;
  },
};

function mountMock(tab, replay) {
  if (replay) return;
  const mock = createAppMock(ctx.panelEl, {
    store: ctx.store,
    tab,
    onNavigate: (h) => ctx.navigate(h),
  });
  scope.add(() => mock.destroy());
}

// ---------------------------------------------------------------------------
// Case a: ring radius with a dimension line on R2-T3
// ---------------------------------------------------------------------------
function setupA(dur, replay) {
  const { world } = ctx;
  orchard.setCanopyOpacity(0.3);
  setLayers(orchard, ['field', 'trees', 'rings', 'zones', 'checkpoint']);

  const pal = palette();
  const holder = new ctx.THREE.Group();
  world.root.add(holder);
  const mid = anchorLabel(ctx, '', 'default', 0, 0, 0, [0, 0.9, 0]);
  const state = { ribbon: null, ends: [] };
  scope.add(() => {
    if (state.ribbon) state.ribbon.dispose();
    for (const e of state.ends) e.dispose();
    mid.dispose();
    holder.removeFromParent();
  });

  const refreshDim = (map) => {
    if (state.ribbon) state.ribbon.dispose();
    for (const e of state.ends) e.dispose();
    state.ends = [];
    const det = map.detections.find((d) => d.treeId === 'R2-T3');
    const tree = map.trees.find((t) => t.id === 'R2-T3');
    const p = det || tree;
    if (!p) { mid.group.visible = false; state.ribbon = null; return; }
    const r = map.ringRadius;
    mid.group.visible = true;
    state.ribbon = makeRibbon([{ x: p.x, z: p.z }, { x: p.x + r, z: p.z }], { width: 0.07, color: pal.ink, y: 0.09, opacity: 1 });
    holder.add(state.ribbon.object);
    for (const x of [p.x, p.x + r]) {
      const e = makeGroundRing(x, p.z, 0.12, { color: pal.ink, width: 0.04, fill: 1 });
      e.object.position.y = 0.1;
      holder.add(e.object);
      state.ends.push(e);
    }
    mid.setPosition(p.x + r / 2, 0, p.z);
    mid.label.setText(`${(Math.round(r * 10) / 10).toFixed(1)} ม.`);
    mid.label.setTone('warn');
  };
  refreshDim(ctx.store.getMap());
  cs = { ...cs, refreshDim };
  mountMock('zones-ring', replay);
  world.setView({ pos: [20, 14, 24], target: [22, 0, 14] }, dur);
}

// ---------------------------------------------------------------------------
// Case b: draw zones
// ---------------------------------------------------------------------------
function setupB(dur, replay) {
  const { world } = ctx;
  orchard.setCanopyOpacity(0.35);
  setLayers(orchard, ['field', 'trees', 'rings', 'zones', 'anchors', 'checkpoint']);
  mountMock('zones-draw', replay);
  world.setView({ pos: [26, 45, 36], target: [26, 0, 18] }, dur);
}

// ---------------------------------------------------------------------------
// Case c: inflated ring, mower grazes it
// ---------------------------------------------------------------------------
function setupC(dur, replay) {
  const { world, store } = ctx;
  orchard.setCanopyOpacity(0.3);
  setLayers(orchard, ['field', 'trees', 'props', 'rings', 'checkpoint']);
  const map = store.getMap();
  const pal = palette();
  const det = map.detections.find((d) => d.treeId === 'R1-T2');
  const tree = map.trees.find((t) => t.id === 'R1-T2');
  const p = det || tree;
  const R = map.ringRadius;
  const hw = DEFAULTS.mowerHalfWidth;
  const zPath = p.z + R + hw;

  const red = makeGroundRing(p.x, p.z, R, { color: pal.danger, width: 0.07, fill: 0.14 });
  const amber = makeGroundRing(p.x, p.z, R + hw, { color: pal.warn, width: 0.07, dashed: true });
  red.object.position.y = 0.06;
  amber.object.position.y = 0.07;
  world.root.add(red.object, amber.object);
  scope.add(() => { red.dispose(); amber.dispose(); });
  const lbl = anchorLabel(ctx, 'ขยายอีกครึ่งตัวรถ 0.33 ม.', 'warn', p.x - R * 0.7, 0, p.z - R * 0.9, [0, 0.5, 0]);
  scope.add(() => lbl.dispose());
  const path = makeRibbon([{ x: 8, z: zPath }, { x: 20, z: zPath }], { width: 0.08, color: pal.brand, y: 0.05, opacity: 0.8 });
  world.root.add(path.object);
  scope.add(() => path.dispose());
  const fp = makeFootprint(MOWER_DIMS.length, MOWER_DIMS.width, { color: pal.lime });
  mower.object.add(fp.object);
  scope.add(() => fp.dispose());
  mower.object.visible = true;
  mower.setPose(8, zPath, 0);
  const note = anchorLabel(ctx, 'ขอบรถไม่ล้ำเขต', 'ok', p.x, 0, zPath, [0, 1.0, 0]);
  scope.add(() => note.dispose());

  cs = { ...cs, red, amber, lbl, note, zPath };
  amber.setVisible(false);
  lbl.group.visible = false;
  note.group.visible = false;
  world.setView({ pos: [9.5, 5, 11], target: [14, 0, 6.8] }, dur); // PLAN: (10,5,17)->(14,0,11) is blocked by row R2, so the camera sits in lane L1 looking at R1-T2
  if (!replay) ctx.createClip(inflation());
}

function updateC(t) {
  const { amber, lbl, note, zPath } = cs;
  amber.setVisible(t >= 0.8);
  amber.object.scale.setScalar(t >= 0.8 ? lerp(0.6, 1, seg(t, 0.8, 2.4)) : 0.6);
  lbl.group.visible = t >= 1.8;
  const u = seg(t, 3, 10);
  const x = lerp(8, 20, u);
  mower.setPose(x, zPath, 0);
  const w = (x - 8) / MOWER_DIMS.wheelR;
  mower.setWheelRotation(w, w);
  note.group.visible = t >= 10;
}
