// orchard3d.js (T1B) - 3D orchard builder. Contract: ARCHITECTURE 6.8.
//
// NOTES (interpretations / extras):
//  - Trees/props sit at GROUND-TRUTH positions (map.trees / false detections); markers and rings sit at MEASURED positions.
//  - Marker state for a detection with no review: autoIsTree -> 'tree'; not auto and confidence < 0.5 -> 'unknown' (amber ?);
//    otherwise 'nottree'. userIsTree true/false overrides. setMarkerState(id, 'selected') adds a cream ring on top of the
//    current colour (any other state removes it).
//  - Layers that carry CSS2D labels (zones, anchors, checkpoint) hide/show their labels together with the layer.
//  - Extra: orchard.getMarker(detId), orchard.layers (name -> Group), orchard.triangles().

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng32 } from './geom.js';
import { DEFAULTS, laneBands, zonesWorld, confirmedTrees, treeXZ, zoneThai } from './orchard-data.js';
import { palette, disposeObject, dashedRingGeometry } from './fx.js';

const LAYER_NAMES = ['field', 'lanes', 'grid', 'trees', 'props', 'rings', 'zones', 'anchors', 'checkpoint', 'markers'];

// dashed axis-aligned rectangle outline as flat quads (relative to its own origin)
function dashedRectGeometry(x0, z0, x1, z1, w, dash = 0.5, gap = 0.35, y = 0) {
  const pos = [];
  const idx = [];
  let n = 0;
  const quad = (ax, az, bx, bz) => {
    // quad between A and B with half-width w/2 across the segment
    const dx = bx - ax;
    const dz = bz - az;
    const L = Math.hypot(dx, dz);
    const nx = (-dz / L) * (w / 2);
    const nz = (dx / L) * (w / 2);
    pos.push(ax + nx, y, az + nz, ax - nx, y, az - nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz);
    idx.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
    n += 4;
  };
  const side = (ax, az, bx, bz) => {
    const L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L;
    const uz = (bz - az) / L;
    for (let s = 0; s < L; s += dash + gap) {
      const e = Math.min(L, s + dash);
      quad(ax + ux * s, az + uz * s, ax + ux * e, az + uz * e);
    }
  };
  side(x0, z0, x1, z0);
  side(x1, z0, x1, z1);
  side(x1, z1, x0, z1);
  side(x0, z1, x0, z0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function iconTexture(kind, fill) {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = fill;
  g.globalAlpha = 0.92;
  g.beginPath();
  g.arc(S / 2, S / 2, S / 2 - 4, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = '#10231a';
  g.fillStyle = '#10231a';
  g.lineWidth = 12;
  if (kind === 'tree') {
    g.beginPath();
    g.moveTo(34, 68); g.lineTo(54, 88); g.lineTo(94, 40);
    g.stroke();
  } else if (kind === 'nottree') {
    g.beginPath();
    g.moveTo(40, 40); g.lineTo(88, 88);
    g.moveTo(88, 40); g.lineTo(40, 88);
    g.stroke();
  } else {
    g.font = '700 84px "Noto Sans Thai", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('?', 64, 70);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildOrchard3D(world, map, opts = {}) {
  let current = map;
  let canopyBase = opts.canopyOpacity ?? 0.85;
  const group = new THREE.Group();
  group.name = 'orchard';

  // ---- layers ----
  const layers = {};
  const layerState = {};
  for (const n of LAYER_NAMES) {
    const g = new THREE.Group();
    g.name = 'layer-' + n;
    group.add(g);
    layers[n] = g;
    layerState[n] = { visible: true, opacity: 1, labels: [] };
  }
  layerState.markers.visible = !!opts.showMarkers;

  // ---- themed materials ----
  const themed = []; // { m, token }
  const tmat = (token, { opacity = 1, kind = 'basic', noDepth = false, extra = {} } = {}) => {
    const col = palette()[token];
    let m;
    if (kind === 'standard') {
      m = new THREE.MeshStandardMaterial({ color: new THREE.Color(col), roughness: 0.9, metalness: 0, flatShading: true, ...extra });
    } else {
      m = new THREE.MeshBasicMaterial({
        color: new THREE.Color(col), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra,
      });
    }
    m.userData.base = opacity;
    m.userData.noDepth = noDepth;
    m.transparent = opacity < 1;
    m.opacity = opacity;
    if (noDepth) m.depthWrite = false;
    themed.push({ m, token });
    return m;
  };
  const fixedMat = (hex, { opacity = 1, noDepth = false, kind = 'basic', extra = {} } = {}) => {
    const m = kind === 'standard'
      ? new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: 0.85, metalness: 0, flatShading: true, ...extra })
      : new THREE.MeshBasicMaterial({ color: new THREE.Color(hex), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra });
    m.userData.base = opacity;
    m.userData.noDepth = noDepth;
    m.transparent = opacity < 1;
    m.opacity = opacity;
    if (noDepth) m.depthWrite = false;
    return m;
  };
  const onTheme = () => {
    for (const t of themed) t.m.color.set(palette()[t.token]);
  };
  window.addEventListener('themechange', onTheme);

  const trunkMat = tmat('trunk', { kind: 'standard' });
  const canopyMat = tmat('canopy', { kind: 'standard', opacity: canopyBase });
  canopyMat.userData.isCanopy = true;
  const shadows = !!(world && world.renderer && world.renderer.shadowMap && world.renderer.shadowMap.enabled);

  const pal0 = palette();
  const iconTex = { tree: iconTexture('tree', pal0.lime), nottree: iconTexture('nottree', pal0.ghost), unknown: iconTexture('unknown', pal0.warn) };

  // ---- containers returned in the API ----
  const trees = new Map();
  const props = new Map();
  const markers = new Map();
  const zoneObjs = new Map();
  const anchorObjs = new Map();

  // ---- layer helpers ----
  function clearLayer(name) {
    const g = layers[name];
    for (const l of layerState[name].labels) l.remove();
    layerState[name].labels = [];
    for (let i = g.children.length - 1; i >= 0; i--) {
      const c = g.children[i];
      g.remove(c);
      disposeObject(c);
    }
  }
  function addLabel(name, parent, text, o) {
    if (!world || !world.labels) return null;
    const l = world.labels.add(parent, text, o);
    layerState[name].labels.push(l);
    const st = layerState[name];
    if (l.setVisible) l.setVisible(st.visible && st.opacity > 0.05);
    return l;
  }
  function applyLayer(name) {
    const st = layerState[name];
    const g = layers[name];
    const shown = st.visible && st.opacity > 0.001;
    g.visible = shown;
    for (const l of st.labels) if (l.setVisible) l.setVisible(shown && st.opacity > 0.05);
    const seen = new Set();
    g.traverse((o) => {
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) {
        if (seen.has(m)) continue;
        seen.add(m);
        if (m.userData.isCanopy) m.userData.base = canopyBase;
        const base = m.userData.base ?? 1;
        if (m.isSpriteMaterial || m.userData.skipOpacity) continue;
        const o2 = base * st.opacity;
        m.opacity = o2;
        m.transparent = o2 < 1 || base < 1;
        m.depthWrite = !m.userData.noDepth && o2 >= 1;
      }
    });
  }

  // ---------------------------------------------------------------- builders

  function buildTrees() {
    clearLayer('trees');
    trees.clear();
    for (const t of current.trees) {
      const r = rng32(DEFAULTS.seed * 7 + t.row * 31 + t.col * 131);
      const g = new THREE.Group();
      g.name = t.id;
      g.position.set(t.x, 0, t.z);
      const trunkH = t.height * 0.55;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(t.trunkR * 0.8, t.trunkR, trunkH, 8), trunkMat);
      trunk.position.y = trunkH / 2;
      trunk.castShadow = shadows;
      g.add(trunk);
      const cr = t.canopyR * 0.62;
      const geos = [];
      const cy = t.height - cr * 0.75 * 0.9;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + r() * 1.2;
        const off = t.canopyR * 0.38 * (0.6 + r() * 0.4);
        const s = 0.85 + r() * 0.25;
        const geo = new THREE.IcosahedronGeometry(cr * s, 1).scale(1, 0.75, 1).translate(Math.cos(a) * off, cy + (r() - 0.5) * 0.5, Math.sin(a) * off);
        geos.push(geo);
      }
      const canopyGeo = mergeGeometries(geos);
      geos.forEach((x) => x.dispose());
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      g.add(canopy);
      layers.trees.add(g);
      trees.set(t.id, { group: g, trunk, canopy });
    }
    applyLayer('trees');
  }

  function buildProps() {
    clearLayer('props');
    props.clear();
    const wood = fixedMat('#8b6b4a', { kind: 'standard' });
    const blue = fixedMat('#2f7fd1', { kind: 'standard' });
    const steel = fixedMat('#7d97a3', { kind: 'standard' });
    for (const d of current.detections) {
      if (d.treeId !== null) continue;
      const g = new THREE.Group();
      g.name = d.id;
      g.position.set(d.x, 0, d.z);
      let m;
      if (d.kind === 'post') m = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.2, 8), wood), m.position.y = 0.6;
      else if (d.kind === 'bucket') m = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.4, 12), blue), m.position.y = 0.2;
      else m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 8), steel), m.position.y = 0.5;
      m.castShadow = shadows;
      g.add(m);
      layers.props.add(g);
      props.set(d.id, g);
    }
    applyLayer('props');
  }

  function markerState(d) {
    if (d.userIsTree === true) return 'tree';
    if (d.userIsTree === false) return 'nottree';
    if (d.autoIsTree) return 'tree';
    return d.confidence < 0.5 ? 'unknown' : 'nottree';
  }
  let ringGeoShared = null;
  function setMarkerVisual(mk, state) {
    const u = mk.userData;
    if (state === 'selected') {
      if (!u.ring) {
        ringGeoShared = ringGeoShared || new THREE.RingGeometry(0.82, 0.98, 28).rotateX(-Math.PI / 2);
        u.ring = new THREE.Mesh(ringGeoShared, new THREE.MeshBasicMaterial({ color: new THREE.Color(palette().cream), depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
        u.ring.position.y = 0.075;
        u.ring.material.userData.noDepth = true;
        mk.add(u.ring);
      }
      u.ring.visible = true;
      return;
    }
    if (u.ring) u.ring.visible = false;
    u.state = state;
    u.mesh.material.map = iconTex[state] || iconTex.unknown;
    u.mesh.material.needsUpdate = true;
  }

  function buildMarkers() {
    clearLayer('markers');
    markers.clear();
    const geo = new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2);
    for (const d of current.detections) {
      const g = new THREE.Group();
      g.name = 'marker-' + d.id;
      g.position.set(d.x, 0, d.z);
      const mat = new THREE.MeshBasicMaterial({ map: iconTex.unknown, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      mat.userData.base = 1;
      mat.userData.noDepth = true;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 0.07;
      mesh.renderOrder = 4;
      g.add(mesh);
      g.userData = { mesh, ring: null, state: 'unknown', detId: d.id };
      setMarkerVisual(g, markerState(d));
      layers.markers.add(g);
      markers.set(d.id, g);
    }
    applyLayer('markers');
  }

  function refreshMarkers() {
    for (const d of current.detections) {
      const mk = markers.get(d.id);
      if (mk) setMarkerVisual(mk, markerState(d));
    }
  }

  function buildRings() {
    clearLayer('rings');
    const list = confirmedTrees(current);
    if (!list.length) return;
    const R = current.ringRadius;
    const lines = [];
    const fills = [];
    for (const t of list) {
      lines.push(new THREE.RingGeometry(R - 0.07, R + 0.07, 48).rotateX(-Math.PI / 2).translate(t.x, 0.032, t.z));
      fills.push(new THREE.CircleGeometry(R, 40).rotateX(-Math.PI / 2).translate(t.x, 0.026, t.z));
    }
    const lineGeo = mergeGeometries(lines);
    const fillGeo = mergeGeometries(fills);
    lines.forEach((g) => g.dispose());
    fills.forEach((g) => g.dispose());
    const lm = tmat('danger', { opacity: 1, noDepth: true });
    const fm = tmat('danger', { opacity: 0.2, noDepth: true });
    const lineMesh = new THREE.Mesh(lineGeo, lm);
    const fillMesh = new THREE.Mesh(fillGeo, fm);
    lineMesh.renderOrder = 2;
    fillMesh.renderOrder = 1;
    lineMesh.frustumCulled = false;
    fillMesh.frustumCulled = false;
    layers.rings.add(fillMesh, lineMesh);
    applyLayer('rings');
  }

  function buildZones() {
    clearLayer('zones');
    zoneObjs.clear();
    const dangerLine = tmat('danger', { opacity: 0.95, noDepth: true });
    const dangerFill = tmat('danger', { opacity: 0.18, noDepth: true });
    const pond = fixedMat('#3b7ea1', { opacity: 0.85, noDepth: true });
    const holeOuter = fixedMat('#2a1f17', { noDepth: true });
    const holeInner = fixedMat('#0b0805', { noDepth: true });
    const ditchMat = fixedMat('#2a1e16', { noDepth: false });
    for (const z of zonesWorld(current)) {
      const g = new THREE.Group();
      g.name = z.id;
      let cx;
      let cz;
      if (z.shape === 'circle') {
        cx = z.x; cz = z.z;
        g.position.set(cx, 0, cz);
        const base = z.type === 'pond' ? pond : holeOuter;
        const disc = new THREE.Mesh(new THREE.CircleGeometry(z.r, 40).rotateX(-Math.PI / 2), base);
        disc.position.y = 0.035;
        disc.renderOrder = 1;
        g.add(disc);
        if (z.type !== 'pond') {
          const inner = new THREE.Mesh(new THREE.CircleGeometry(z.r * 0.65, 32).rotateX(-Math.PI / 2), holeInner);
          inner.position.y = 0.04;
          inner.renderOrder = 1;
          g.add(inner);
        }
        const fill = new THREE.Mesh(new THREE.CircleGeometry(z.r, 40).rotateX(-Math.PI / 2), dangerFill);
        fill.position.y = 0.05;
        fill.renderOrder = 2;
        g.add(fill);
        // dashedRingGeometry uses 96 segments, so the dash count must divide 96
        const nd = Math.round((Math.PI * 2 * z.r) / 0.6);
        const dashes = [48, 32, 24, 16, 12, 8].reduce((best, d) => (Math.abs(d - nd) < Math.abs(best - nd) ? d : best), 48);
        const outline = new THREE.Mesh(dashedRingGeometry(z.r, 0.09, dashes), dangerLine);
        outline.position.y = 0.055;
        outline.renderOrder = 3;
        g.add(outline);
      } else {
        cx = (z.x0 + z.x1) / 2; cz = (z.z0 + z.z1) / 2;
        g.position.set(cx, 0, cz);
        const w = z.x1 - z.x0;
        const h = z.z1 - z.z0;
        const trench = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, h), ditchMat);
        trench.position.y = 0.025;
        g.add(trench);
        const fill = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), dangerFill);
        fill.position.y = 0.06;
        fill.renderOrder = 2;
        g.add(fill);
        const outline = new THREE.Mesh(dashedRectGeometry(-w / 2, -h / 2, w / 2, h / 2, 0.09, 0.5, 0.3, 0.065), dangerLine);
        outline.renderOrder = 3;
        g.add(outline);
      }
      layers.zones.add(g);
      zoneObjs.set(z.id, g);
      // circle zones: label sits just outside the disc (toward -z) so small holes/ponds stay visible from above
      const zOff = z.shape === 'circle' ? -(z.r + 0.4) : 0;
      addLabel('zones', g, zoneThai(z.type), { tone: 'danger', offset: z.shape === 'circle' ? [0, 0.6, zOff] : [0, 1.1, 0] });
    }
    applyLayer('zones');
  }

  function buildGrid() {
    clearLayer('grid');
    const f = current.field;
    const pts = [];
    for (let r = 0; r < current.rows; r++) {
      const p = treeXZ(current, r, 0);
      pts.push(f.xMin, 0.04, p.z, f.xMax, 0.04, p.z);
    }
    for (let c = 0; c < current.cols; c++) {
      const p = treeXZ(current, 0, c);
      pts.push(p.x, 0.04, f.zMin, p.x, 0.04, f.zMax);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const m = new THREE.LineBasicMaterial({ color: new THREE.Color(palette().lime), transparent: true, opacity: 0.7, depthWrite: false });
    m.userData.base = 0.7;
    m.userData.noDepth = true;
    themed.push({ m, token: 'lime' });
    const ls = new THREE.LineSegments(g, m);
    ls.renderOrder = 2;
    layers.grid.add(ls);
    applyLayer('grid');
  }

  function buildField() {
    clearLayer('field');
    const f = current.field;
    const g = dashedRectGeometry(f.xMin, f.zMin, f.xMax, f.zMax, 0.14, 0.7, 0.4, 0.045);
    const m = tmat('cream', { noDepth: true });
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = 2;
    layers.field.add(mesh);
    applyLayer('field');
  }

  function buildLanes() {
    clearLayer('lanes');
    const f = current.field;
    const bands = laneBands(current, DEFAULTS.mowerHalfWidth);
    if (!bands.length) return;
    const geos = bands.map((b) => new THREE.PlaneGeometry(f.xMax - f.xMin, b.hi - b.lo).rotateX(-Math.PI / 2).translate((f.xMin + f.xMax) / 2, 0.02, b.center));
    const geo = mergeGeometries(geos);
    geos.forEach((g) => g.dispose());
    const m = tmat('lime', { opacity: 0.15, noDepth: true });
    const mesh = new THREE.Mesh(geo, m);
    mesh.renderOrder = 0;
    layers.lanes.add(mesh);
    applyLayer('lanes');
  }

  const ANCHOR_LABEL_RANGE = 35;
  function buildAnchors() {
    clearLayer('anchors');
    anchorObjs.clear();
    const post = fixedMat('#59615c', { kind: 'standard' });
    const capMat = tmat('uwb', { kind: 'standard' });
    for (const a of current.anchors) {
      const g = new THREE.Group();
      g.name = a.id;
      g.position.set(a.x, 0, a.z);
      const pg = new THREE.CylinderGeometry(0.04, 0.04, DEFAULTS.anchorHeight, 6).translate(0, DEFAULTS.anchorHeight / 2, 0);
      const bg = new THREE.CylinderGeometry(0.2, 0.24, 0.06, 10).translate(0, 0.03, 0);
      const p = new THREE.Mesh(mergeGeometries([pg, bg]), post);
      pg.dispose();
      bg.dispose();
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), capMat);
      cap.position.y = DEFAULTS.anchorHeight + 0.05;
      p.castShadow = shadows;
      g.add(p, cap);
      layers.anchors.add(g);
      anchorObjs.set(a.id, g);
      const al = addLabel('anchors', g, a.id, { tone: 'info', offset: [0, DEFAULTS.anchorHeight + 0.45, 0] });
      if (al && al.obj) {
        // hide anchor labels from overview cameras (> 35 m away) where A1/A2/A3 and the start label pile up
        const wp = new THREE.Vector3(a.x, DEFAULTS.anchorHeight, a.z);
        al.obj.onBeforeRender = (_r, _s, cam) => {
          if (cam.position.distanceTo(wp) > ANCHOR_LABEL_RANGE) al.el.style.display = 'none';
        };
      }
    }
    applyLayer('anchors');
  }

  function buildCheckpoint() {
    clearLayer('checkpoint');
    const cp = current.checkpoint;
    const g = new THREE.Group();
    g.name = 'checkpoint';
    g.position.set(cp.x, 0, cp.z);
    const brand = tmat('brand', { noDepth: false });
    const cream = tmat('cream', { noDepth: false });
    const lime = tmat('lime', { noDepth: false });
    const d1 = new THREE.Mesh(new THREE.CircleGeometry(0.75, 32).rotateX(-Math.PI / 2), brand);
    d1.position.y = 0.04;
    const d2 = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 32).rotateX(-Math.PI / 2), cream);
    d2.position.y = 0.045;
    const d3 = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20).rotateX(-Math.PI / 2), lime);
    d3.position.y = 0.05;
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 3).rotateZ(-Math.PI / 2), cream);
    arrow.rotation.y = -cp.heading;
    arrow.position.set(Math.cos(cp.heading) * 0.95, 0.06, Math.sin(cp.heading) * 0.95);
    for (const m of [d1, d2, d3, arrow]) m.renderOrder = 3;
    g.add(d1, d2, d3, arrow);
    layers.checkpoint.add(g);
    addLabel('checkpoint', g, 'จุดเริ่ม', { tone: 'ok', offset: [0, 0.7, 0] });
    applyLayer('checkpoint');
  }

  function buildAll() {
    buildField();
    buildLanes();
    buildGrid();
    buildTrees();
    buildProps();
    buildRings();
    buildZones();
    buildAnchors();
    buildCheckpoint();
    buildMarkers();
  }
  buildAll();

  // ---------------------------------------------------------------- API
  function setLayerVisible(name, b) {
    if (!layerState[name]) return;
    layerState[name].visible = !!b;
    applyLayer(name);
  }
  function setLayerOpacity(name, a) {
    if (!layerState[name]) return;
    layerState[name].opacity = Math.max(0, Math.min(1, a));
    applyLayer(name);
  }

  const orchard = {
    group, trees, props, markers, layers,
    setCanopyOpacity(a) {
      canopyBase = Math.max(0, Math.min(1, a));
      applyLayer('trees');
    },
    showMarkers(b) { setLayerVisible('markers', b); },
    setMarkerState(detId, state) {
      const mk = markers.get(detId);
      if (mk) setMarkerVisual(mk, state);
    },
    getMarker(detId) { return markers.get(detId); },
    setLayerVisible, setLayerOpacity,
    update(newMap, change) {
      current = newMap || current;
      switch (change) {
        case 'ring':
          buildRings();
          buildLanes();
          break;
        case 'label':
          refreshMarkers();
          buildRings();
          buildLanes();
          break;
        case 'zones':
          buildZones();
          break;
        case 'spacing':
        case 'reset':
        default:
          buildAll();
          break;
      }
    },
    getTreeObject(treeId) { return trees.get(treeId)?.group ?? null; },
    getZoneObject(zoneId) { return zoneObjs.get(zoneId) ?? null; },
    getAnchorObject(id) { return anchorObjs.get(id) ?? null; },
    triangles() {
      let n = 0;
      group.traverse((o) => {
        if (o.isMesh && o.visible) {
          const g = o.geometry;
          n += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
        }
      });
      return n;
    },
    dispose() {
      window.removeEventListener('themechange', onTheme);
      for (const n of LAYER_NAMES) clearLayer(n);
      group.removeFromParent();
      for (const k of Object.keys(iconTex)) iconTex[k].dispose();
      trunkMat.dispose();
      canopyMat.dispose();
      themed.length = 0;
    },
  };
  return orchard;
}
