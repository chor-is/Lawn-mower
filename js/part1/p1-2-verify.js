// p1-2-verify.js (T2): p1-2 ยืนยันต้นไม้ในแอป. Cases a (connect), b (tap tree / not tree, interactive), c (why a human checks).
//
// NOTES:
// - Case b: the phone mock writes through store.setDetectionLabel; the orchard (rings + markers) follows via
//   store.subscribe. Clicking a marker in 3D toggles it too (pointer must not have moved: drag = orbit).
// - Case c shows a grass tuft around R3-T5 (fx.makeGrassPatch) and tours four objects with one setView per 4 s.

import { createMower } from '../core/mower.js';
import { makeWifiWaves, makeGrassPatch } from '../core/fx.js';
import { isConfirmedTree, kindThai } from '../core/orchard-data.js';
import { phaseOf } from '../core/anim.js';
import { createAppMock } from './app-mock.js';
import { detectionState } from './p1-common.js';
import { setLayers, makeScope, mountOrchard, anchorLabel } from './p1-scene.js';
import wifiConnect from '../clips/wifi-connect.js';

const CAPTION = {
  a: 'ESP32 บนรถปล่อย Wi-Fi ของตัวเอง ไม่ต้องใช้อินเทอร์เน็ต ใช้มือถือหรือโน้ตบุ๊กเชื่อมต่อ Wi-Fi ชื่อ TaSuan-Setup แล้วเปิดหน้าเว็บ 192.168.4.1 ก็เข้าแอปตั้งค่าได้ทันที',
  b: 'ทุกจุดที่ LiDAR เจอขึ้นเป็นวงในแอป แตะที่วงเพื่อสลับว่าเป็นต้นไม้จริงหรือไม่ ของที่ไม่ใช่ต้นไม้จะไม่ถูกใช้เป็นจุดอ้างอิงตอนวิ่ง ลองแตะในแผงด้านข้างได้เลย',
  c: 'LiDAR เห็นแค่รูปทรง เสาไม้ ถังน้ำ หรือท่อ อาจดูเหมือนลำต้น ส่วนต้นจริงที่หญ้าบังอาจถูกเดาว่าไม่ใช่ต้น การตรวจจับจึงไม่มีทางถูก 100% คนในสวนต้องเป็นคนยืนยันครั้งสุดท้าย',
};

let ctx = null;
let orchard = null;
let unsub = null;
let mower = null;
let scope = null;
let caseId = 'a';
let cs = null;

export default {
  id: 'p1-2',
  title: 'ยืนยันต้นไม้ในแอป',
  cases: [
    { id: 'a', title: 'เชื่อมต่อแอป', duration: 10, loop: true, panel: 'clip', caption: CAPTION.a },
    { id: 'b', title: 'แตะเลือก ต้นไม้ / ไม่ใช่ต้นไม้', duration: null, panel: 'app', caption: CAPTION.b },
    { id: 'c', title: 'ทำไมต้องให้คนตรวจ', duration: 16, loop: false, panel: 'none', caption: CAPTION.c },
  ],

  mount(c) {
    ctx = c;
    scope = makeScope();
    const m = mountOrchard(c, {
      canopyOpacity: 0.5,
      onChange: (map) => { if (caseId === 'b') onMapChange(map); },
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
    else setupC(dur);
  },

  update(t, dt) {
    if (!cs) return;
    mower.tick(dt);
    if (caseId === 'a') cs.waves.update(t);
    else if (caseId === 'c') updateC(t);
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

// ---------------------------------------------------------------------------
// Case a: ESP32 Wi-Fi
// ---------------------------------------------------------------------------
function setupA(dur, replay) {
  const { world } = ctx;
  orchard.setCanopyOpacity(0.5);
  setLayers(orchard, ['trees', 'checkpoint']);
  mower.object.visible = true;
  mower.setPose(0, 0, 0);
  mower.highlight(['controlBox'], { color: '#d7ed87', pulse: true });
  const waves = makeWifiWaves({ period: 1.5 });
  const frame = mower.sensors.controlBox;
  frame.add(waves.object);
  scope.add(() => waves.dispose());
  const label = world.labels.add(frame, 'ESP32 ปล่อย Wi-Fi', { tone: 'ok', offset: [0, 0.45, 0] });
  scope.add(() => label.remove());
  cs = { ...cs, waves };
  world.setView({ pos: [-2.2, 1.8, 2.6], target: [0, 0.5, 0] }, dur);
  if (!replay) ctx.createClip(wifiConnect());
}

// ---------------------------------------------------------------------------
// Case b: tap to label (interactive)
// ---------------------------------------------------------------------------
function setupB(dur, replay) {
  const { world, store } = ctx;
  orchard.setCanopyOpacity(0.35);
  setLayers(orchard, ['field', 'trees', 'props', 'rings', 'anchors', 'checkpoint', 'markers']);
  orchard.showMarkers(true);
  const pick = anchorLabel(ctx, '', 'ok', 0, 0, 0, [0, 2.4, 0]);
  pick.group.visible = false;
  scope.add(() => pick.dispose());
  cs = { ...cs, pick, selId: null, mock: null };

  if (!replay) {
    cs.mock = createAppMock(ctx.panelEl, {
      store,
      tab: 'verify',
      onNavigate: (h) => ctx.navigate(h),
      onSelect: (id) => select(id, true),
    });
    scope.add(() => { if (cs && cs.mock) cs.mock.destroy(); });
  }

  // click a marker in 3D
  const canvas = world.canvas;
  let down = null;
  const onDown = (e) => { down = { x: e.clientX, y: e.clientY }; };
  const onClick = (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const hits = world.pick(e.clientX, e.clientY, Array.from(orchard.markers.values()));
    for (const h of hits) {
      let o = h.object;
      while (o && !(o.userData && o.userData.detId)) o = o.parent;
      if (o) {
        const d = store.getMap().detections.find((x) => x.id === o.userData.detId);
        if (d) {
          store.setDetectionLabel(d.id, !isConfirmedTree(d));
          select(d.id, true);
          if (cs && cs.mock) cs.mock.select(d.id);
        }
        break;
      }
    }
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('click', onClick);
  scope.add(() => {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('click', onClick);
    orchard.showMarkers(false);
  });

  world.setView({ pos: [26, 40, 40], target: [26, 0, 18] }, dur);
}

function select(id, glide) {
  if (!cs || caseId !== 'b') return;
  const { world, store } = ctx;
  const map = store.getMap();
  // clear the previous selection ring
  if (cs.selId && cs.selId !== id) {
    const prev = map.detections.find((d) => d.id === cs.selId);
    if (prev) orchard.setMarkerState(prev.id, detectionState(prev));
  }
  cs.selId = id;
  const d = map.detections.find((x) => x.id === id);
  if (!d) return;
  orchard.setMarkerState(id, 'selected');
  cs.pick.group.visible = true;
  cs.pick.setPosition(d.x, 0, d.z);
  cs.pick.label.setText(isConfirmedTree(d) ? 'ต้นไม้' : 'ไม่ใช่ต้นไม้');
  cs.pick.label.setTone(isConfirmedTree(d) ? 'ok' : 'muted');
  if (glide) world.setView({ pos: [d.x - 4, 6, d.z + 6], target: [d.x, 0.5, d.z] }, 0.8);
}

function onMapChange(map) {
  if (!cs || !cs.selId) return;
  const d = map.detections.find((x) => x.id === cs.selId);
  if (!d) return;
  // orchard.update rebuilt the marker icons: re-apply the selection ring and the label text
  orchard.setMarkerState(d.id, 'selected');
  cs.pick.setPosition(d.x, 0, d.z);
  cs.pick.label.setText(isConfirmedTree(d) ? 'ต้นไม้' : 'ไม่ใช่ต้นไม้');
  cs.pick.label.setTone(isConfirmedTree(d) ? 'ok' : 'muted');
}

// ---------------------------------------------------------------------------
// Case c: tour of false / hidden detections
// ---------------------------------------------------------------------------
function setupC() {
  const { world, store } = ctx;
  orchard.setCanopyOpacity(0.35);
  setLayers(orchard, ['field', 'trees', 'props']);
  const map = store.getMap();
  const byKind = (k) => map.detections.find((d) => d.kind === k);
  const weak = map.detections.find((d) => d.treeId === 'R3-T5') || map.detections.find((d) => d.kind === 'tree' && d.confidence < 0.5);
  const post = byKind('post');
  const bucket = byKind('bucket');
  const pipe = byKind('pipe');
  const stops = [
    post && { d: post, text: 'เสาไม้: กลมคล้ายลำต้น' },
    bucket && { d: bucket, text: 'ถังน้ำ: ทรงกระบอก' },
    pipe && { d: pipe, text: 'ท่อปั๊มน้ำ: ตั้งตรงเหมือนต้นเล็ก' },
    weak && { d: weak, text: `ต้นจริง แต่หญ้าบัง ความมั่นใจ ${Math.round(weak.confidence * 100)}% (ตัวอย่าง)` },
  ].filter(Boolean);
  const labels = stops.map((s) => {
    const a = anchorLabel(ctx, s.text, 'default', s.d.x, 0, s.d.z, [0, 2.2, 0]);
    a.group.visible = false;
    scope.add(() => a.dispose());
    return a;
  });
  if (weak) {
    const g = makeGrassPatch(weak.x - 1.3, weak.z - 1.3, weak.x + 1.3, weak.z + 1.3, { density: 45, height: 0.7 });
    ctx.world.root.add(g.object || g);
    scope.add(() => (g.dispose ? g.dispose() : null));
  }
  cs = { ...cs, stops, labels };
  void kindThai;
  world.setView({ pos: [26, 30, 46], target: [26, 0, 18] }, 0.6);
}

function updateC(t) {
  const { world, hud } = ctx;
  const { stops, labels } = cs;
  const idx = Math.min(stops.length - 1, Math.floor(t / 4));
  if (idx !== cs.lastPhase) {
    cs.lastPhase = idx;
    const d = stops[idx].d;
    world.setView({ pos: [d.x - 3, 3.5, d.z + 4.5], target: [d.x, 0.6, d.z] }, 1.0);
  }
  labels.forEach((l, i) => { l.group.visible = i === idx; });
  hud.set([{ label: 'LiDAR เห็นรูปทรง ไม่รู้ว่าเป็นอะไร' }]);
  void phaseOf;
}
