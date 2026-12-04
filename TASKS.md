# TASKS: parallel build plan

Every builder reads `PLAN.md` (content) and `ARCHITECTURE.md` (contracts) first. Own only the files listed for your task. Thai UI text is copied verbatim from PLAN.md.

## Waves

| Wave | Tasks (parallel inside a wave) | Gate to next wave |
|---|---|---|
| 1 | **T1A** shell/runtime · **T1B** core 3D + data + planner | both pass their done-criteria; `dev/core-test.html` renders orchard + mower + planned path |
| 2 | **T2** Part 1 · **T3** Part 2 (1–4) · **T4** Part 2 (5–8) | each sub-part loads, every case plays, no console errors |
| 3 | **T5** integration + QA + publish (Sonnet), then Opus review | checklist in T5 |

Why two T1 tasks: the core is the critical path; splitting runtime (T1A) from 3D content/data (T1B) halves the wait without file overlap. The only cross-dependency is `store.js` (T1A) importing `orchard-data.js` (T1B) — code against the contract in ARCHITECTURE §6.3; T1A may stub `generateMap` in its `dev/` page until T1B lands.

## Local testing (all tasks)

ES modules need http, not `file://`.
```
cd "D:\Desktop\Lawn mower\Lawn mower\sim_web"
python -m http.server 8000
```
Open http://localhost:8000/ (case: http://localhost:8000/#p2-3-b). Keep DevTools console open; zero errors/warnings from our code is required. Test at 1280 px and 375 px wide (DevTools device mode) and in dark mode (`prefers-color-scheme: dark` emulation and `document.documentElement.dataset.theme='dark'`).
Builders using the Claude Browser pane may add `D:\Desktop\Lawn mower\.claude\launch.json` (T1A creates it if absent) with config `{ "name": "sim_web", "runtimeExecutable": "python", "runtimeArgs": ["-m","http.server","8000","--directory","Lawn mower/sim_web"], "port": 8000 }` and use `preview_start` with name `sim_web`.

---

## T1A — Shell and runtime (Wave 1)

**Owns:** `index.html`, `css/site.css`, placeholders `css/part1.css`, `css/part2a.css`, `css/part2b.css` (one comment line each, then hand over), `js/app.js`, `js/core/store.js`, `js/core/world.js`, `js/core/anim.js`, `js/clips/player.js`, `js/clips/draw2d.js`, `dev/t1a-*.html`, optional `..\..\.claude\launch.json`.

**Inputs:** ARCHITECTURE §1, §3, §6.1, §6.4, §6.6, §6.10, §6.12, §6.13, §6.14, §7, §8; PLAN §1, §3, §6 (footer text).

**Steps**
1. `index.html`: importmap (exact), Google Fonts link (Noto Sans Thai 400/600/700, `display=swap`, with `preconnect`), viewport meta `width=device-width, initial-scale=1`, `<title>ตาสวน · จำลองแผนที่และการวิ่ง</title>`, DOM skeleton §7, footer `<details>`.
2. `site.css`: tokens from PLAN §3 using `light-dark()` + `[data-theme]` overrides; layout breakpoints (≥1000 side-by-side 62/38, <1000 stacked, ≤600 compact); tabs/chips as horizontal scrollers; toolbar; HUD; banner tones; `.lbl` label pills; clip player; focus rings; reduced motion.
3. `anim.js`, `draw2d.js` (incl. `map2d` using orchard-data's `zoneToWorld`, `confirmedTrees`, `laneBands`), `player.js`.
4. `store.js` with persistence and subscribe.
5. `world.js`: renderer, camera, OrbitControls (damping; `enablePan=false` on mobile; maxPolarAngle 85°; min/max distance 2–140), hemi + directional light, persistent ground, fog, CSS2D labels, tweens, follow, autoOrbit, setTopView, restoreView, pick, clearRoot, resetLights, theme background.
6. `app.js`: registry, router, lifecycle, clock, toolbar, panel, HUD, theme events, visibility pause, error fallbacks.
7. `dev/t1a-clip.html`: a sample clip (circle moving) proves play/pause/replay/scrub/resize/dark mode.

**Done when**
- Site loads with nav for all 13 sub-parts; selecting an unbuilt sub-part shows "ส่วนนี้ยังไม่พร้อม" without errors.
- A stub module (in `dev/`) mounted via registry override proves: case switching, replay, pause, progress bar, HUD rows/banner, panel show/hide, camera reset, labels.
- Theme switch updates page, 3D background and clip colors live.
- No layout overflow at 360 px width.

---

## T1B — Core 3D content, data, planner (Wave 1)

**Owns:** `js/core/orchard-data.js`, `js/core/orchard3d.js`, `js/core/mower.js`, `js/core/planner.js`, `js/core/geom.js`, `js/core/fx.js`, `dev/core-test.html` (+ `dev/t1b-*.html`).

**Inputs:** ARCHITECTURE §3–§6.3, §6.5, §6.7–§6.9, §8; PLAN §2.

**Steps**
1. `geom.js` (unit-check `trilaterate` with A1–A3 → (0,0) within 1 mm; ray-circle; sampler).
2. `orchard-data.js`: `generateMap` with the exact defaults/seeds, `respace`, grid helpers, `laneBands`, `scanRoute`, `snapToGrid`, Thai name helpers.
3. `planner.js` exactly per §6.5. Self-check in `dev/core-test.html`: default map → no `uncovered`; pond and hole produce detours; ditch splits passes in band L4; `ret` ends at (0,0); print `passes`, `lengths`, `mowArea`.
4. `mower.js`: full model, ghost variant, part API, explode, labels, highlight. Triangle count printed in dev page.
5. `orchard3d.js`: all layers, markers, `update(map, change)` paths.
6. `fx.js`: every helper in §6.9, each demonstrated in the dev page (LiDAR scan around the mower with glare toggle; ribbons; swath trail; FOV cones on mower sensors; pulses; wifi waves; sprites; grass patch; actor props).

**Done when**
- `dev/core-test.html` (standalone, creates its own renderer or uses `createWorld` once T1A lands) shows orchard + zones + rings + anchors + CP + mower driving the planned path with swath trail, LiDAR scan live.
- Changing spacing (6, 8, 12) and ring radius (0.5, 1.5, max) regenerates without errors; planner still returns a path.
- Scene triangle count ≤ 60k (print `renderer.info.render.triangles`).

---

## T2 — Part 1: mapping (Wave 2)

**Owns:** `js/part1/p1-1-scan.js`, `p1-2-verify.js`, `p1-3-zones.js`, `p1-4-spacing.js`, `p1-5-final.js`, `app-mock.js`; clips `js/clips/lidar-arc.js`, `loop-closure.js`, `wifi-connect.js`, `inflation.js`, `snap-grid.js`, `final-map.js`; `css/part1.css`; `dev/t2-*.html`.

**Inputs:** PLAN §4 Part 1, §5 (app mock), §2; ARCHITECTURE §6.3, §6.4, §6.8, §6.9, §6.11–§6.13.

**Notes**
- `app-mock.js` exports `createAppMock(panelEl, { store, tab, onNavigate })` → `{ setTab(tab), destroy() }` and `createLegend(panelEl, map)` → `{ destroy() }`. Tabs: `'verify' | 'zones-ring' | 'zones-draw' | 'spacing' | 'map'`.
- Map edits flow only through `store`; 3D listens via `store.subscribe` → `orchard.update(map, change)`.
- p1-1-a `foundAt` precompute uses `makeLidarScan().update` logic offline (or geom `rayCircle` directly) at 0.25 s steps.
- p1-2-b, p1-3-a, p1-3-b, p1-4-a have `duration: null`.

**Done when**
- All 13 Part 1 cases match PLAN timelines and captions; the 6 clips play/pause/replay/scrub.
- Edits in the app mock (labels, ring radius, zones, spacing) are visible in 3D immediately, persist after reload, and appear in p1-5 map and in Part 2 planner paths.
- Mock is usable at 375 px (tap targets ≥ 32 px radius) and in dark mode.

---

## T3 — Part 2, sub-parts 1–4 (Wave 2)

**Owns:** `js/part2/p2-1-uwb.js`, `p2-2-coverage.js`, `p2-3-arrival.js`, `p2-4-glare.js`; clips `js/clips/trilateration.js`, `boustrophedon.js`, `error-sawtooth.js`, `landmark-check.js`, `glare-crosscheck.js`; `css/part2a.css`; `dev/t3-*.html`.

**Inputs:** PLAN §4 p2-1…p2-4, §2, §6; ARCHITECTURE §6.2, §6.5, §6.7–§6.13.

**Notes**
- UWB ranges computed from geometry (`dist`), NLOS adds +0.6 m to A2; residual from `trilaterate`.
- p2-2 uses `planCoverage(store.getMap(), {step: DEFAULTS.demoStep})`; HUD speed-up factor `k = round(length / duration / 1.0)`.
- p2-3 ghost mower = `createMower({ghost:true})`; the "camera sees tree ahead by dx" value = along-track distance between real mower x and tree x.
- p2-4 moves `world.sunLight`; `unmount` must call `world.resetLights()` too. Glare noise via `makeLidarScan` `glare` option (deterministic).

**Done when**
- All 12 cases (p2-1 a–c, p2-2 a–c, p2-3 a–c, p2-4 a–c) match PLAN; 5 clip modules with all variants play/replay.
- p2-2 path updates if the user changed zones/rings/spacing in Part 1 (reload Part 2 after edits).

---

## T4 — Part 2, sub-parts 5–8 (Wave 2)

**Owns:** `js/part2/p2-5-frontcam.js`, `p2-6-bump.js`, `p2-7-fusion.js`, `p2-8-return.js`; clips `js/clips/risk-zone.js`, `bump-sequence.js`, `sensor-vote.js`, `return-check.js`; `css/part2b.css`; `dev/t4-*.html`.

**Inputs:** PLAN §4 p2-5…p2-8, §2, §6; ARCHITECTURE §6.2, §6.5, §6.7–§6.13.

**Notes**
- Risk/watch zones are ground rects parented to the mower object (they move with it).
- Detection frames via `fx.makeDetectionFrame`; actors via `fx.makePerson/makeDog/makeBucket/makeStump/makeBranch`.
- p2-7 sensor values: interpolate 0 → final values over the 10 s drive; vote rule (also stated in clip): median of 4; outlier if `|v - median| > max(0.3 m, 5% of median)`; fused = weighted mean of the rest (weights: ล้ออิสระ 1.5, ล้อขับ 1.0, มอเตอร์ 0.5, IMU 0.3). ≥ 2 outliers → HUD "ไม่แน่ใจ → ชะลอ/หยุด" (not shown in default variants).
- p2-8 start pose = last point of `plan.mow`; swath fully drawn (`setDistance(length)`).

**Done when**
- All 13 cases (p2-5 a–d, p2-6 a–c, p2-7 a–d, p2-8 a–b) match PLAN; 4 clip modules with all variants play/replay.
- Mower part labels (toolbar "ป้ายชิ้นส่วน") work in p2-6 and p2-7.

---

## T5 — Integration, QA, publish (Wave 3)

**Owns after Wave 2:** everything (resolve `// REQUEST(...)` notes; minimal cross-file fixes).

**Checklist**
1. Walk every one of the 38 cases via hash (`#p1-1-a` … `#p2-8-b`): caption text equals PLAN verbatim; HUD/banners Thai; no console errors; replay/pause/camera reset work.
2. Switch sub-parts 10× quickly: `renderer.info.memory.geometries/textures` stays flat; no duplicate labels; rAF count stays 1.
3. Performance: triangles ≤ 60k per scene (log `renderer.info.render.triangles`); 375 px phone emulation with 4× CPU throttle remains usable.
4. Responsive 360/768/1280 px; dark + light; reduced motion.
5. Cross-part data flow: edit labels/rings/zones/spacing in Part 1 → reflected in p1-5 and p2-2/p2-8 plans.
6. Accuracy pass against PLAN §6: every illustrative number on screen carries "(ตัวอย่าง)" where PLAN marks it; no engine brand/HP; no "100%" detection claims; no GPS mentions except "ไม่ใช้ GPS".
7. Remove nothing from `dev/` but exclude it from publishing.
8. **Publish**: one private artifact via `publish_files` (multi-file), files: `index.html`, `css/*.css`, `js/**/*.js` with `as` equal to their relative paths; title "ตาสวน · จำลองแผนที่และการวิ่ง", icon "map". Open the artifact link and verify: three.js loads from jsdelivr (allowed by the artifact CSP), fonts load, hash routing `#p2-3-b` works, panel clips run. If the CDN were blocked, vendor `three.module.js`, `OrbitControls.js`, `CSS2DRenderer.js` into `vendor/` and change only the importmap (fix relative `three` import inside the addons by keeping the bare `three` specifier mapped).
9. Report: file list, artifact URL, open issues.

Then the Opus reviewer checks PLAN fidelity and honesty of claims before the link is shared.
