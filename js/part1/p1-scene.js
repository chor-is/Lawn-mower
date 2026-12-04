// p1-scene.js (T2): small 3D helpers shared by the Part 1 sub-part modules (orchard layer presets, disc markers,
// label anchors, per-case disposal scope, orchard + store wiring).
//
// NOTE: extra file beyond ARCHITECTURE section 2 (kept inside js/part1/, owned by T2).

import { buildOrchard3D } from '../core/orchard3d.js';
import { palette } from '../core/fx.js';

export const ALL_LAYERS = ['field', 'lanes', 'grid', 'trees', 'props', 'rings', 'zones', 'anchors', 'checkpoint', 'markers'];

// Show exactly the listed orchard layers (full opacity).
export function setLayers(orchard, visible) {
  for (const n of ALL_LAYERS) {
    orchard.setLayerOpacity(n, 1);
    orchard.setLayerVisible(n, visible.includes(n));
  }
}

// Disposal scope for everything a case creates (cleared by setCase and unmount).
export function makeScope() {
  const fns = [];
  return {
    add(fn) { fns.push(fn); return fn; },
    clear() {
      for (const fn of fns.splice(0).reverse()) {
        try { fn(); } catch (err) { console.error('[p1] dispose failed', err); }
      }
    },
  };
}

// Orchard + store wiring used by every Part 1 sub-part. Returns { orchard, unsub }.
export function mountOrchard(ctx, opts = {}) {
  const orchard = buildOrchard3D(ctx.world, ctx.store.getMap(), opts);
  ctx.world.root.add(orchard.group);
  const unsub = ctx.store.subscribe((map, change) => {
    orchard.update(map, change);
    if (opts.onChange) opts.onChange(map, change);
  });
  return { orchard, unsub };
}

// A THREE.Group at (x, y, z) carrying one CSS2D label.
export function anchorLabel(ctx, text, tone, x, y, z, offset = [0, 0, 0]) {
  const group = new ctx.THREE.Group();
  group.position.set(x, y, z);
  ctx.world.root.add(group);
  const label = ctx.world.labels.add(group, text, { tone, offset });
  return {
    group, label,
    setPosition(px, py, pz) { group.position.set(px, py, pz); },
    dispose() { label.remove(); group.removeFromParent(); },
  };
}

// Flat disc markers at detection positions (the LiDAR "found something here" discs).
// Trees get a small R#-T# label. Returns { group, items: Map(detId -> { group, label }), place(id, x, z), show(id, b), dispose }.
export function makeDiscMarkers(ctx, map, { color, opacity = 0.75, radius = 0.8, y = 0.06, labelTone = 'ok', labels = true } = {}) {
  const { THREE, world } = ctx;
  const root = new THREE.Group();
  const geo = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color || palette().lime), transparent: true, opacity, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const items = new Map();
  for (const d of map.detections) {
    const g = new THREE.Group();
    g.position.set(d.x, 0, d.z);
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(radius, 1, radius);
    m.position.y = y;
    m.renderOrder = 4;
    g.add(m);
    let label = null;
    if (labels && d.treeId) label = world.labels.add(g, d.treeId, { tone: labelTone, offset: [0, 1.3, 0] });
    root.add(g);
    items.set(d.id, { group: g, label, det: d });
  }
  world.root.add(root);
  return {
    group: root, items,
    place(id, x, z) { const it = items.get(id); if (it) it.group.position.set(x, 0, z); },
    show(id, b) { const it = items.get(id); if (it) it.group.visible = b; },
    setColor(c) { mat.color.set(c); },
    dispose() {
      for (const it of items.values()) if (it.label) it.label.remove();
      root.removeFromParent();
      geo.dispose();
      mat.dispose();
    },
  };
}
