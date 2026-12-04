# REVIEW: ตาสวน sim_web (Opus reviewer, 2026-12-04)

## Verdict

**Not ready to share yet. Close, though.** Content is faithful to the spec and honest. All 38 cases load. Every caption and case title matches PLAN.md word for word (checked by script). Console errors: 0. Geometry and texture counts stay flat across 3 rounds of sub-part switching. Draw calls are 4–118 per real scene, under the 150 budget. All Part 2 cases also run without `update()` failures at spacing 12 / ring 2.5 and at spacing 6. The page has no horizontal overflow at 375 px. Sensor placement matches the spec: depth camera on the mast facing left (−z), front camera on the mast top facing +x, 4 bumper switches in NC series, dead wheel present. No claim of 100% accuracy, no GPS, no engine brand. Visual SLAM is presented only as a concept.

Three P0 problems block sharing. P0-1 is already fixed by the reviewer. Fix P0-2 and P0-3 plus the P1 list, re-walk the 38 cases, then publish.

Owner groups (no file overlaps):
- **core**: `index.html`, `css/site.css`, `js/app.js`, `js/clips/player.js`, `js/clips/draw2d.js`, `js/core/*`
- **part1**: `js/part1/*`, clips `lidar-arc loop-closure wifi-connect inflation snap-grid final-map`, `css/part1.css`
- **part2a**: `js/part2/p2-1..p2-4`, `js/part2/p2a-common.js`, clips `trilateration boustrophedon error-sawtooth landmark-check glare-crosscheck`, `css/part2a.css`
- **part2b**: `js/part2/p2-5..p2-8`, `js/part2/p2b-common.js`, clips `risk-zone bump-sequence sensor-vote return-check p2b-kit`, `css/part2b.css`

Importing a pure helper read-only from another group's file is allowed (for example `../part1/p1-common.js`). Editing another group's file is not.

---

## P0: must fix before sharing

### P0-1 · Ribbons were never drawn: planned paths, entry path, detours, dimension lines (core) · DONE by reviewer
`fx.makeRibbon` set `drawRange(0,0)` and only appeared after a `setProgress()` call, which most callers never make. As a result these were invisible:
- p2-2 a/b/c: the lime planned path, the brand-green entry path, and the bright detour arcs (the main visual of p2-2-c)
- p1-1-c: the true route
- p1-3-a: the dimension line
- p1-3-c: the mower path
- p1-4-a: the spacing arrow

**Applied:** in `js/core/fx.js` `makeRibbon`, after `makeStrip(...)` add `strip.setLength(strip.length);`. Ribbons now start fully drawn. Callers that animate already call `setProgress` in the same frame (p1-1 trail/ghost, p2-5 detour), and p2-8 already calls `setProgress(1)`. Swath trails still start empty. Verified in the browser: no zero-draw ribbons left in p2-2-a/b/c, p1-1-c, p1-3-c or p1-4-a.

**Owners part1 / part2a:** re-check your cases visually now that these lines appear (z-order, colors, nothing covering labels). In p2-2-a the full lime `plan.all` ribbon plus the entry ribbon may now be busy. If so, lower its opacity to 0.5.

### P0-2 · Part 1 label edits don't reach Part 2 consistently (issue #1) (part1, part2a, part2b)
There are three different rules today:
- `p1-common.reviewedMap` works per detection: an unreviewed label becomes the truth, an explicit edit is kept.
- `p2a-common.prepareMap` and `p2b-common.reviewedMap` are all-or-nothing: truth only if *nothing* was reviewed, otherwise the raw auto labels.

Reproduced: mark only the post (D25) "ไม่ใช่ต้นไม้" in p1-2-b. p1-5 then shows 24 trees with 0 uncovered gaps. Part 2 switches to the raw map: the pipe becomes a "tree" with a ring in lane L4, R3-T5 loses its ring, and the planner reports **6 uncovered segments**. The final map and Part 2 disagree.

**Decision:** one rule everywhere after p1-4, the per-detection rule already used by p1-5.
- A label the user set explicitly is always used, and it flows into p1-5 and every Part 2 scene and planner.
- A detection the user never touched is shown as if correctly reviewed (truth).
- p1-2 / p1-3 / p1-4 keep using the raw store map (that is the review step itself).

Changes:
- **part2a** `js/part2/p2a-common.js`:
  ```js
  import { reviewedMap as fillUnreviewed } from '../part1/p1-common.js';
  export function prepareMap(store, opts = {}) {
    const raw = store.getMap();
    let map = fillUnreviewed(raw);
    if (opts.clearPath) map = dropZonesOnPath(map, opts.clearPath); // see P0-3
    return { raw, map, truth: raw.detections.some((d) => d.userIsTree == null) };
  }
  ```
  Remove the `applyTruthLabels` import. Keep `SHOW_TRUTH_NOTE = false`.
- **part2b** `js/part2/p2b-common.js` `reviewedMap(store, …)`: replace the `reviewed ? m : applyTruthLabels(m)` line with `let out = fillUnreviewed(m);`, using the same import. Keep `dropZoneTypes` for now (see P1-3).
- **part1**: no code change for the rule itself. p1-5 already uses it. Add the note in P1-6.
- **Test:** mark only D25 false, then open p2-2-b. The HUD must not show "มี … ช่วงที่เส้นทางเข้าไม่ถึง", and R3-T5 must have a ring in p2-2/p2-8. Then mark R2-T3 false. Its ring must disappear in p1-5, p2-2 and p2-8. Reset with `__tasuan.store.resetAll()`.

### P0-3 · The mower drives straight through the mapped hole red zone in p2-3 and p2-4 (part2a)
The default hole `หลุม` sits at (12, 10). That is exactly the lane L1 centreline these scenes drive along (x 8 → 26). The "หลุม" label and red disc are under the mower around t ≈ 3–4 s in p2-3-a/b/c and p2-4-a/b/c. This contradicts the site's core rule that red zones are no-go. It also muddles p2-3-c (an *unmapped* hole 4 m after a *mapped* one the mower just drove over). p2-6 already avoids this with `dropZoneTypes: ['hole']`.

**Fix:** drop any zone that blocks the scripted straight drive. This handles the default hole and any zone the user draws in lane L1. In `p2a-common.js`:
```js
import { inflateObstacles } from '../core/planner.js';
import { obstacleIntervalAtZ } from '../core/geom.js';
// path = { z, x0, x1 }: drop zones whose inflated footprint crosses the segment (margin 0.3 m)
export function dropZonesOnPath(map, { z, x0, x1 }) {
  const hit = new Set();
  for (const ob of inflateObstacles(map)) {
    if (ob.src !== 'zone') continue;
    for (const dz of [-0.3, 0, 0.3]) {
      const iv = obstacleIntervalAtZ(ob, z + dz);
      if (iv && iv[1] > x0 - 1 && iv[0] < x1 + 1) hit.add(ob.id);
    }
  }
  return hit.size ? { ...map, zones: map.zones.filter((zn) => !hit.has(zn.id)) } : map;
}
```
p2-3 and p2-4 call `prepareMap(store, { clearPath: { z: laneL1Z(map), x0: st.x0, x1: st.xEnd + 4 } })`. Compute `laneL1Z` from the raw map first. Use it in both `mount` and `setCase`.

---

## P1: should fix before sharing

### P1-1 · Render loop and clips must not depend on `visibilitychange` (issue #4) (core)
The site runs inside a claude.ai iframe. Browsers already stop rAF in hidden documents, so gating on `document.hidden` adds risk with no benefit: if the event never fires, the loop stays dead.
- `js/app.js`
  - `setActive()`: `const next = state.inView;` (drop `state.pageVisible`).
  - Keep a `visibilitychange` listener only to set `state.last = performance.now()` when the page becomes visible. dt is already clamped to 0.1.
  - Add a self-check so a missed IntersectionObserver callback can't freeze the scene:
    ```js
    const recheck = () => { const r = el.viewport.getBoundingClientRect();
      state.inView = r.bottom > 0 && r.top < (window.innerHeight || document.documentElement.clientHeight) && r.width > 0;
      setActive(); };
    ['pointerdown', 'keydown', 'focus', 'resize', 'scroll'].forEach((ev) => window.addEventListener(ev, recheck, { passive: true }));
    window.addEventListener('hashchange', recheck);
    ```
  - Call `recheck()` once at the end of `boot()`.
- `js/clips/player.js`
  - `canRun()` → `!destroyed && visible`. Remove the `tabVisible` gating; keep `onVis` only to reset `last`.
  - In `play()`, if `visible` is false, re-check the element rect (same formula) before giving up.

### P1-2 · Clips follow the toolbar play/pause (issue #8) (core)
Today the 3D can say "หยุด · ดับเครื่องใบมีด" while the clip next to it says "วิ่งต่อ" (p2-5-a after any pause). Full time-sync is not needed because clip and case lengths differ on purpose. Fix:
- `js/app.js` `togglePlay()`, after flipping `state.playing`:
  ```js
  for (const c of state.clips) { try { state.playing ? c.play() : c.pause(); } catch (_) {} }
  ```
- `replay()` already restarts clips. The clip's own buttons and scrubber stay independent.

### P1-3 · The same "no zone on the scripted path" guard for part2b scenes (part2b)
Same rule as P0-3 for p2-5 (lane L2, x 8 → 24, incl. the 1 m bucket detour), p2-6 (lane L1) and p2-7 (lane L2, x 10 → 20). With the default map only p2-6 is affected (handled by `dropZoneTypes`), but a zone the user draws in Part 1 can land on these paths. Add a `clearPath` option to `p2b-common.reviewedMap` using the same helper. Import `dropZonesOnPath` from `p2a-common.js` read-only, or copy it. Use it in p2-5 / p2-6 / p2-7, then delete `dropZoneTypes`.

### P1-4 · Red tree rings are invisible from overview cameras, especially in light theme (issue #2) (core, part1)
- **Cause, two parts.**
  - The ring line is 0.08 m wide, under 1 px at top-view distances.
  - The 12% fill is lost on the light grass, and the ring (r 1.5) sits under canopies (r 2.5–3.2). Confirmed in p1-5-a/b light: no ring visible at all.
- **core** `js/core/orchard3d.js` `buildRings()`:
  - line `RingGeometry(R - 0.07, R + 0.07, 48)`
  - fill opacity `0.2`
  - line material `opacity: 1`
- **part1** `p1-5-final.js` case b: `setCanopyOpacity(0.6)` (PLAN said 0.9; 0.6 keeps the rings readable while orbiting).

### P1-5 · Planner: 26 of 32 detours are tiny wiggles at band edges (issue #5) (core)
`laneBands` uses the nominal row z, but rings sit at the *measured* trunk positions (±0.15 m). Every edge pass clips a few rings by 5–20 cm and gets a 13-point arc. The default map produces 396 detour points; only the pond/ditch detours are meaningful. This clutters p2-2-b/c and the "zigzag between trees" story.

Fix in `js/core/planner.js` only, so the `laneBands` contract is unchanged. Right after `const bands = laneBands(map, hw);`:
```js
for (const b of bands) {               // shrink each band so edge passes clear the measured rings
  for (const ob of obstacles) {
    if (ob.src !== 'ring') continue;
    if (ob.z < b.lo && ob.z + ob.r > b.lo) b.lo = ob.z + ob.r + 1e-6;
    if (ob.z > b.hi && ob.z - ob.r < b.hi) b.hi = ob.z - ob.r - 1e-6;
  }
  b.center = (b.lo + b.hi) / 2;
}
const bandsOk = bands.filter((b) => b.hi >= b.lo);
```
Then iterate `bandsOk`. Also in `detourPoints`, scale the arc count with the swept angle: `const n = Math.max(2, Math.round(arcSegments * Math.abs(tb - ta) / Math.PI));`.

Then re-check:
- the default map still has `uncovered.length === 0`
- p2-2-c still finds the pond detour in band L2
- p2-8 still starts at `mow[last]`

### P1-6 · p1-5 must say when it auto-resolved unreviewed labels (part1)
With P0-2 the final map silently "fixes" the post, pipe and R3-T5 if the user skipped p1-2. In `createLegend` (app-mock.js), or in p1-5 under the summary, add one muted line. Show it only when some detection has `userIsTree == null` and an auto label that differs from the truth (`(d.treeId !== null) !== d.autoIsTree`):
`มี {n} จุดที่ยังไม่ได้ตรวจในแอป ภาพนี้แสดงเหมือนตรวจถูกแล้ว ในสวนจริงต้องตรวจเองที่หน้า "ยืนยันต้นไม้"`
(n = 3 by default.)

### P1-7 · Reduced motion shows the first (often empty) frame (issue #10) (core, part2a, part2b)
With `prefers-reduced-motion`, non-looping cases open paused at t = 0. For example, p1-5-a at t = 0 shows an empty map because every layer has opacity 0.
- **core** `js/app.js` `startCase()`: when `reducedMotion() && state.duration !== null && !c.loop`, set `state.t = state.duration` before `safeUpdate`. `togglePlay` already turns "play at the end" into replay. Then walk all 38 cases with `__tasuan.state.t = duration` and check that each end frame makes sense (the seek tests in this review suggest it does).
- **part2a / part2b**: add `posterAtEnd: true` to the spec returned by each Part 2 clip module. Part 1 clips already have it.

### P1-8 · p2-3-b numbers disagree between 3D and clip (part2a)
The 3D says "ต้นยังอยู่หน้ากล้อง 3.6 ม." / "แก้ตำแหน่ง −3.6 ม.", while the clip says 1.6 m. A 3.6 m slip in about 6 m of mud is also implausible.
- Tune the mud speed factor in `p2-3-arrival.js` so dx ≈ 1.6 m at t = 8, or make the clip read the same constant.
- Label it "(ตัวอย่าง)".
- Change the wording to "ต้นยังอยู่ข้างหน้า {dx} ม. (ตัวอย่าง)". The camera faces left, so "หน้ากล้อง" (in front of the camera) is misleading.

---

## P2: nice to have

| # | Owner | File | Change |
|---|---|---|---|
| P2-1 | core | `js/core/fx.js` | **DONE by reviewer** (issue #7): dashed branch of `buildPieces` now always advances `t` (`Math.max(t1, t + 1e-6)` and `Math.max(period - phase, 1e-6)`). The old code could stall when `(s+t) % period` landed within one ulp of `period`. Verified, no regression. The other loops in fx.js are bounded `for` loops or a binary search. |
| P2-2 | core | `css/site.css` | Toolbar overflow at ~700 px (issue #3) **could not be reproduced**: the toolbar is 443–492 px and the viewport is ≥ 567 px whenever labels show. For margin, change `@container ts-viewport (max-width: 560px)` to `(max-width: 600px)`. |
| P2-3 | core | `css/site.css` | `.ts-hud` background to `color-mix(in srgb, var(--surface) 96%, transparent)`: 3D labels show through the HUD on phones. |
| P2-4 | core | `index.html` | The footer line "ตัวเลขทุกตัวเป็นค่าตัวอย่าง" conflicts with the "(ตัวอย่าง)" marking in the details text (1.5 m default, 16-inch blade and the 4×6 layout are spec values). Change it to: `ภาพจำลองเพื่ออธิบายหลักการ ตัวเลขที่มีคำว่า (ตัวอย่าง) เป็นค่าสมมติ ต้องปรับหลังทดลองกับรถจริง` |
| P2-5 | core | `js/core/orchard3d.js` | Zone labels sit on the zone centre and hide the small hole/pond discs in top views. Give zone labels an offset of `[0, 0.6, -(r + 0.4)]`. A1/A2/A3 and "จุดเริ่ม" overlap in overview shots (p1-5, p2-2-b); hide the anchor labels when the camera is more than 35 m away, or shorten the offsets. |
| P2-6 | part1 | `p1-5-final.js` | p1-5-a: the toolbar covers the ditch label at the bottom. Use `zMax: b.zMax + 6` (was +3). |
| P2-7 | part1 | `p1-2-verify.js`, `app-mock.js` | Confidence is illustrative (PLAN §6). Make it "ต้นจริง แต่หญ้าบัง ความมั่นใจ 42% (ตัวอย่าง)", and the detail row "ความมั่นใจ {p}% (ตัวอย่าง)". |
| P2-8 | part2b | `p2-7-fusion.js` | Add the muted HUD row `ค่าเป็นตัวอย่าง` (same as p2-5's "ค่าความมั่นใจเป็นตัวอย่าง"). The panel note says so, but the HUD numbers stand alone. |
| P2-9 | part2b | `clips/return-check.js` | "ค่อยๆ ขยับช้าๆ" is redundant. Change it to "ค่อยๆ ขยับเข้าหา". |
| P2-10 | part2a | `p2-4-glare.js` | The "กล้อง {d} ม." / "LiDAR {d} ม." labels drift into the HUD corner at t ≈ 9 in p2-4-c. Give them a smaller y offset, or attach them at the trunk instead of the midpoint. |
| P2-11 | core | — | Draw calls (issue #6): real scenes measure 4–118, under 150. The 145–166 count is only on `dev/core-test.html`. **No action.** |

---

## Publishing (issue #9) (T5)
Publish **only**:
- `index.html`
- `css/site.css`, `css/part1.css`, `css/part2a.css`, `css/part2b.css`
- `js/app.js`, `js/core/*.js`, `js/clips/*.js`, `js/part1/*.js`, `js/part2/*.js`

Use explicit `files` entries with `as` equal to the relative path. Never include `dev/`, `*.md` (PLAN, ARCHITECTURE, TASKS, HANDOFF, REVIEW) or `.claude/`. Check that nothing under `js/` imports from `dev/`. Today only the `window.__tasuanRegistryOverride` hook refers to dev pages, and it is inert. After publishing, open the artifact and check, inside the iframe:
- `#p2-3-b` routing
- three.js loads from jsdelivr
- Noto Sans Thai renders
- the 3D animates without any click (this is what P1-1 guards)

## Builder issues: disposition
1. Labels flow → **P0-2** (one per-detection rule) + **P1-6** (visible note).
2. Faint rings → **P1-4**.
3. Toolbar overflow → not reproducible, **P2-2**.
4. pageVisible in embeds → **P1-1**.
5. Tangent detours → **P1-5**. Real cause: nominal band edges vs measured rings; 26 of 32 detours are wiggles.
6. Draw calls → no action (**P2-11**).
7. fx dash loop → checked; extra guard **applied** (P2-1). Other loops are safe.
8. Clip clock → **P1-2** (toolbar pause/play drives clips; no time-lock).
9. Publishing → section above.
10. Light theme / reduced motion → light-theme clips checked readable (p2-2, p2-3, p2-4, p2-5, p2-6, p2-8 panels). 3D rings fixed via P1-4. Reduced-motion poster frames → **P1-7**.

## Re-test after fixes
- Walk all 38 hashes: 0 console errors, captions unchanged.
- Run the P0-2 label test.
- Check no mower crosses a red zone in p2-3 / p2-4 / p2-6.
- Light + dark at 1280 px and 375 px.
- Switch sub-parts 10×: geometry count stays flat.
