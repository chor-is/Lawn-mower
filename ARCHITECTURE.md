# ARCHITECTURE: shared contracts for builders

Read `PLAN.md` for content; this file is the code contract. If something here conflicts with your instinct, follow this file. If something is missing, choose the simplest option that does not touch another task's files, and note it at the top of your file in a `// NOTE:` comment.

---

## 1. Stack and hard rules

- Plain ES modules, **no build step, no npm**. Runs from any static server. All paths **relative** (no leading `/`), so the folder also works as a multi-file artifact.
- External loads allowed: `cdn.jsdelivr.net/npm/three@0.160.0/...` and Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`). Nothing else (no images from the web, no other CDNs, no fetch to other hosts).
- Import map (in `index.html`, exactly):

```html
<script type="importmap">
{ "imports": {
  "three": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js",
  "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"
} }
</script>
```
  Use `import * as THREE from 'three'`, `import { OrbitControls } from 'three/addons/controls/OrbitControls.js'`, `import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'`.
- No `alert/confirm/prompt`, no `window.open`, no downloads (artifact sandbox refuses them). Forms: `preventDefault()`.
- `localStorage` only via try/catch (may be missing).
- User-facing strings: Thai, copied from `PLAN.md`. Code comments: English.
- No emoji. Icons = inline SVG.
- Every module must survive being mounted/unmounted many times without leaks (dispose geometry/material/textures, remove listeners, cancel timers).

---

## 2. File layout and ownership

```
sim_web/
  index.html                 T1A  shell, importmap, fonts, nav skeleton, <script type=module src="js/app.js">
  css/site.css               T1A  tokens, layout, nav, toolbar, HUD, labels, clip player, footer
  css/part1.css              T2   (T1A creates it with a single comment line; T2 owns content)  prefix .p1- / .mock-
  css/part2a.css             T3   (placeholder by T1A)  prefix .p2a-
  css/part2b.css             T4   (placeholder by T1A)  prefix .p2b-
  js/app.js                  T1A  registry, router, mount lifecycle, clock, toolbar, caption, panel, HUD, theme events
  js/core/store.js           T1A  map state + persistence + subscribe
  js/core/world.js           T1A  renderer, camera, controls, lights, ground, labels, camera moves, clearRoot
  js/core/anim.js            T1A  easing, timing, seeded RNG
  js/clips/player.js         T1A  createClip()
  js/clips/draw2d.js         T1A  2D drawing helpers + colors()
  js/core/orchard-data.js    T1B  map generation, grid math, scan route, lane bands
  js/core/orchard3d.js       T1B  3D orchard/props/rings/zones/grid/anchors/checkpoint builder
  js/core/mower.js           T1B  mower model + part API
  js/core/planner.js         T1B  zigzag coverage planner
  js/core/geom.js            T1B  2D geometry, ray-circle, trilateration, path sampler
  js/core/fx.js              T1B  reusable 3D effects (ribbons, rings, LiDAR scan, FOV cones, pulses, waves, swath)
  js/part1/p1-1-scan.js      T2
  js/part1/p1-2-verify.js    T2
  js/part1/p1-3-zones.js     T2
  js/part1/p1-4-spacing.js   T2
  js/part1/p1-5-final.js     T2
  js/part1/app-mock.js       T2   phone UI used by p1-2/3/4 (+ legend used by p1-5)
  js/part2/p2-1-uwb.js       T3
  js/part2/p2-2-coverage.js  T3
  js/part2/p2-3-arrival.js   T3
  js/part2/p2-4-glare.js     T3
  js/part2/p2-5-frontcam.js  T4
  js/part2/p2-6-bump.js      T4
  js/part2/p2-7-fusion.js    T4
  js/part2/p2-8-return.js    T4
  js/clips/lidar-arc.js, loop-closure.js, wifi-connect.js, inflation.js, snap-grid.js, final-map.js        T2
  js/clips/trilateration.js, boustrophedon.js, error-sawtooth.js, landmark-check.js, glare-crosscheck.js   T3
  js/clips/risk-zone.js, bump-sequence.js, sensor-vote.js, return-check.js                                T4
  dev/                       any task may add its own test pages here: dev/<task>-*.html (never published)
```

Note: the orchard 3D builder lives in `orchard3d.js` (not `world.js`) so T1A and T1B can work in parallel without sharing a file.

A task never edits a file it does not own. If you need a change in another task's file, write the request at the top of your own file as `// REQUEST(T1B): ...` and work around it; T5 resolves requests.

---

## 3. Units, frames, naming

- Units: meters, seconds, radians internally. Display: Thai units ("ม.", "ซม.", "วิ", "ตร.ม."), one decimal for meters unless PLAN says otherwise.
- Three.js world: **y up**. Ground plane = x/z.
  - Origin (0,0,0) = start checkpoint CP.
  - +x = along tree rows ("east"); +z = across rows toward the next row ("south").
  - Top view convention (3D top camera and all 2D clips): **x to the right, z downward**. 2D canvas mapping is therefore a plain scale + offset, no flip.
- Heading `h` (radians): direction vector `(cos h, sin h)` in (x, z). h = 0 → +x. h = +π/2 → +z.
  - Three.js: `object.rotation.y = -h` (helper `headingToRotY(h)` in geom.js).
  - On the top view, increasing h turns clockwise. Accept this; never mix conventions.
- Mower local frame: +x forward, +y up, **−z = left**, +z = right. Depth camera looks along local −z. Front camera looks along local +x (pitched 20° down).
- Mower pose point = chassis center on the ground (between front casters and rear drive wheels).
- Ids: trees `R{row}-T{col}` 1-based (row = z index from small z, col = x index from small x). Detections `D01…`. Zones `Z1…`. Anchors `A1…A3`. Sub-parts `p1-1…p2-8`. Cases `a,b,c,d`. Route hash = `#{subpartId}-{caseId}` e.g. `#p2-3-b`.

---

## 4. Default numbers (single source: `orchard-data.js` `DEFAULTS`)

```js
export const DEFAULTS = {
  rows: 4, cols: 6, spacing: 8, spacingMin: 6, spacingMax: 12, spacingStep: 0.5,
  fieldOffset: 2,            // field starts 2 m from CP in +x and +z
  ringRadius: 1.5, ringMin: 0.5,             // ringMax = min(3.0, spacing/2 - 0.6)
  mowerHalfWidth: 0.33, mowerLength: 0.90, mowerWidth: 0.65,
  demoStep: 1.0, realStep: 0.35, bladeWidth: 0.40, overlap: 0.05,
  trunkRadius: [0.15, 0.22], detectionNoise: 0.15, seed: 42,
  anchors: [{id:'A1',x:-3,z:-3},{id:'A2',x:4,z:-3},{id:'A3',x:-3,z:4}], anchorHeight: 1.8,
  lidarHeight: 0.55, lidarRange: 15, lidarRays: 720,
  roadOffset: 1.0,           // road = rectangle 1 m outside the field
};
```
Derived: headland margin `m = spacing/2`; tree (row r, col c) 0-based at `x = fieldOffset + m + c*S`, `z = fieldOffset + m + r*S`; field `xMin = zMin = fieldOffset`, `xMax = fieldOffset + 2m + (cols-1)S`, `zMax = fieldOffset + 2m + (rows-1)S`.
Grid coords: `gx = (x - fieldOffset - m)/S`, `gz = (z - fieldOffset - m)/S` (tree (r,c) is at gx = c, gz = r).

---

## 5. Map schema (`store.getMap()` returns this; treat as read-only, mutate only via store functions)

```js
map = {
  version: 1,
  rows, cols, spacing, ringRadius, fieldOffset,
  field: { xMin, xMax, zMin, zMax },
  checkpoint: { x: 0, z: 0, heading: 0 },
  anchors: [{ id, x, z, h }],
  trees: [{ id:'R1-T1', row:0, col:0, x, z, trunkR, canopyR, height }],      // ground truth (physical)
  detections: [{
    id:'D01', kind:'tree'|'post'|'bucket'|'pipe',
    treeId: 'R1-T1' | null,          // ground-truth link (null for false detections)
    x, z, r,                          // measured center + radius (seeded noise)
    confidence: 0..1,
    autoIsTree: bool,                 // detector's guess
    userIsTree: bool | null           // null = not reviewed
  }],
  zones: [
    { id:'Z1', type:'hole'|'pond'|'ditch', shape:'circle', gx, gz, r },      // center in grid coords, r meters
    { id:'Z3', type:'ditch', shape:'rect', gx, gz, w, h }                    // center in grid coords, w (x) / h (z) meters
  ]
}
```
Defaults (S = 8): zones hole (gx 0.75, gz 0.5, r 0.6) → (12, 10); pond (3, 1.5, r 1.2) → (30, 18); ditch rect (gx 4.375, gz 3.40625, w 10, h 1.5) → x [36,46], z [32.5,34]. False detections in grid coords: post (1.5, 0) → (18, 6); bucket (4.5, 2.4375) → (42, 25.5); pipe (2.5, 3.4) → (26, 33.2). Real tree `R3-T5` detection: confidence 0.42, autoIsTree false. All other real trees: confidence 0.80–0.97 (seeded), autoIsTree true. False ones: confidence 0.55–0.75, autoIsTree **true** for post and pipe (they look like trunks), **false** for bucket.

---

## 6. Module contracts

### 6.1 `js/core/anim.js` (T1A)
```js
export const clamp = (x, a, b) => …;
export const lerp = (a, b, k) => …;
export const invLerp = (a, b, x) => …;
export function smoothstep(e0, e1, x)
export function easeInOut(k)                 // cubic, k in [0,1]
export function seg(t, t0, t1)               // clamp((t - t0)/(t1 - t0), 0, 1)
export function pulse(t, period)             // 0..1..0 sine pulse
export function mulberry32(seed)             // → () => float in [0,1)
export function gauss(rng)                   // standard normal via Box-Muller
export function phaseOf(t, marks)            // marks = [[0,'drive'],[4,'hit'],...] → { name, index, local /*sec since mark*/ }
```

### 6.2 `js/core/geom.js` (T1B)
```js
export function dist(ax, az, bx, bz)
export function headingToRotY(h)             // returns -h
export function angleDiff(a, b)              // wrapped to [-π, π]
export function rayCircle(ox, oz, dx, dz, cx, cz, r)   // unit dir; → distance ≥ 0 to first hit, or null
export function circleCircle(x1, z1, r1, x2, z2, r2)   // → [] | [{x,z}] | [{x,z},{x,z}]
export function trilaterate(anchors, ranges, init)     // anchors [{x,z}], ranges [m] → { x, z, residual /*RMS m*/ } (Gauss-Newton, 20 iters, init default = centroid)
export function obstacleIntervalAtZ(ob, z)   // ob = inflated obstacle (see planner) → [x0, x1] | null
export function pointInObstacle(ob, x, z)
export function polylineLength(pts)
export function makeSampler(pts)             // pts [{x,z,kind?}] → { length, at(s) → {x, z, heading, i, kind} }  (s clamped; heading from current segment)
export function footprint(x, z, h, len = 0.9, wid = 0.65)  // → 4 corners [{x,z}] CCW
```

### 6.3 `js/core/orchard-data.js` (T1B)
```js
export const DEFAULTS                         // §4
export function generateMap(opts = {})        // {rows, cols, spacing, ringRadius} → fresh default map (§5)
export function respace(map, spacing)         // new map: same seeds, keeps userIsTree by detection id, ringRadius (clamped), zones (grid coords unchanged)
export function treeXZ(map, row, col)         // → {x, z}
export function gridToWorld(map, gx, gz)      // → {x, z}
export function worldToGrid(map, x, z)        // → {gx, gz}
export function isConfirmedTree(det)          // det.userIsTree ?? det.autoIsTree
export function confirmedTrees(map)           // → [{ detId, treeId|null, x, z, r }]  (measured positions)
export function zoneToWorld(map, zone)        // → {id,type,shape:'circle',x,z,r} | {id,type,shape:'rect',x0,z0,x1,z1}
export function zonesWorld(map)               // all zones via zoneToWorld
export function ringMax(spacing)              // min(3.0, spacing/2 - 0.6)
export function laneBands(map, halfWidth)     // → [{index, lo, hi, center}] (see planner §6.5 step 1)
export function scanRoute(map)                // → [{x,z}] RC mapping drive (below)
export function roadLoop(map)                 // → { xW: xMin-1, xE: xMax+1, zN: zMin-1, zS: zMax+1 }
export function snapToGrid(map, x, z)         // → { row, col, id:'R#-T#', residual, onGrid /* residual <= 0.25*S and inside grid */ }
export function kindThai(kind)                // 'tree'→'ต้นไม้', 'post'→'เสาไม้', 'bucket'→'ถังน้ำ', 'pipe'→'ท่อปั๊มน้ำ'
export function zoneThai(type)                // 'hole'→'หลุม', 'pond'→'บ่อน้ำ', 'ditch'→'คูน้ำ'
```
`scanRoute(map)`: lane z values = `[zMin + 0.8]` + for r = 1..rows-1 `(fieldOffset + m + (r - 0.5)·S) - off` with `off = min(1.6, 0.8·(S/2 - ringRadius - 0.33))` + `[zMax + 1]` (south road). x from `xMin + 1` to `xMax - 1`. Serpentine starting at CP: `(0,0) → (xMin+1, lane0) → (xMax-1, lane0) → (xMax-1, lane1) → …`; after the last lane go to the east road `x = xMax + 1`, north along it to `z = zMin - 1`, west to `x = xMin - 1`, then to `(0,0)`. Default S = 8 lanes: 2.8, 8.4, 16.4, 24.4, 35.

### 6.4 `js/core/store.js` (T1A)
```js
export function getMap()                        // current map (frozen-ish; do not mutate)
export function setSpacing(S)                   // clamps to [6,12] step 0.5, uses respace()
export function setRingRadius(r)                // clamps to [ringMin, ringMax(S)]
export function setDetectionLabel(detId, isTree)   // sets userIsTree
export function addZone({type, shape, gx, gz, r?, w?, h?})  // → id | null (null if it would cover CP or an anchor within 1.5 m)
export function removeZone(id)
export function resetLabels(); export function resetZones(); export function resetAll()
export function subscribe(fn)                   // fn(map, change) ; change ∈ 'spacing'|'ring'|'label'|'zones'|'reset' ; returns unsubscribe
```
Persistence: key `tasuan-map-v1` in localStorage (try/catch). On load, if invalid/missing → `generateMap()`.

### 6.5 `js/core/planner.js` (T1B)
```js
export function inflateObstacles(map, halfWidth)   // → Obstacle[]
// Obstacle = { shape:'circle', x, z, r, src:'ring'|'zone', id } | { shape:'rect', x0, z0, x1, z1, src:'zone', id }
// rings: one per confirmedTrees(map), r = ringRadius + halfWidth; zones: zonesWorld(map) grown by halfWidth.

export function planCoverage(map, opts = {})       // opts { step = DEFAULTS.demoStep, halfWidth = DEFAULTS.mowerHalfWidth, arcSegments = 12 }
// → Plan {
//   entry:  [{x,z}],                          CP → first mow point (straight)
//   mow:    [{x,z,kind:'mow'|'turn'|'detour', band, pass}],
//   ret:    [{x,z}],                          last mow point → CP via road
//   all:    [{x,z,kind}],                     entry ('entry') + mow + ret ('return') concatenated
//   bands:  [{index, lo, hi}],
//   obstacles: Obstacle[],
//   uncovered: [{z, x0, x1}],
//   passes: number, mowArea: number /* m², sum interval length × step */,
//   lengths: { entry, mow, ret, total }
// }
```
Algorithm (implement exactly; deterministic):
1. **Bands.** Row z centers `zr`. With `R = ringRadius + hw`: band 0 = `[zMin + hw, z0 - R]`; band k = `[z(k-1) + R, zk - R]`; last = `[z(last) + R, zMax - hw]`. Drop bands with `hi < lo`.
2. **Passes.** For each band, `n = max(1, ceil((hi - lo)/step) + 1)`, pass z values evenly spaced from lo to hi (if hi - lo < 0.01, one pass at the middle).
3. **Intervals.** For each pass z: start with `[xMin + hw, xMax - hw]`, subtract `obstacleIntervalAtZ(ob, z)` for every obstacle; drop pieces shorter than 0.2 m.
4. **Order.** Global serpentine: pass direction alternates every pass across all bands (first pass +x). Within a pass, intervals are visited in travel order.
5. **Detours.** Between consecutive intervals of one pass, the obstacle that caused the gap is bypassed:
   - circle (center cx, cz, radius Ri): arc of radius `Ri + 0.05` from entry point to exit point, going around the **low-z side if pass z ≤ cz, else the high-z side**, `arcSegments` points, kind `'detour'`.
   - rect: `(xa, z) → (xa, zd) → (xb, zd) → (xb, z)` with `zd = z0 - 0.05` if `z - z0 < z1 - z` else `z1 + 0.05`.
   - Validity: every detour point must be inside the band `[lo - 0.01, hi + 0.01]` and not inside another obstacle. If invalid, try the other side; if both invalid, do **not** connect: end the pass at the gap, push the remaining intervals of that pass into `uncovered`, continue with the next pass.
6. **Transitions** (kind `'turn'`): from the end of one pass to the start of the next: L-shape, first move along z at the current x, then along x to the next start (skip zero-length legs).
7. **Entry:** `[ (0,0), firstMowPoint ]`. **Return:** from last point P: `xRoad = (P.x > (xMin+xMax)/2) ? xMax + 1 : xMin - 1`; points `P → (xRoad, P.z) → (xRoad, zMin - 1) → (xMin - 1, zMin - 1) [skip if equal] → (0,0)`.

### 6.6 `js/core/world.js` (T1A)
```js
export async function createWorld(container, opts = {}) // → World ; throws if WebGL unavailable
World = {
  THREE, scene, camera /*Perspective fov 45, near .1, far 600*/, renderer, controls /*OrbitControls*/,
  root,                 // THREE.Group: everything a sub-part adds goes under root (or under objects under root)
  ground,               // persistent grass plane 240×240 m centered (26,0,18); never in root
  sunLight, hemiLight,  // persistent; modules may move sunLight but must call world.resetLights() in unmount (app also calls it)
  isMobile,             // matchMedia('(max-width: 700px), (pointer: coarse)')
  labels: {
    add(parent /*Object3D*/, text, { tone = 'default'|'ok'|'warn'|'danger'|'info'|'muted', offset = [0,0,0], className = '' } = {})
      // → { obj /*CSS2DObject*/, el, setText(s), setTone(t), setVisible(b), remove() }
  },
  setView({ pos:[x,y,z], target:[x,y,z] }, dur = 1.0),  // tween (easeInOut); cancels follow/orbit; dur 0 = jump
  setTopView(bounds /*{xMin,xMax,zMin,zMax}*/, dur = 1.0), // camera straight above, fits bounds to viewport aspect
  follow(object3D | null, { offset = [-5, 3.5, -3] /*mower-yaw frame*/, lookAhead = 2, damp = 4 } = {}),
  autoOrbit({ center:[x,y,z], radius, height, period } | null),
  restoreView(),        // re-applies the last setView/setTopView/follow/autoOrbit call (used by "มุมกล้องเริ่มต้น")
  pick(clientX, clientY, objects) // → THREE.Intersection[]
  setBackgroundFromTheme(),       // reads CSS tokens; called on 'themechange'
  render(dt),           // tween/follow/orbit update + controls.update + renderer + labelRenderer
  resize(),
  clearRoot(),          // removes and disposes all children of root (geometries, materials, textures; skips userData.keep)
  resetLights(),
  dispose()
}
```
- Any OrbitControls `'start'` event (user drag) cancels tween/follow/orbit until the next `setView/follow/autoOrbit` call.
- Renderer: `antialias: true`, `setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2))`, `outputColorSpace = SRGBColorSpace`, shadows enabled only when `!isMobile` (1024 map; only mower and trunks cast).
- Fog color = scene background; background light `#e9efd9`, dark `#0b1a13`.
- Label renderer: CSS2DRenderer overlaying the viewport, `pointer-events: none` except elements with class `lbl--interactive`.

### 6.7 `js/core/mower.js` (T1B)
```js
export const MOWER_DIMS = { length: 0.90, width: 0.65, halfWidth: 0.33, wheelR: 0.152, casterR: 0.10, deadWheelR: 0.08, lidarY: 0.55, depthCamY: 0.65, frontCamY: 0.86 };
export const PART_NAMES = {   // Thai labels shown by showPartLabels / "ป้ายชิ้นส่วน"
  lidar:'LiDAR 2D', depthCam:'กล้องวัดความลึก (หันซ้าย)', frontCam:'กล้องหน้า', imu:'IMU',
  encoderL:'ตัวนับรอบล้อ', encoderR:'ตัวนับรอบล้อ', deadWheel:'ล้ออิสระ', driverBox:'ไดรเวอร์มอเตอร์ (วัดกระแส)',
  motorL:'มอเตอร์ล้อ', motorR:'มอเตอร์ล้อ', controlBox:'Pi 5 + ESP32', uwbTag:'แท็ก UWB',
  bumper:'กันชน', bumperSwitches:'สวิตช์กันชน', eStop:'ปุ่มหยุดฉุกเฉิน', blade:'ใบมีด 16 นิ้ว', deck:'ฝาครอบใบมีด',
  engine:'เครื่องยนต์ใบมีด', battery:'แบตเตอรี่', wheelL:'ล้อขับ', wheelR:'ล้อขับ', casterL:'ล้อหน้า', casterR:'ล้อหน้า',
  chassis:'โครงรถ', mast:'เสาเซนเซอร์'
};
export function createMower(opts = {})   // { ghost = false, color = null /*ghost tint*/, opacity = 0.35 /*ghost*/ } → Mower
Mower = {
  object,                       // THREE.Group (caller adds to world.root)
  parts,                        // { [name in PART_NAMES]: Object3D }
  sensors: { lidar, depthCam, frontCam, uwbTag, controlBox },  // frames to attach FOVs/rays; depthCam looks along its local -z, frontCam along its local +x
  setPose(x, z, heading, { pitch = 0, roll = 0, lift = 0 } = {}),
  getPose(),                    // { x, z, heading }
  setWheelRotation(left, right),// spin angles (rad): use distance / wheelR
  setDeadWheel({ rotation = 0, lift = 0 }),
  setBumperPush(m),             // 0..0.03 m backward
  setBlade(on), tick(dt),       // blade spin visual (only real-time effect allowed)
  highlight(names, { color = '#d7ed87', pulse = true } = {}), clearHighlight(),
  explode(f),                   // 0..1, parts move along preset offsets
  showPartLabels(world, on),    // CSS2D labels for main sensors
  setOpacity(a),
  dispose()
}
```
Geometry (meters, local frame, pose point at chassis center on ground): chassis box 0.90 × 0.12 × 0.44 at y 0.18–0.30; drive wheels at x −0.30, z ±0.29, r 0.152, width 0.08; casters at x +0.36, z ±0.25, r 0.10; deck cylinder r 0.30 at x +0.08, y 0.10–0.22; blade disc r 0.203 at y 0.07; engine block at x +0.08, y 0.30–0.50; battery x −0.38; controlBox x −0.22, y 0.32–0.44 (IMU board on its top, lime); driverBox beside it; mast at x +0.30 from 0.30 to 0.88; LiDAR puck r 0.05 at y 0.55 (lime ring); depthCam box 0.12 × 0.03 × 0.03 at y 0.65 facing −z; frontCam at y 0.86 facing +x pitched −20°; bumper bar at x +0.52, width 0.60, y 0.15–0.25, 4 small switch cubes behind it; deadWheel r 0.08 under belly at x −0.05, z 0 on a short arm; encoders = small cylinders at drive-wheel hubs; uwbTag = violet stick at controlBox top y ≈ 0.62; eStop red mushroom at x −0.42, z +0.25, y 0.60. Body color `--brand`, accents lime, sensors dark grey. Budget ≤ 8 000 triangles (ghost ≤ 2 000: simplified box + wheels).

### 6.8 `js/core/orchard3d.js` (T1B)
```js
export function buildOrchard3D(world, map, opts = {}) // opts { canopyOpacity = 0.85, showMarkers = false } → Orchard
Orchard = {
  group,                                   // caller adds to world.root
  trees: Map<treeId, { group, trunk, canopy }>,
  props: Map<detId, Object3D>,             // physical false objects: post (0.12 r, 1.2 m), bucket (0.2 r, 0.4 m), pipe (0.05 r, 1.0 m)
  markers: Map<detId, Object3D>,           // ground disc + icon per detection (hidden unless showMarkers)
  setCanopyOpacity(a),
  showMarkers(b), setMarkerState(detId, 'tree'|'nottree'|'unknown'|'selected'),
  setLayerVisible(name, b),                // 'trees','props','markers','rings','zones','grid','field','lanes','anchors','checkpoint'
  setLayerOpacity(name, a),                // for build-up animations (p1-5-a)
  update(map, change),                     // apply store change: 'ring' → rings only; 'label' → markers + rings; 'zones' → zones; 'spacing'|'reset' → full rebuild in place
  getTreeObject(treeId), getZoneObject(zoneId), getAnchorObject(id),
  dispose()
}
```
Visuals: trunk cylinder (8 seg) `--trunk`; canopy = 3 merged low-poly icosahedrons (detail 1) `--canopy`, height 4–6 m, radius 2.5–3.2 (seeded); rings = red line (`RingGeometry` thin, 64 seg) + red 12% fill disc, around **confirmed** trees at measured positions; zones: pond = blue disc (#3b7ea1, 0.85) + red dashed outline; hole = dark disc slightly below ground; ditch = dark box trench; every zone gets a red 18% overlay and a Thai label (`zoneThai`); grid = thin lime lines through rows/cols; field outline = cream dashed line; lanes = lime 15% fill of `laneBands`; anchors = 1.8 m posts with violet cap + label `A1…`; checkpoint = cream/brand target disc + label "จุดเริ่ม". Budget ≤ 400 triangles per tree.

### 6.9 `js/core/fx.js` (T1B)
All return a handle with `object` (caller adds it to a parent, usually `world.root`) and `dispose()`. Colors default from CSS tokens.
```js
export function makeRibbon(points, { width = 0.12, color, y = 0.02, opacity = 1, dashed = false } = {})
  // → { object, setProgress(k /*0..1 by length*/), setColor(c), dispose }
export function makeGroundRing(x, z, r, { color, width = 0.05, opacity = 1, dashed = false, fill = 0 } = {})
  // → { object, setRadius(r), setPosition(x, z), setColor(c), setVisible(b), dispose }
export function makeGroundRect(x0, z0, x1, z1, { color, opacity = 0.25, outline = true } = {})
export function makeFootprint(lengthM, widthM, { color }) // outline rect to attach to a mower (follows it)
export function makeLidarScan({ rays = 720, drawEvery = 4, range = 15, color } = {})
  // → { object, update(pose /*{x,z,heading}*/, circles /*[{x,z,r,id}]*/, opts) → hits, setVisible(b), dispose }
  // opts { glare: { bearing /*world rad*/, halfWidth /*rad*/, strength 0..1 } | null, t, seed }
  // hits = [{ angle, dist|null, x, z, id|null, bad:boolean }] ; also returns hitsById: Map(id → count)
  // glare noise must be deterministic: rng seeded with (seed + floor(t*12)).
export function makeFov({ hFov = 60*Math.PI/180, range = 4, color, opacity = 0.15, axis = '+x'|'-z' })
  // → { object /*attach to mower.sensors.depthCam or frontCam*/, setVisible, setColor, dispose }
export function makePulse({ color, maxR = 1.5, period = 1.2 }) // → { object, update(t), dispose }
export function makeWifiWaves({ color, period = 1.5 })         // → { object, update(t), dispose } (3 expanding arcs)
export function makeSwathTrail(points, width, { color }) // → { object, setDistance(sMeters), dispose } (precomputed strip, drawRange)
export function makeArrow3D(from /*{x,y,z}*/, to, { color, head = 0.3 }) // → { object, set(from, to), dispose }
export function makeRangeCircle(x, z, { color }) // UWB ring: → { object, setRadius(r), dispose }
export function makeDetectionFrame(world, target /*Object3D*/, text, tone) // CSS2D bracket label → { setText, setTone, setVisible, remove }
export function makeSprite(kind /*'sun'|'flare'|'spark'|'alert'*/, { size }) // canvas-generated texture sprite
export function makeGrassPatch(x0, z0, x1, z1, { density = 6 /*per m²*/, height = 0.45 })  // InstancedMesh, ≤ 12k tris
export function makePerson(), makeDog(), makeBucket(), makeStump(), makeBranch(), makeWheelbarrow() // simple primitive groups
```

### 6.10 `js/clips/player.js` (T1A)
```js
export function createClip(container, spec) // → Player
spec = {
  duration,                  // seconds
  draw(ctx, t, w, h, col),   // ctx already DPR-scaled and cleared with col.surface; w,h in CSS px; col = draw2d.colors()
  aspect = 16/10, loop = false, autoplay = true, title = '',  // title shown above canvas (Thai)
  posterAtEnd = false        // reduced-motion poster frame: true → draw t = duration instead of t = 0
}
Player = { el, play(), pause(), replay(), seek(t), isPlaying(), destroy() }
```
- UI: title, canvas, control row: play/pause toggle, replay, range scrubber, time text `"{t} / {d} วิ"`. Buttons ≥ 44 px, `aria-label` Thai ("เล่น", "หยุดชั่วคราว", "เล่นซ้ำ", "เลื่อนเวลา").
- First draw after `document.fonts.ready`. ResizeObserver for size. Pauses rendering when offscreen (IntersectionObserver) or tab hidden. `prefers-reduced-motion` → autoplay false (draw t = 0, or the final frame if `spec.posterAtEnd`).
- `draw` must be a pure function of `t` (deterministic; seeded RNG only).

### 6.11 Clip modules (T2/T3/T4)
Each file default-exports a factory returning a `spec` (minus nothing else):
```js
// js/clips/trilateration.js
export default function trilateration({ variant = 'ok' } = {}) { return { duration: 12, title: '...', draw(ctx, t, w, h, col) { … } }; }
```
Use `draw2d.js` helpers. Text ≥ 13 px. Thai strings from PLAN.md. Clips that depend on the map take `{ map }` in options and read it once.

### 6.12 `js/clips/draw2d.js` (T1A)
```js
export const FONT = '"Noto Sans Thai", system-ui, sans-serif';
export function colors()   // cached CSS token values: bg, surface, ink, muted, line, brand, cream, lime, danger, warn, lidar, depth, front, uwb, ghost, grass, mowed, trunk, canopy; cache cleared on window 'themechange'
export function fitBounds(bounds, w, h, pad = 16)  // → { s /*px per m*/, x(wx), y(wz), len(m) }
export function text(ctx, str, x, y, { size = 14, weight = 600, color, align = 'left', baseline = 'alphabetic', bg = null, pad = 4, maxWidth } = {})
export function arrow(ctx, x1, y1, x2, y2, { color, width = 2, head = 8, dash = null } = {})
export function circle(ctx, x, y, r, { fill, stroke, width = 1.5, dash = null } = {})
export function rect(ctx, x, y, w, h, { fill, stroke, width = 1.5, radius = 0, dash = null } = {})
export function line(ctx, pts /*[[x,y]...]*/, { color, width = 2, dash = null } = {})
export function mower2d(ctx, x, y, heading, pxPerM, { fill, stroke, ghost = false, depthCone = false, frontCone = false, coneLen = 3 } = {})
export function tree2d(ctx, x, y, rPx, { state = 'tree' /*'tree'|'nottree'|'unknown'|'hidden'*/, ringPx = 0 } = {})
export function zone2d(ctx, tf, zoneWorld)         // zoneWorld from orchard-data.zoneToWorld
export function map2d(ctx, tf, map, { layers = ['field','grid','lanes','trees','rings','zones','anchors','checkpoint'], alpha = {} } = {})
export function bar(ctx, x, y, w, h, k /*0..1*/, { color, bg })
```

### 6.13 Sub-part scene modules (T2/T3/T4)

Each `js/partN/pX-Y-*.js` default-exports:
```js
export default {
  id: 'p2-3',
  title: 'รู้ได้ยังไงว่าถึงจุดจริง',
  cases: [
    { id: 'a', title: 'ปกติ: ต้นไม้ยืนยันตำแหน่ง', duration: 14, loop: false, panel: 'clip' /*'none'|'clip'|'app'|'legend'*/, caption: '…verbatim from PLAN…' },
  ],
  mount(ctx) {},                 // build persistent objects (orchard, mower) under ctx.world.root
  setCase(caseId, { replay }) {},// reset scene to t = 0 for this case; create panel content unless replay === true
  update(t, dt) {},              // called every frame; must be idempotent for the same t; dt = 0 while paused
  resetView() {},                // optional; default = world.restoreView()
  unmount() {}                   // dispose everything created; unsubscribe store; remove DOM listeners
};
```
`ctx` passed to `mount`:
```js
ctx = {
  THREE, world, store,           // store = namespace import of js/core/store.js
  panelEl,                       // HTMLElement; app empties it (and destroys tracked clips) before setCase on CASE CHANGE (not on replay)
  createClip(spec),              // → Player mounted into panelEl and tracked by app
  hud: {
    set(rows /*[{label, value, tone?}]*/),   // top-left list; diffed, safe to call every frame
    banner(text | null, tone = 'info'),      // big pill top-center; null hides
    clear()
  },
  registerMower(mower),          // lets the toolbar "ป้ายชิ้นส่วน" toggle part labels
  navigate(hashId),              // e.g. 'p1-3-b'
  env: { isMobile, reducedMotion }
}
```
Rules:
- All 3D objects go under `world.root`. App calls `module.unmount()`, then `world.clearRoot()`, `world.resetLights()`, clears labels, HUD and panel.
- Animation state is derived from `t` (pure). Precompute paths/samplers/foundAt tables in `setCase`. Camera moves that happen mid-timeline are triggered by comparing the current phase index with the last applied one (not by accumulating time).
- A case with `duration: null` is interactive: no play/replay, `t` keeps running for idle effects.
- Subscribe to the store only while mounted; on change, update 3D incrementally via `orchard.update(map, change)`.

### 6.14 `js/app.js` (T1A)
```js
const REGISTRY = [
  { part: 'p1', id: 'p1-1', nav: '1 ขับสแกน', title: 'ขับรีโมทสแกนสวน', load: () => import('./part1/p1-1-scan.js') },
  { part: 'p1', id: 'p1-2', nav: '2 ยืนยันต้นไม้', title: 'ยืนยันต้นไม้ในแอป', load: () => import('./part1/p1-2-verify.js') },
  { part: 'p1', id: 'p1-3', nav: '3 เขตแดง', title: 'กำหนดเขตห้ามเข้า', load: () => import('./part1/p1-3-zones.js') },
  { part: 'p1', id: 'p1-4', nav: '4 ระยะปลูก', title: 'กรอกระยะปลูก', load: () => import('./part1/p1-4-spacing.js') },
  { part: 'p1', id: 'p1-5', nav: '5 แผนที่', title: 'แผนที่สุดท้าย', load: () => import('./part1/p1-5-final.js') },
  { part: 'p2', id: 'p2-1', nav: '1 จุดเริ่ม UWB', title: 'จุดเริ่มด้วยบีคอน UWB', load: () => import('./part2/p2-1-uwb.js') },
  { part: 'p2', id: 'p2-2', nav: '2 ตัดฟันปลา', title: 'เส้นทางตัดแบบฟันปลา', load: () => import('./part2/p2-2-coverage.js') },
  { part: 'p2', id: 'p2-3', nav: '3 ถึงจริงไหม', title: 'รู้ได้ยังไงว่าถึงจุดจริง', load: () => import('./part2/p2-3-arrival.js') },
  { part: 'p2', id: 'p2-4', nav: '4 แดดแรง', title: 'แดดแรงรบกวน LiDAR', load: () => import('./part2/p2-4-glare.js') },
  { part: 'p2', id: 'p2-5', nav: '5 กล้องหน้า', title: 'กล้องหน้า: สิ่งมีชีวิตและสิ่งกีดขวาง', load: () => import('./part2/p2-5-frontcam.js') },
  { part: 'p2', id: 'p2-6', nav: '6 กันชน', title: 'ชนแล้วหยุด ขยับออกข้าง', load: () => import('./part2/p2-6-bump.js') },
  { part: 'p2', id: 'p2-7', nav: '7 รวม 4 เซนเซอร์', title: '4 เซนเซอร์ช่วยกันแก้ค่าคลาด', load: () => import('./part2/p2-7-fusion.js') },
  { part: 'p2', id: 'p2-8', nav: '8 กลับจุดเริ่ม', title: 'กลับจุดเริ่มและยืนยันด้วย UWB', load: () => import('./part2/p2-8-return.js') },
];
```
Responsibilities:
- Router on `hashchange` (`#p1-1-a` format; invalid → `#p1-1-a`, use `history.replaceState`). Part tabs, sub-part tabs (role=tablist), case chips (aria-pressed), h2 title, caption (`case.caption` in a `<p class="ts-caption">` directly under the viewport block).
- Lifecycle: same sub-part → `setCase`; different sub-part → `unmount` old, `clearRoot`, `resetLights`, dynamic `import`, `mount`, `setCase`. Import failure → viewport message "ส่วนนี้ยังไม่พร้อม" and no crash.
- Clock: one rAF loop: `t` (case-local), `playing`, `duration`, `loop`. At end: hold at `duration` (or wrap if loop). Progress bar width = t/duration. Toolbar: เล่น/หยุดชั่วคราว, เล่นซ้ำ (t = 0, `setCase(id, {replay:true})`, clears HUD), มุมกล้องเริ่มต้น (`module.resetView?.() ?? world.restoreView()`), ป้ายชิ้นส่วน (toggle `showPartLabels` on registered mowers).
- `prefers-reduced-motion` → timelines start paused at t = 0.
- Panel visibility from `case.panel`.
- Pauses the loop when the tab is hidden or the viewport is off-screen.
- Theme: listen to `matchMedia('(prefers-color-scheme: dark)')` and MutationObserver on `document.documentElement[data-theme]` → dispatch `window` event `themechange` → `world.setBackgroundFromTheme()`.
- If `createWorld` throws → viewport shows "อุปกรณ์นี้แสดงภาพ 3 มิติไม่ได้" ; caption still renders.
- Footer `<details><summary>เกี่ยวกับภาพจำลองนี้</summary>` with the footer text from PLAN §6 plus the illustrative bullet list (Thai).

---

## 7. DOM skeleton (index.html, T1A)

```html
<header class="ts-header"> <h1>ตาสวน</h1> <p>จำลองการทำแผนที่และการวิ่งของรถตัดหญ้าในสวนทุเรียน</p>
  <nav class="ts-parts" role="tablist"> (2 buttons) </nav></header>
<main class="ts-main">
  <nav class="ts-subtabs" role="tablist"></nav>
  <h2 class="ts-title"></h2>
  <div class="ts-cases" role="group" aria-label="เลือกกรณี"></div>
  <section class="ts-stage">
    <div class="ts-left">
      <div class="ts-viewport" id="viewport">   <!-- canvas + CSS2D layer + .ts-hud + .ts-banner + .ts-toolbar -->
      </div>
      <div class="ts-progress"><i></i></div>
      <p class="ts-caption"></p>
    </div>
    <aside class="ts-panel" id="panel" hidden></aside>
  </section>
</main>
<footer class="ts-footer"> <details>…</details> </footer>
```
Before JS loads, `.ts-viewport` shows "กำลังโหลดฉาก 3 มิติ…".

CSS class prefixes: shell `ts-`, HUD `ts-hud`, banner `ts-banner--{tone}`, 3D labels `lbl lbl--{tone}`, clip player `clip-`, app mock `mock-`, Part 2 extras `p2a-` / `p2b-`.

---

## 8. Performance and quality limits

- ≤ 60 000 triangles per scene (orchard ≈ 10k, mower ≈ 8k, ghost ≈ 2k, grass patches ≤ 12k each, ≤ 1 patch at a time).
- ≤ 150 draw calls; merge static geometry where easy (rings may be one merged mesh).
- LiDAR: compute 720 rays per frame max; draw ≤ 180 line segments; hit points as one `THREE.Points`.
- pixelRatio cap 2 (1.5 mobile). One WebGL context for the whole site (one World).
- No per-frame allocations in hot paths (reuse vectors/arrays).
- Labels: ≤ 30 CSS2D labels visible at once.
- Dispose everything on unmount; check `renderer.info.memory` stays flat when switching sub-parts 10×.
- Target 60 fps desktop, ≥ 30 fps mid phone.
- Accessibility: all buttons keyboard-reachable, visible focus ring (2 px lime outline + brand offset), `aria-pressed` on chips, `aria-live="polite"` on the caption.

---

## 9. Deterministic animation recipe

```js
setCase(id) {
  this.caseId = id;
  this.plan = planCoverage(store.getMap(), { step: 1 });
  this.sampler = makeSampler(this.plan.mow);
  this.lastPhase = -1;
  world.setView({ pos: [26, 42, 50], target: [26, 0, 18] });
}
update(t) {
  const k = seg(t, 0, 30);                    // progress
  const p = this.sampler.at(k * this.sampler.length);
  mower.setPose(p.x, p.z, p.heading);
  swath.setDistance(k * this.sampler.length);
  const ph = phaseOf(t, [[0,'a'],[12,'b']]);
  if (ph.index !== this.lastPhase) { this.lastPhase = ph.index; if (ph.name === 'b') world.setView(...); }
}
```
