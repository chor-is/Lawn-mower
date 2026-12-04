// dev/t1a-stub.js: stand-in sub-part module used to prove the T1A runtime (never published).
// make(id, title) -> a module object per ARCHITECTURE 6.13 with 3 cases:
//   a = 10 s timeline with a panel clip, b = interactive with an HTML panel, c = 6 s loop without panel.

import { circle, text, line, map2d, fitBounds } from '../js/clips/draw2d.js';

export function make(id, title) {
  let ctx = null;
  let box = null;
  let tile = null;
  let lbl = null;
  let unsub = null;
  let caseId = 'a';
  let phase = -1;
  let clicks = 0;

  return {
    id,
    title,
    cases: [
      { id: 'a', title: 'ไทม์ไลน์ 10 วินาที', duration: 10, loop: false, panel: 'clip', caption: `ทดสอบ ${id} กรณี a: กล่องเลื่อนไปตามแกน x มีแผงคลิปด้านข้าง ป้ายและ HUD เปลี่ยนตามเวลา` },
      { id: 'b', title: 'โต้ตอบ (ไม่มีไทม์ไลน์)', duration: null, panel: 'app', caption: `ทดสอบ ${id} กรณี b: กรณีโต้ตอบ ไม่มีปุ่มเล่นหรือเล่นซ้ำ แผงด้านข้างเป็น HTML` },
      { id: 'c', title: 'วนซ้ำ 6 วินาที', duration: 6, loop: true, panel: 'none', caption: `ทดสอบ ${id} กรณี c: วนซ้ำ ไม่มีแผงด้านข้าง ภาพกว้างเต็มแถว` },
    ],

    mount(c) {
      ctx = c;
      const { THREE, world } = c;
      box = new THREE.Mesh(
        new THREE.BoxGeometry(2, 1, 1.2),
        new THREE.MeshStandardMaterial({ color: 0x013927 }),
      );
      box.position.set(26, 0.5, 18);
      box.castShadow = true;
      world.root.add(box);
      tile = new THREE.Mesh(
        new THREE.PlaneGeometry(48, 32),
        new THREE.MeshBasicMaterial({ color: 0xd7ed87, transparent: true, opacity: 0.25 }),
      );
      tile.rotation.x = -Math.PI / 2;
      tile.position.set(26, 0.02, 18);
      world.root.add(tile);
      lbl = world.labels.add(box, `กล่องทดสอบ ${id}`, { tone: 'ok', offset: [0, 1.4, 0] });
      // store subscription proves subscribe/unsubscribe
      unsub = c.store.subscribe(() => {});
    },

    setCase(cid, { replay }) {
      caseId = cid;
      phase = -1;
      const { world, panelEl } = ctx;
      world.setView({ pos: [26, 30, 46], target: [26, 0, 18] }, replay ? 0.4 : 1.0);
      if (replay) return; // panel is kept on replay
      if (cid === 'a') {
        ctx.createClip({
          title: 'คลิปตัวอย่าง (วงกลมเคลื่อนที่)',
          duration: 8,
          draw(g, t, w, h, col) {
            const map = ctx.store.getMap();
            const tf = fitBounds({ xMin: -4, xMax: 52, zMin: -4, zMax: 36 }, w, h, 10);
            map2d(g, tf, map);
            const x = 2 + (t / 8) * 46;
            circle(g, tf.x(x), tf.y(18), 7, { fill: col.brand, stroke: col.lime, width: 2 });
            line(g, [[tf.x(2), tf.y(18)], [tf.x(x), tf.y(18)]], { color: col.lime, width: 3 });
            text(g, `t = ${t.toFixed(1)}`, 10, 22, { size: 14, color: col.ink });
          },
        });
      } else if (cid === 'b') {
        panelEl.innerHTML = '<p>แผงทดสอบ (HTML)</p><button type="button" class="ts-chip" data-k>กดทดสอบ: 0</button>';
        clicks = 0;
        const btn = panelEl.querySelector('[data-k]');
        btn.addEventListener('click', () => { clicks++; btn.textContent = `กดทดสอบ: ${clicks}`; });
      }
    },

    update(t) {
      if (!box) return;
      const { hud } = ctx;
      if (caseId === 'a') {
        box.position.x = 10 + (t / 10) * 32;
        hud.set([
          { label: 'เวลา', value: `${t.toFixed(1)} วิ` },
          { label: 'โหมด: ขับด้วยรีโมท' },
          { label: 'สถานะ', value: t > 6 ? 'เตือน' : 'ปกติ', tone: t > 6 ? 'warn' : 'ok' },
        ]);
        const ph = t < 3 ? 0 : t < 6 ? 1 : 2;
        if (ph !== phase) {
          phase = ph;
          hud.banner(['เริ่ม', 'ครึ่งทาง', 'หยุดรอ'][ph], ['info', 'ok', 'danger'][ph]);
          lbl.setTone(['ok', 'info', 'danger'][ph]);
          lbl.setText(['เริ่ม', 'ครึ่งทาง', 'หยุดรอ'][ph]);
        }
      } else if (caseId === 'b') {
        box.position.x = 26 + Math.sin(t) * 6;
        hud.set([{ label: 'โต้ตอบ', value: `${t.toFixed(0)} วิ` }]);
      } else {
        box.position.x = 10 + (t / 6) * 32;
        box.position.z = 18 + Math.sin(t * 2) * 4;
        hud.set([]);
        hud.banner(t > 3 ? 'ช่วงหลัง' : null, 'warn');
      }
    },

    unmount() {
      if (unsub) unsub();
      unsub = null;
      ctx = null;
      box = null;
      tile = null;
      lbl = null;
    },
  };
}
