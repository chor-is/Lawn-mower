// p1-4-spacing.js (T2): p1-4 กรอกระยะปลูก. Cases a (spacing input, interactive), b (snap detections to the grid).
//
// NOTES:
// - a: the phone mock calls store.setSpacing; the orchard rebuilds through store.subscribe and the camera glides to the
//   new field centre. The dimension arrow between R1-T1 and R1-T2 is rebuilt on every change.
// - b: measured detection dots stay where they were measured. The thin node lines are only as long as the real
//   residual (<= 0.15 m), so they are tiny in the 3D view; the snap-grid clip enlarges them.

import { makeRibbon, makeGroundRing, palette } from '../core/fx.js';
import { treeXZ, isConfirmedTree } from '../core/orchard-data.js';
import { seg, easeInOut } from '../core/anim.js';
import { createAppMock } from './app-mock.js';
import { snapAll } from './p1-common.js';
import { setLayers, makeScope, mountOrchard, anchorLabel, makeDiscMarkers } from './p1-scene.js';
import snapGrid from '../clips/snap-grid.js';

const CAPTION = {
  a: 'กรอกระยะห่างระหว่างต้นโดยเฉลี่ยของสวน เช่น 8 เมตร ระบบใช้ค่านี้วาดตารางแถวและช่วยบอกว่าแต่ละต้นอยู่แถวไหนลำดับที่เท่าไร ในหน้านี้เปลี่ยนค่าแล้วสวนตัวอย่างจะปรับตาม',
  b: 'ตำแหน่งที่สแกนได้คลาดเล็กน้อย ระบบจับแต่ละจุดเข้าช่องตารางที่ใกล้ที่สุดเพื่อตั้งชื่อแถวและลำดับ เช่น R2-T3 ช่องที่ไม่มีต้นยืนยันจะขึ้นว่าต้นหาย ให้คนตรวจอีกครั้ง',
};

let ctx = null;
let orchard = null;
let unsub = null;
let scope = null;
let caseId = 'a';
let cs = null;

function fieldView(map) {
  const f = map.field;
  const cx = (f.xMin + f.xMax) / 2;
  const cz = (f.zMin + f.zMax) / 2;
  const k = Math.max(0.8, (f.xMax - f.xMin) / 48);
  return { pos: [cx, 48 * k, cz + 26 * k], target: [cx, 0, cz] };
}

export default {
  id: 'p1-4',
  title: 'กรอกระยะปลูก',
  cases: [
    { id: 'a', title: 'กรอกระยะเฉลี่ย', duration: null, panel: 'app', caption: CAPTION.a },
    { id: 'b', title: 'จัดจุดเข้าตาราง', duration: 12, loop: false, panel: 'clip', caption: CAPTION.b },
  ],

  mount(c) {
    ctx = c;
    scope = makeScope();
    const m = mountOrchard(c, {
      canopyOpacity: 0.5,
      onChange: (map, change) => { if (caseId === 'a' && cs && cs.onChange) cs.onChange(map, change); },
    });
    orchard = m.orchard;
    unsub = m.unsub;
  },

  setCase(id, { replay } = {}) {
    caseId = id;
    scope.clear();
    cs = { lastPhase: -1 };
    const dur = replay ? 0.4 : 1.0;
    if (id === 'a') setupA(dur, replay);
    else setupB(dur, replay);
  },

  update(t) {
    if (!cs) return;
    if (caseId === 'b') updateB(t);
  },

  unmount() {
    if (scope) scope.clear();
    if (unsub) unsub();
    unsub = null;
    if (orchard) orchard.dispose();
    orchard = null;
    ctx = null;
    cs = null;
  },
};

// ---------------------------------------------------------------------------
// Case a: spacing input
// ---------------------------------------------------------------------------
function setupA(dur, replay) {
  const { world, store } = ctx;
  orchard.setCanopyOpacity(0.5);
  setLayers(orchard, ['field', 'grid', 'trees', 'rings', 'zones', 'anchors', 'checkpoint']);

  const pal = palette();
  const holder = new ctx.THREE.Group();
  world.root.add(holder);
  const lab = anchorLabel(ctx, '', 'ok', 0, 0, 0, [0, 0.8, 0]);
  const st = { ribbon: null, ends: [], spacing: store.getMap().spacing };
  scope.add(() => {
    if (st.ribbon) st.ribbon.dispose();
    for (const e of st.ends) e.dispose();
    lab.dispose();
    holder.removeFromParent();
  });
  const refresh = (map) => {
    if (st.ribbon) st.ribbon.dispose();
    for (const e of st.ends) e.dispose();
    st.ends = [];
    const a = treeXZ(map, 0, 0);
    const b = treeXZ(map, 0, 1);
    st.ribbon = makeRibbon([a, b], { width: 0.12, color: pal.brand, y: 0.1, opacity: 1 });
    holder.add(st.ribbon.object);
    for (const p of [a, b]) {
      const e = makeGroundRing(p.x, p.z, 0.25, { color: pal.brand, width: 0.05, fill: 1 });
      e.object.position.y = 0.11;
      holder.add(e.object);
      st.ends.push(e);
    }
    lab.setPosition((a.x + b.x) / 2, 0, a.z);
    lab.label.setText(`${(Math.round(map.spacing * 10) / 10).toFixed(1)} ม.`);
  };
  refresh(store.getMap());
  cs = {
    ...cs,
    onChange: (map, change) => {
      refresh(map);
      if (change === 'spacing' && map.spacing !== st.spacing) {
        st.spacing = map.spacing;
        world.setView(fieldView(map), 0.8);
      }
    },
  };
  if (!replay) {
    const mock = createAppMock(ctx.panelEl, { store, tab: 'spacing', onNavigate: (h) => ctx.navigate(h) });
    scope.add(() => mock.destroy());
  }
  world.setView(fieldView(store.getMap()), dur);
}

// ---------------------------------------------------------------------------
// Case b: snap to grid
// ---------------------------------------------------------------------------
function setupB(dur, replay) {
  const { world, store } = ctx;
  const map = store.getMap();
  const pal = palette();
  orchard.setCanopyOpacity(0);
  setLayers(orchard, ['field', 'trees', 'props']);
  orchard.setLayerVisible('grid', true);
  orchard.setLayerOpacity('grid', 0);

  const markers = makeDiscMarkers(ctx, map, { radius: 0.35, color: pal.warn, opacity: 0.95, labels: false, y: 0.08 });
  scope.add(() => markers.dispose());

  const { items, missing } = snapAll(map);
  const marks = [];
  const linePts = [];
  for (const it of items) {
    const d = it.det;
    let text = null;
    let tone = 'ok';
    if (!it.snap.onGrid) { text = 'ไม่อยู่ในตาราง'; tone = 'warn'; }
    else if (it.confirmed) { text = it.snap.id; }
    const nodeP = treeXZ(map, it.snap.row, it.snap.col);
    if (it.snap.onGrid) linePts.push(d.x, 0.09, d.z, nodeP.x, 0.09, nodeP.z);
    let a = null;
    if (text) {
      a = anchorLabel(ctx, text, tone, d.x, 0, d.z, it.snap.onGrid ? [0, 0.4, 0] : [0, 0.4, 1.8]); // off-grid labels sit below the dot so they do not cover the tree labels
      a.group.visible = false;
      scope.add(() => a.dispose());
    }
    marks.push({ id: d.id, off: !it.snap.onGrid, label: a, order: marks.length });
  }
  // thin lines from each dot to its grid node
  const THREE = ctx.THREE;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
  const lineMat = new THREE.LineBasicMaterial({ color: new THREE.Color(pal.brand), transparent: true, opacity: 0.9 });
  const lines = new THREE.LineSegments(geo, lineMat);
  lines.frustumCulled = false;
  world.root.add(lines);
  scope.add(() => { lines.removeFromParent(); geo.dispose(); lineMat.dispose(); });

  // missing nodes: amber flashing ring + label
  const miss = missing.map((n) => {
    const ring = makeGroundRing(n.x, n.z, 1.4, { color: pal.warn, width: 0.18, dashed: true, fill: 0.25 });
    ring.object.position.y = 0.1;
    world.root.add(ring.object);
    ring.setVisible(false);
    const a = anchorLabel(ctx, 'ต้นหาย? ตรวจในแอป', 'warn', n.x, 0, n.z, [0, 1.0, 0]);
    a.group.visible = false;
    scope.add(() => { ring.dispose(); a.dispose(); });
    return { ring, label: a };
  });
  cs = { ...cs, markers, marks, miss, items, lineMat, lastN: -1 };
  const f = map.field; // extra room at the bottom for the toolbar
  world.setTopView({ xMin: f.xMin - 2, xMax: f.xMax + 2, zMin: f.zMin - 2, zMax: f.zMax + 5 }, dur);
  void isConfirmedTree;
  if (!replay) ctx.createClip(snapGrid({ map }));
}

function updateB(t) {
  const { markers, marks, miss, lineMat } = cs;
  const dots = seg(t, 0, 2);
  const n = marks.length;
  marks.forEach((m, i) => { markers.show(m.id, i / n < dots || dots >= 1); });
  orchard.setLayerOpacity('grid', easeInOut(seg(t, 2, 4)));
  lineMat.opacity = seg(t, 4, 5.5);
  // labels R#-T# appear one after another during 4..8; off-grid labels at 8
  const k = seg(t, 4, 8);
  marks.forEach((m, i) => {
    if (!m.label) return;
    m.label.group.visible = m.off ? t >= 8 : i / n < k;
  });
  const flash = t >= 8;
  for (const x of miss) {
    x.ring.setVisible(flash);
    x.label.group.visible = flash;
    if (flash) x.ring.object.scale.setScalar(1 + 0.18 * Math.sin(t * 7));
  }
}
