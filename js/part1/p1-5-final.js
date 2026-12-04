// p1-5-final.js (T2): p1-5 แผนที่สุดท้าย. Cases a (top view build-up) and b (3D orbit).
//
// NOTES:
// - Both cases show the REVIEWED map: detections the user has not reviewed are resolved to ground truth (real trees =
//   tree; post / bucket / pipe = not tree), explicit edits from p1-2 / p1-3 / p1-4 are kept. Because the store map is not
//   changed, Part 2 planners still see the unreviewed store map (see the T2 report).
// - The orchard is built from that reviewed map and refreshed with orchard.update on every store change.

import { buildOrchard3D } from '../core/orchard3d.js';
import { seg } from '../core/anim.js';
import { createLegend } from './app-mock.js';
import { reviewedMap, mapBounds } from './p1-common.js';
import { setLayers, makeScope } from './p1-scene.js';
import finalMap from '../clips/final-map.js';

const CAPTION = {
  a: 'นี่คือแผนที่หลังตั้งค่าครบ มีต้นไม้ที่ยืนยันแล้ว วงห้ามรอบต้น เขตแดง จุดเริ่ม และบีคอน UWB 3 ต้น รถใช้แผนที่นี้วางเส้นทางตัดหญ้าทุกครั้งที่ออกงาน',
  b: 'มุมเดียวกันในแบบ 3 มิติ ลากเพื่อหมุนดูรอบสวนได้ ช่องระหว่างแถวคือพื้นที่ที่รถจะตัด ส่วนโคนต้นและเขตแดงจะถูกเว้นไว้',
};

let ctx = null;
let orchard = null;
let unsub = null;
let scope = null;
let caseId = 'a';
let lastKey = -1;

export default {
  id: 'p1-5',
  title: 'แผนที่สุดท้าย',
  cases: [
    { id: 'a', title: 'มุมบน', duration: 10, loop: false, panel: 'clip', caption: CAPTION.a },
    { id: 'b', title: 'มุม 3 มิติ', duration: 20, loop: true, panel: 'legend', caption: CAPTION.b },
  ],

  mount(c) {
    ctx = c;
    scope = makeScope();
    orchard = buildOrchard3D(c.world, reviewedMap(c.store.getMap()), { canopyOpacity: 0.3 });
    c.world.root.add(orchard.group);
    unsub = c.store.subscribe((map, change) => {
      orchard.update(reviewedMap(map), change);
    });
  },

  setCase(id, { replay } = {}) {
    caseId = id;
    lastKey = -1;
    const { world, store } = ctx;
    const map = reviewedMap(store.getMap());
    orchard.update(map, 'reset');
    if (id === 'a') {
      orchard.setCanopyOpacity(0.3);
      setLayers(orchard, ['field', 'grid', 'trees', 'rings', 'zones', 'anchors', 'checkpoint', 'lanes']);
      applyBuild(0);
      const b = mapBounds(map, 4); // a little extra room at the bottom for the toolbar
      world.setTopView({ ...b, zMax: b.zMax + 6 }, replay ? 0.4 : 1.0);
    } else {
      orchard.setCanopyOpacity(0.6);
      setLayers(orchard, ['field', 'grid', 'trees', 'rings', 'zones', 'anchors', 'checkpoint', 'lanes']);
      const f = map.field; // PLAN: centre (26,0,18) radius 46 height 24 at S = 8; scaled to the field when the spacing changed
      const k = Math.max(0.8, (f.xMax - f.xMin) / 48);
      world.autoOrbit({ center: [(f.xMin + f.xMax) / 2, 0, (f.zMin + f.zMax) / 2], radius: 46 * k, height: 24 * k, period: 20 });
    }
    if (!replay) {
      if (id === 'a') ctx.createClip(finalMap({ map }));
      scope.clear();
      const lg = createLegend(ctx.panelEl, map, store.getMap());
      scope.add(() => lg.destroy());
    }
  },

  update(t) {
    if (caseId === 'a') applyBuild(t);
  },

  unmount() {
    if (scope) scope.clear();
    if (unsub) unsub();
    unsub = null;
    if (orchard) orchard.dispose();
    orchard = null;
    ctx = null;
  },
};

// layers fade in: field+grid 0-2, trees 2-4, rings 4-6, zones 6-8, checkpoint + anchors + lanes 8-10
function applyBuild(t) {
  const key = Math.round(Math.min(t, 10) * 50);
  if (key === lastKey) return;
  lastKey = key;
  orchard.setLayerOpacity('field', seg(t, 0, 2));
  orchard.setLayerOpacity('grid', seg(t, 0, 2));
  orchard.setLayerOpacity('trees', seg(t, 2, 4));
  orchard.setLayerOpacity('rings', seg(t, 4, 6));
  orchard.setLayerOpacity('zones', seg(t, 6, 8));
  orchard.setLayerOpacity('checkpoint', seg(t, 8, 10));
  orchard.setLayerOpacity('anchors', seg(t, 8, 10));
  orchard.setLayerOpacity('lanes', seg(t, 8, 10));
}
