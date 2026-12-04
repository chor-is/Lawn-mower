# ตาสวน (Ta Suan) interactive simulation site: PLAN

Planner: Opus. Builders: Sonnet (see `TASKS.md`). Contracts: `ARCHITECTURE.md`.
All user-facing text is Thai and must be copied **verbatim** from this file (captions, titles, HUD strings marked as final). Code comments are English.

---

## 0. One-paragraph brief

A Thai website explaining how the durian-orchard mower "ตาสวน" builds its map (Part 1) and how it drives (Part 2). Every sub-part shows a Three.js scene with a short Thai caption **under** the 3D viewport, case buttons to switch scenarios, and, where it helps, a 2D canvas clip (play / pause / replay / scrub) in a side panel. Example orchard: 4 rows × 6 trees, spacing 8 m (editable 6–12 m). No GPS anywhere.

---

## 1. Site structure and navigation

```
Header:  ตาสวน  ·  "จำลองการทำแผนที่และการวิ่งของรถตัดหญ้าในสวนทุเรียน"
Part nav (2 big tabs):   [ส่วนที่ 1 ทำแผนที่]  [ส่วนที่ 2 อัลกอริทึมการวิ่ง]
Sub-part tabs (scroll row):  1 ขับสแกน | 2 ยืนยันต้นไม้ | 3 เขตแดง | ...
Case buttons (chips):        [ขับรอบสวน] [LiDAR หาลำต้นยังไง] [ปิดวงที่จุดเริ่ม]
Stage:
  ┌──────────────── viewport (3D) ────────────────┐ ┌──── panel ────┐
  │ HUD (top-left)        banner (top-center)     │ │ 2D clip       │
  │                                               │ │ or app mock   │
  │ toolbar (bottom): เล่น/หยุด · เล่นซ้ำ · มุมเริ่มต้น · ป้ายชิ้นส่วน │ │ + legend      │
  └───────────────────────────────────────────────┘ └───────────────┘
  progress bar (thin, case timeline)
  Caption (Thai, 2–4 short sentences)  ← always directly under viewport
Footer: "ภาพจำลองเพื่ออธิบายหลักการ ตัวเลขทุกตัวเป็นค่าตัวอย่าง ต้องปรับหลังทดลองกับรถจริง"
```

- Route = URL hash, plain ASCII: `#p1-1-a` (part-subpart-case). Default `#p1-1-a`. Invalid hash → default. (Artifact viewer only passes plain `#name` hashes, so never use `#/path`.)
- Switching part tab → first sub-part, first case. Switching sub-part → its first case.
- Panel: shown only when the case has a clip or app mock; otherwise viewport takes full width.
- Desktop ≥ 1000 px: viewport 62% / panel 38% side by side; caption under viewport spans viewport column.
- < 1000 px: stacked: viewport → progress → caption → panel.
- ≤ 600 px: viewport height `min(56vh, 420px)`, tabs and chips are horizontal scrollers (no wrap), panel full width, toolbar icons only (labels in `aria-label`).
- Toolbar buttons (Thai labels): `เล่น` / `หยุดชั่วคราว` (toggle), `เล่นซ้ำ`, `มุมกล้องเริ่มต้น`, `ป้ายชิ้นส่วน` (toggles mower part labels). Interactive cases (no timeline) hide play/replay.
- Header part-nav uses the full words; sub-part tabs use the short nav titles below.

### Nav titles (final)

| id | Part | Nav tab (short) | Full title (h2) |
|---|---|---|---|
| p1-1 | 1 | 1 ขับสแกน | ขับรีโมทสแกนสวน |
| p1-2 | 1 | 2 ยืนยันต้นไม้ | ยืนยันต้นไม้ในแอป |
| p1-3 | 1 | 3 เขตแดง | กำหนดเขตห้ามเข้า |
| p1-4 | 1 | 4 ระยะปลูก | กรอกระยะปลูก |
| p1-5 | 1 | 5 แผนที่ | แผนที่สุดท้าย |
| p2-1 | 2 | 1 จุดเริ่ม UWB | จุดเริ่มด้วยบีคอน UWB |
| p2-2 | 2 | 2 ตัดฟันปลา | เส้นทางตัดแบบฟันปลา |
| p2-3 | 2 | 3 ถึงจริงไหม | รู้ได้ยังไงว่าถึงจุดจริง |
| p2-4 | 2 | 4 แดดแรง | แดดแรงรบกวน LiDAR |
| p2-5 | 2 | 5 กล้องหน้า | กล้องหน้า: สิ่งมีชีวิตและสิ่งกีดขวาง |
| p2-6 | 2 | 6 กันชน | ชนแล้วหยุด ขยับออกข้าง |
| p2-7 | 2 | 7 รวม 4 เซนเซอร์ | 4 เซนเซอร์ช่วยกันแก้ค่าคลาด |
| p2-8 | 2 | 8 กลับจุดเริ่ม | กลับจุดเริ่มและยืนยันด้วย UWB |

Totals: **13 sub-parts, 38 cases, 15 clip modules** (several clips have variants), **4 interactive app-mock cases**.

---

## 2. Default world (used by every scene)

All numbers in meters, computed from the map; values below are for the default spacing S = 8.
Frame: start checkpoint CP = origin (0,0). x = along tree rows ("east"), z = across rows ("south"), y = up. Top view: x right, z down.

- Field offset 2 m from CP; headland margin m = S/2 = 4.
- Field rectangle x ∈ [2, 50], z ∈ [2, 34].
- Trees: x = 6, 14, 22, 30, 38, 46 (cols T1…T6); z = 6, 14, 22, 30 (rows R1…R4). Id `R{row}-T{col}`, e.g. `R2-T3` = (22, 14).
- Tree ring (no-go) default radius 1.5 m. Mower half-width 0.33 m. Inflated ring = 1.83 m.
- Lane bands (mowable, centerline limits): L0 z∈[2.33, 4.17], L1 [7.83, 12.17], L2 [15.83, 20.17], L3 [23.83, 28.17], L4 [31.83, 33.67]. Inner lane centers z = 10, 18, 26.
- Red zones (defaults): hole `หลุม` circle (12, 10) r 0.6 · pond `บ่อน้ำ` circle (30, 18) r 1.2 · ditch `คูน้ำ` rect x∈[36, 46], z∈[32.5, 34].
- UWB anchors: A1 (−3, −3), A2 (4, −3), A3 (−3, 4), post height 1.8 m. CP lies inside their triangle.
- LiDAR detections: 24 real trees (measured with ±0.15 m seeded noise) + 3 false: `เสาไม้` post (18, 6) in row R1 between T2/T3 · `ถังน้ำ` bucket (42, 25.5) in lane L3 · `ท่อปั๊มน้ำ` pipe (26, 33.2) in lane L4. Real tree `R3-T5` (38, 22) has confidence 0.42 and is auto-labelled "not tree" (grass hides the trunk) until the user confirms it.
- Road (outside field, used for return): rectangle 1 m outside the field (x = 1, x = 51, z = 1, z = 35).
- Mower: 0.90 m long, 0.65 m wide, LiDAR at 0.55 m, front camera at mast top 0.86 m pitched 20° down, depth camera on mast at 0.65 m facing **left 90°**, dead wheel under belly center.
- Demo pass step for coverage = 1.0 m (drawn wider than real ~0.35 m for readability; captions say so).

---

## 3. Visual style

### Palette (CSS custom properties; same names used in 3D and 2D via `draw2d.colors()`)

| token | light | dark | use |
|---|---|---|---|
| `--brand` | #013927 | #013927 | header band, primary buttons, mower body |
| `--cream` | #fff8c6 | #fff8c6 | text on brand, highlight fills |
| `--lime` | #d7ed87 | #d7ed87 | accent: active tab, LiDAR hits, "confirmed" |
| `--danger` | #c84b31 | #e0674c | red zones, STOP, outliers |
| `--bg` | #fbfaf1 | #0b1a13 | page background |
| `--surface` | #ffffff | #12261c | cards, panel |
| `--ink` | #10231a | #eef3e6 | body text |
| `--muted` | #5b6b61 | #9db0a3 | secondary text |
| `--line` | #d9dccb | #24392e | borders |
| `--warn` | #c98a12 | #e3b04b | watch zone, "uncertain" |
| `--lidar` | #5aa83a | #9fd36a | LiDAR rays |
| `--depth` | #2f7fd1 | #5aa2ec | depth camera FOV/rays |
| `--front` | #138a8a | #36b8b8 | front camera FOV |
| `--uwb` | #7a55c7 | #a487e6 | UWB anchors, range circles |
| `--ghost` | #8d978f | #7d8a81 | odometry belief / ghost mower |
| `--grass` | #5f8b3a | #3d5f27 | uncut grass (3D ground, 2D field) |
| `--mowed` | #8fb85a | #5d823a | mowed swath |
| `--trunk` | #6b4a2f | #8a6545 | trunks |
| `--canopy` | #2f6b3a | #2a5a32 | canopy |

- Lime on light backgrounds is never used for text; use it as fill with `--brand` text.
- 3D scene background: light `#e9efd9` (pale sky-meadow), dark `#0b1a13`; fog matches.

### Type
- Google Fonts **Noto Sans Thai** (400, 600, 700) via `https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;600;700&display=swap`. Chosen for UI legibility of Thai + Latin + digits in one family (Sarabun is more formal/document-like).
- Sizes: h1 28–36 px (clamp), h2 22 px, body/caption 17 px (line-height 1.6), small 14 px, minimum 13 px. Canvas text ≥ 13 px CSS.
- Labels in 3D (CSS2D) 13–14 px, pill background `--surface` at 90% with `--line` border.

### Light / dark
- `:root{color-scheme: light dark}` + `light-dark()` tokens; also honor `:root[data-theme=light|dark]` (the artifact viewer sets it). **No theme toggle button.**
- App dispatches `window` event `themechange` when theme changes (matchMedia + MutationObserver on `data-theme`); world and clips re-read colors.

### Motion
- `prefers-reduced-motion: reduce` → clips do not autoplay, camera tweens are instant, auto-orbit off. Timelines still playable by the user.

### Icons
- Inline SVG only (play, pause, replay, camera-reset, tag). No emoji anywhere.

---

## 4. Sub-parts and cases

Conventions for every case below:
- **Cam** = initial `world.setView({pos, target})` (meters, default map). "follow" = `world.follow(mower, {offset})` with offset in mower-yaw frame (+x forward, −z left).
- **Timeline** times are case-local seconds `t`. `duration: null` = interactive (no timeline).
- **Caption** = final Thai text, copy verbatim.
- **HUD** strings in quotes are final Thai; `{}` are computed values.
- Numbers shown to users that are not from the hardware docs carry "(ตัวอย่าง)" where marked.

---

### PART 1 — ทำแผนที่

#### p1-1 ขับรีโมทสแกนสวน

**p1-1-a · ขับรอบสวน** — duration 24 s
- Cam: pos (26, 34, 58), target (26, 0, 18).
- Scene: orchard (canopy opacity 0.85), props (post/bucket/pipe), mower at CP heading 0, LiDAR scan fan on (90 drawn rays), detection markers hidden at start.
- Timeline: 0–1 HUD shows "โหมด: ขับด้วยรีโมท". 1–22 mower follows `scanRoute(map)` at constant speed; each detection's marker (lime ground disc + small label `R#-T#` only for trees) appears the first time it gets ≥ 3 LiDAR hits within 12 m (precompute `foundAt` per detection by simulating the route at 0.25 s steps in `setCase`). 22–24 mower parked at CP, banner "สแกนเสร็จ".
- HUD: "เจอวัตถุแล้ว {n} จุด", "เร่งภาพ ×{k}" (k = route length / 21 s / 1.0 m/s, rounded).
- Caption: **คนถือรีโมทขับรถตาสวนไปตามทุกช่องระหว่างแถว LiDAR บนเสาสแกนรอบตัวตลอดทาง จุดที่สะท้อนจากลำต้นถูกเก็บเป็นแผนที่ ทำครั้งเดียวต่อสวน และทำใหม่เมื่อผังสวนเปลี่ยน**
- Clip: none.

**p1-1-b · LiDAR หาลำต้นยังไง** — duration 14 s
- Cam: pos (−2, 8, 20), target (8, 0.5, 12).
- Scene: mower in the west headland at (3, 14) heading 0, i.e. looking straight along row R2. LiDAR 720 rays (0.5°), range 15 m, draw every 4th ray; hit points lime; trunk circles fitted (lime ring + center cross) for trunks with ≥ 3 hits. `R2-T2` (14, 14) is exactly behind `R2-T1` (6, 14) → grey label "ยังไม่เห็น (ถูกบัง)".
- Timeline: 0–2 rays only. 2–6 hit points + fitted circles appear. 6–11 mower drives polyline (3, 14) → (4, 11) → (7, 10) → (12, 10) into lane L1; hidden trunks become visible when hits ≥ 3 → label switches to "เห็นแล้ว" (lime). 11–14 hold.
- Caption: **LiDAR ยิงเลเซอร์รอบตัวที่ความสูงราว 50 ซม. ลำต้นสะท้อนกลับเป็นจุดเรียงเป็นส่วนโค้ง ระบบหาวงกลมที่เข้ากับจุดเพื่อหาจุดกลางลำต้น ต้นที่ถูกต้นอื่นบังจะยังไม่เห็น ต้องรอรถขยับไปเห็นจากมุมอื่น**
- Clip: `lidar-arc` (12 s) — storyboard:
  - 0–2: top view, mower (center), 3 trunks; rays fan out (every 3°) as thin lines.
  - 2–5: hits appear as dots on the near side of each trunk (arc shape); a small grass tuft gives 2 scattered dots.
  - 5–7: fitted circle drawn on each valid arc with center "+"; grass tuft dots turn grey with text "กลุ่มเล็ก ไม่เป็นวง → ทิ้ง".
  - 7–10: a fourth trunk hidden behind trunk 2 shown dashed grey "ถูกบัง"; mower slides right 3 m, new rays reveal it; dashed → solid lime.
  - 10–12: text "ต้องเห็นจากหลายมุม และมีจุดพอ จึงหาลำต้นได้".

**p1-1-c · ปิดวงที่จุดเริ่ม** — duration 14 s
- Cam: pos (26, 50, 30), target (26, 0, 18).
- Scene: true scan route (brand-green ribbon) and "route by wheel count" (ghost dashed ribbon) that drifts progressively (rotate 0.6° + scale 1.01 about CP, applied proportional to distance, ends 0.8 m from CP). Detection markers ride on the ghost route (their positions offset by the same drift).
- Timeline: 0–6 ghost route draws with a ghost mower. 6–8 ghost mower arrives "home" but 0.8 m off; red arrow + label "คลาดสะสม 0.8 ม. (ตัวอย่าง)". 8–12 correction: ghost route and markers morph onto the true route (each point corrected by drift × its fraction of route length). 12–14 banner "แผนที่หลังแก้".
- Caption: **ระหว่างขับ ระยะที่นับจากล้อคลาดสะสมทีละนิด เมื่อขับกลับมาที่จุดเริ่ม ระบบรู้ว่าตำแหน่งจริงคือจุดเดิม จึงเกลี่ยค่าคลาดกลับไปแก้ทั้งเส้นทาง แผนที่ต้นไม้จึงตรงขึ้น**
- Clip: `loop-closure` (12 s): 2D top: 0–5 true loop (green) and drifting estimate (grey dashed) drawn together; 5–7 gap at CP with arrow "คลาด"; 7–11 estimate bends back, small arrows on intermediate points proportional to distance ("แก้มากขึ้นตามระยะที่วิ่ง"); 11–12 caption text "ปิดวง = กลับจุดที่รู้ตำแหน่งแน่นอน".

#### p1-2 ยืนยันต้นไม้ในแอป

**p1-2-a · เชื่อมต่อแอป** — duration 10 s (loop)
- Cam: follow-free close shot: pos (−2.2, 1.8, 2.6), target (0, 0.5, 0) (mower at CP).
- Scene: mower; `controlBox` highlighted lime; Wi-Fi waves (`fx.makeWifiWaves`) emanating from the box, 1.5 s period; label on box "ESP32 ปล่อย Wi-Fi".
- Caption: **ESP32 บนรถปล่อย Wi-Fi ของตัวเอง ไม่ต้องใช้อินเทอร์เน็ต ใช้มือถือหรือโน้ตบุ๊กเชื่อมต่อ Wi-Fi ชื่อ TaSuan-Setup แล้วเปิดหน้าเว็บ 192.168.4.1 ก็เข้าแอปตั้งค่าได้ทันที**
- Clip: `wifi-connect` (10 s), phone frame drawn on canvas:
  - 0–2: phone "การตั้งค่า Wi-Fi" list: `บ้าน-5G`, `TaSuan-Setup` (bold), `สวน-ข้างบ้าน`.
  - 2–3: tap ripple on TaSuan-Setup → "กำลังเชื่อมต่อ…" → 3–4 "เชื่อมต่อแล้ว (ไม่มีอินเทอร์เน็ต)".
  - 4–6: browser bar types `192.168.4.1`.
  - 6–10: app home "ตาสวน · ตั้งค่า" with 4 menu rows: "ตรวจต้นไม้", "เขตแดง", "ระยะปลูก", "ดูแผนที่". Small laptop silhouette appears at 8 s with same page, text "เปิดจากโน้ตบุ๊กก็ได้".

**p1-2-b · แตะเลือก ต้นไม้ / ไม่ใช่ต้นไม้** — interactive (`duration: null`)
- Cam: pos (26, 40, 40), target (26, 0, 18). Canopy opacity 0.35. Detection markers visible: green disc = tree, grey disc + X = not tree, amber disc + "?" = auto-labelled not tree with low confidence and not yet reviewed.
- Panel: **app mock** (HTML/SVG phone frame, see §5) tab "ตรวจต้นไม้": top-view SVG of detections; tap a circle toggles tree ↔ not tree (sets `userIsTree`). Counters "ต้นไม้ {a} · ไม่ใช่ต้นไม้ {b} · รอตรวจ {c}". Button "คืนค่าเริ่มต้น". Selecting an item shows detail row: "{id} · ความมั่นใจ {p}% · {kindThai}".
- 3D sync: on tap, marker state updates; `world.setView` glides (0.8 s) to look at that detection from pos (x−4, 6, z+6); label above it shows "ต้นไม้" / "ไม่ใช่ต้นไม้". Clicking a marker in 3D (raycast) also toggles (nice-to-have).
- Tree rings in 3D follow confirmed trees (marking a real tree "not tree" removes its ring; marking the post "tree" adds a ring) — this demonstrates the consequence.
- Caption: **ทุกจุดที่ LiDAR เจอขึ้นเป็นวงในแอป แตะที่วงเพื่อสลับว่าเป็นต้นไม้จริงหรือไม่ ของที่ไม่ใช่ต้นไม้จะไม่ถูกใช้เป็นจุดอ้างอิงตอนวิ่ง ลองแตะในแผงด้านข้างได้เลย**

**p1-2-c · ทำไมต้องให้คนตรวจ** — duration 16 s
- Cam: tour, one `setView` per 4 s segment (pos = object + (−3, 3.5, 4.5), target = object + (0, 0.6, 0)).
- Timeline: 0–4 post (18, 6) label "เสาไม้: กลมคล้ายลำต้น". 4–8 bucket label "ถังน้ำ: ทรงกระบอก". 8–12 pipe label "ท่อปั๊มน้ำ: ตั้งตรงเหมือนต้นเล็ก". 12–16 `R3-T5` with tall grass tuft around trunk, label "ต้นจริง แต่หญ้าบัง ความมั่นใจ 42%".
- HUD: "LiDAR เห็นรูปทรง ไม่รู้ว่าเป็นอะไร".
- Caption: **LiDAR เห็นแค่รูปทรง เสาไม้ ถังน้ำ หรือท่อ อาจดูเหมือนลำต้น ส่วนต้นจริงที่หญ้าบังอาจถูกเดาว่าไม่ใช่ต้น การตรวจจับจึงไม่มีทางถูก 100% คนในสวนต้องเป็นคนยืนยันครั้งสุดท้าย**
- Clip: none.

#### p1-3 กำหนดเขตห้ามเข้า

**p1-3-a · วงรอบโคนต้น** — interactive
- Cam: pos (20, 14, 24), target (22, 0, 14).
- Scene: rings around confirmed trees (red line + 12% red fill); on tree `R2-T3` (22, 14) a dimension line from trunk center to ring edge with label "{r} ม.".
- Panel: app mock tab "เขตแดง" with slider "รัศมีวงรอบต้น" 0.5 → min(3.0, S/2 − 0.6) step 0.1, default 1.5; value text "{r} ม."; button "ค่าเริ่มต้น 1.5 ม.". Changes call `store.setRingRadius` → rings update live.
- Caption: **ทุกต้นมีวงห้ามเข้ารัศมี 1.5 เมตรจากกลางลำต้นเป็นค่าเริ่มต้น กันใบมีดโดนโคนและรากตื้นของทุเรียน ปรับรัศมีได้ในแอป วงจะเปลี่ยนตามทันที**

**p1-3-b · วาดบ่อน้ำ คูน้ำ หลุม** — interactive
- Cam: pos (26, 45, 36), target (26, 0, 18).
- Panel: app mock tab "เขตแดง" (draw mode): tool buttons "บ่อน้ำ" (circle r 1.2), "หลุม" (circle r 0.6), "คูน้ำ" (rect 10 × 1.5, horizontal), "ลบ"; button "คืนค่าเริ่มต้น". Tap map with a tool → place zone (snap center to 0.5 m). Tap existing zone in "ลบ" mode → remove. If a zone would cover CP or a UWB anchor (within 1.5 m), refuse with inline message "วางทับจุดเริ่มหรือบีคอนไม่ได้".
- 3D: zones rebuild live: pond = blue water disc + red outline; hole = dark recessed disc; ditch = dark trench box; all with translucent red overlay and red dashed outline; label with Thai type name.
- Caption: **เลือกชนิดเขต แล้วแตะบนแผนที่เพื่อวาง เขตสีแดงคือที่ที่รถห้ามเข้าและห้ามเข้าใกล้ แตะปุ่มลบแล้วแตะเขตเดิมเพื่อเอาออก**

**p1-3-c · เว้นระยะเผื่อตัวรถ** — duration 12 s
- Cam: pos (10, 5, 17), target (14, 0, 11).
- Scene: tree `R1-T2` (14, 6); ring 1.5 (red solid), inflated ring 1.83 (amber dashed) with label "ขยายอีกครึ่งตัวรถ 0.33 ม."; mower drives +x along z = 6 + 1.83 = 7.83 (the lane-band edge) from x = 8 to x = 20.
- Timeline: 0–3 show rings; 3–10 drive; when the mower passes the tree, its body outline (2D footprint drawn on ground, lime) touches the red ring edge but never crosses; 10–12 label "ขอบรถไม่ล้ำเขต".
- Caption: **เส้นทางคิดจากจุดกลางรถ แต่ตัวรถกว้างราว 65 ซม. ระบบจึงขยายทุกเขตออกอีกครึ่งตัวรถก่อนวางเส้นทาง ขอบรถจึงไม่ล้ำเข้าเขตแดง**
- Clip: `inflation` (10 s): 0–3 red circle zone + centerline path grazing it; mower footprint overlaps zone → overlap area flashes red "ผิด: ตัวรถล้ำเขต"; 3–6 zone grows by half-width (amber dashed) "ขยายเขต = ครึ่งความกว้างรถ"; 6–9 path re-routed along amber edge; footprint now only touches red; text "ถูก: ขอบรถพอดีเขต"; 9–10 hold.

#### p1-4 กรอกระยะปลูก

**p1-4-a · กรอกระยะเฉลี่ย** — interactive
- Cam: pos (26, 48, 44), target (26, 0, 18) (re-centered on field center after spacing change).
- Scene: grid lines through tree rows/cols (thin `--lime` lines on ground), dimension arrow between `R1-T1` and `R1-T2` labelled "{S} ม.".
- Panel: app mock tab "ระยะปลูก": number stepper (− / value / +) 6.0–12.0 step 0.5, default 8.0, unit "เมตร"; read-only line "ผังตัวอย่าง 4 แถว × 6 ต้น". Change → `store.setSpacing` → orchard regenerated; zones and anchors keep their rules (zones scale with grid, anchors fixed).
- Caption: **กรอกระยะห่างระหว่างต้นโดยเฉลี่ยของสวน เช่น 8 เมตร ระบบใช้ค่านี้วาดตารางแถวและช่วยบอกว่าแต่ละต้นอยู่แถวไหนลำดับที่เท่าไร ในหน้านี้เปลี่ยนค่าแล้วสวนตัวอย่างจะปรับตาม**

**p1-4-b · จัดจุดเข้าตาราง** — duration 12 s
- Cam: `world.setTopView(field)`; canopy hidden (opacity 0).
- Timeline: 0–2 measured detection dots (amber). 2–4 grid lines draw in. 4–8 each dot gets a thin line to its nearest grid node and its label `R#-T#` (dots do **not** move). 8–10 off-grid detections (post, bucket, pipe) labelled "ไม่อยู่ในตาราง"; grid node with no confirmed tree (by default `R3-T5`) flashes amber "ต้นหาย? ตรวจในแอป". 10–12 hold.
- Caption: **ตำแหน่งที่สแกนได้คลาดเล็กน้อย ระบบจับแต่ละจุดเข้าช่องตารางที่ใกล้ที่สุดเพื่อตั้งชื่อแถวและลำดับ เช่น R2-T3 ช่องที่ไม่มีต้นยืนยันจะขึ้นว่าต้นหาย ให้คนตรวจอีกครั้ง**
- Clip: `snap-grid` (10 s): zoom on 2 × 3 grid cells: 0–2 noisy dots; 2–4 grid; 4–7 nearest-node lines with residual text "คลาด 0.12 ม." on one dot; 7–9 an off-grid dot (post) between nodes: "ห่างจากช่องเกินเกณฑ์ → ไม่ใช่ต้นในผัง?"; 9–10 empty node "ต้นหาย?".

#### p1-5 แผนที่สุดท้าย

**p1-5-a · มุมบน** — duration 10 s (build-up, then holds; user can orbit)
- Cam: `setTopView(field + 4 m margin incl. anchors)`.
- Timeline (layers fade in): 0–2 field outline + grid; 2–4 confirmed trees (canopy opacity 0.3); 4–6 tree rings; 6–8 red zones; 8–10 CP marker + 3 UWB anchors + lane bands (lime 15% fill).
- Panel: clip `final-map` + HTML legend + summary list:
  - "ต้นไม้ที่ยืนยัน {n} ต้น", "เขตแดง {z} จุด", "วงรอบต้น {r} ม.", "ระยะปลูก {S} ม.", "พื้นที่ที่รถตัดได้ประมาณ {A} ตร.ม." (A = Σ lane band width × free length − zone areas; label as approximate).
- Caption: **นี่คือแผนที่หลังตั้งค่าครบ มีต้นไม้ที่ยืนยันแล้ว วงห้ามรอบต้น เขตแดง จุดเริ่ม และบีคอน UWB 3 ต้น รถใช้แผนที่นี้วางเส้นทางตัดหญ้าทุกครั้งที่ออกงาน**
- Clip: `final-map` (10 s): 2D crisp top-view of current store map with the same layer build-up order; legend drawn in HTML (not canvas). Must reflect user edits from p1-2/3/4.

**p1-5-b · มุม 3 มิติ** — duration 20 s (loop)
- Cam: `world.autoOrbit({center:(26,0,18), radius:46, height:24, period:20})`; any user drag stops auto-orbit until replay.
- Scene: same layers all visible, canopy opacity 0.9.
- Panel: HTML legend only (shared legend component from p1-5).
- Caption: **มุมเดียวกันในแบบ 3 มิติ ลากเพื่อหมุนดูรอบสวนได้ ช่องระหว่างแถวคือพื้นที่ที่รถจะตัด ส่วนโคนต้นและเขตแดงจะถูกเว้นไว้**

---

### PART 2 — อัลกอริทึมการวิ่ง

#### p2-1 จุดเริ่มด้วยบีคอน UWB

**p2-1-a · หาตำแหน่งจาก 3 บีคอน** — duration 12 s
- Cam: pos (−9, 11, 13), target (0, 0.5, 0).
- Scene: mower at CP, `uwbTag` highlighted; anchors A1–A3 (posts with violet tops, labels "A1" "A2" "A3").
- Timeline: 0–1 anchors pulse. 1–4 A1 ground circle grows to r1 = 4.24, label "4.2 ม."; 4–7 A2 r2 = 5.0 ("5.0 ม."); 7–10 A3 r3 = 5.0. After A2: two intersection points marked; after A3: single point at CP pulses lime. 10–12 banner "ยืนยันจุดเริ่มแล้ว", HUD "ตำแหน่ง (0.00, 0.00)".
- Caption: **เสาบีคอน UWB 3 ต้นปักรอบจุดจอด ตัวรถวัดระยะถึงแต่ละต้นจากเวลาที่คลื่นวิทยุเดินทาง ระยะจากบีคอนหนึ่งต้นคือวงกลมหนึ่งวง สามวงตัดกันที่จุดเดียวคือตำแหน่งรถ**
- Clip: `trilateration` variant `ok` (12 s): 0–3 one circle "บีคอน 1 ต้น: อยู่ที่ไหนก็ได้บนวง"; 3–6 second circle, two dots "2 ต้น: เหลือ 2 จุด"; 6–9 third circle, one dot "3 ต้น: เหลือจุดเดียว"; 9–12 dot pulses + coordinates.

**p2-1-b · บีคอนถูกบัง** — duration 12 s
- Cam: same as p2-1-a.
- Scene: a parked wheelbarrow-like box (0.8 × 0.6 × 0.7 m) between A2 and the mower at (2, −1.5). A2's signal path drawn bent around it (dashed violet).
- Timeline: 0–6 rings as in (a) but r2 measured = 5.6 (too long). 6–9 the three circles leave a small gap triangle (red fill) instead of a point; HUD "ระยะไม่สอดคล้องกัน {res} ม. เกินเกณฑ์". 9–12 banner (danger) "ไม่ออกตัว · แจ้งคน".
- Caption: **ถ้ามีของบังระหว่างรถกับบีคอน คลื่นต้องอ้อม ระยะที่วัดได้จะยาวกว่าจริง วงกลมจึงไม่ตัดกันที่จุดเดียว รถจะไม่ออกตัวและแจ้งคนให้มาตรวจ**
- Clip: `trilateration` variant `nlos` (12 s): same sequence; at 6 s circle 2 is drawn too large with label "ของบัง: วัดได้ยาวเกิน"; residual triangle highlighted; text "ไม่ตรงกัน → ไม่เชื่อ".

**p2-1-c · ปักบีคอนเรียงเส้นตรง** — duration 12 s
- Cam: pos (0, 14, 12), target (0, 0, −2).
- Scene: anchors temporarily at (−4, −3), (0, −3), (4, −3) (original positions as faded ghosts).
- Timeline: 0–7 three rings drawn; they intersect at two points: CP (0, 0) and mirror (0, −6); both marked amber "?"; HUD "มี 2 คำตอบ แยกไม่ออก". 7–10 anchors animate back to triangle positions, rings recompute live. 10–12 single lime point "ล้อมเป็นสามเหลี่ยม = จุดเดียว".
- Caption: **ถ้าปักบีคอนเรียงเป็นแนวเดียวกัน วงกลมจะตัดกันได้สองจุดซ้ายขวาที่ดูถูกพอๆ กัน ระบบแยกไม่ออกว่ารถอยู่ฝั่งไหน จึงต้องปักให้ล้อมจุดจอดเป็นสามเหลี่ยม**
- Clip: `trilateration` variant `collinear` (12 s): mirror ambiguity shown with dashed symmetry line; then third anchor moves off the line, ambiguity resolves.

#### p2-2 เส้นทางตัดแบบฟันปลา

**p2-2-a · ออกจากจุดเริ่ม** — duration 12 s
- Cam: follow mower, offset (−5, 3.5, −3) (behind, left, above).
- Scene: planned path (`planCoverage`) drawn as thin lime ribbon (width 0.12); entry path highlighted brand-green.
- Timeline: 0–2 banner "UWB ยืนยันแล้ว". 2–6 mower drives entry path CP → first pass start. 6–8 mower rotates in place to heading 0, HUD "จัดทิศให้ตรงเส้น". 8–12 first pass begins; blade spin visual on; swath trail (mowed colour) starts behind.
- Caption: **เมื่อ UWB ยืนยันตำแหน่งแล้ว รถออกจากจุดเริ่มไปยังต้นเส้นทางแรก จัดตัวให้ตรงกับเส้นก่อน แล้วจึงเริ่มตัดไปตามแถว**
- Clip: none.

**p2-2-b · ตัดแบบฟันปลา** — duration 30 s
- Cam: pos (26, 42, 50), target (26, 0, 18).
- Scene: full planned path faint; mower follows `mow` path from start to end over 30 s; swath trail width = demo step (1.0 m) grows behind; rings and zones visible.
- HUD: "ระยะที่ตัดแล้ว {d} / {L} ม.", "รอบที่ {i} / {N}", "เร่งภาพ ×{k}".
- Caption: **โปรแกรมวางเส้นทางจากแผนที่ วิ่งตรงตามแนวแถว สุดทางแล้วกลับตัวขยับทีละช่วงใบมีดเหมือนไถนาไปกลับ แต่ละรอบเหลื่อมกันเล็กน้อยไม่ให้เหลือหญ้าเป็นแถบ ภาพนี้วาดเส้นห่างกว่าจริงเพื่อให้ดูง่าย**
- Clip: `boustrophedon` variant `basic` (14 s): one lane between two tree rows, zoomed. 0–3 lane + rings; 3–10 passes draw one by one, alternating direction, swath bands (40 cm) overlapping; callout "ใบมีด 16 นิ้ว ≈ 40 ซม. · เหลื่อม ≈ 5 ซม. · ขยับ ≈ 35 ซม."; 10–14 text "ระยะแต่ละรอบวัดจากแถวต้นไม้ ไม่ใช่จากรอบก่อน ความคลาดจึงไม่ทบ".

**p2-2-c · หลบเขตแดง** — duration 16 s
- Cam: pos (30, 12, 27), target (30, 0, 18).
- Scene: pond (30, 18) with inflated outline (amber dashed); path detour segments (`kind:'detour'`) drawn bright lime, others faint. Mower runs the portion of the `mow` path that starts 6 m before the first detour of band L2 and covers ~3 passes (slow, real-ish speed ×3).
- Caption: **เมื่อเส้นทางไปเจอเขตแดง เช่นบ่อน้ำ โปรแกรมแบ่งเส้นเป็นช่วงแล้วอ้อมรอบเขต โดยเว้นระยะเผื่อตัวรถไว้ วงรอบโคนต้นก็ถูกเว้นแบบเดียวกัน**
- Clip: `boustrophedon` variant `detour` (10 s): circle obstacle in a lane; passes split into two intervals; detour arcs drawn on the side nearer the pass; text "อ้อมตามขอบเขตที่ขยายแล้ว".

#### p2-3 รู้ได้ยังไงว่าถึงจุดจริง

Shared scene: mower in lane L1 (z = 10) heading +x; row R1 (z = 6) is on the mower's **left**; depth camera faces left (−z) with a blue FOV cone (~60° horizontal, illustrative); front camera FOV hidden. Expected lateral distance lane center → trunk center = S/2 = 4.0 m.

**p2-3-a · ปกติ: ต้นไม้ยืนยันตำแหน่ง** — duration 14 s
- Cam: follow, offset (−2, 3.5, 6) (behind-right, so the left row is in view beyond the mower).
- Timeline: mower drives x 8 → 26 at constant speed. Each time a row-R1 tree is abeam (|dx| < 0.1): blue line cam → trunk with label "4.0 ม. ตรงแผนที่", tree ring flashes lime, HUD "ยืนยันที่ {treeId}". HUD bar "ค่าคลาดสะสม {e} ม." grows linearly between trees (0 → 0.25 (ตัวอย่าง)) and drops to 0.03 at each confirmation.
- Caption: **กล้องวัดความลึกติดหันซ้ายตั้งฉากกับทิศรถ เมื่อรถผ่านต้นที่แผนที่บอกว่าควรอยู่ตรงนี้ ต้นนั้นต้องอยู่กลางภาพพอดีและระยะตรงกับแผนที่ ระบบจึงรีเซ็ตค่าคลาดที่สะสมมาจากจุดเริ่ม**
- Clip: `error-sawtooth` (14 s): x-axis "ระยะที่วิ่ง (ม.)", y-axis "ค่าคลาด (ม.)"; dashed grey line rising "ถ้าไม่มีต้นไม้ช่วย"; solid green sawtooth resetting at every 8 m tree "รีเซ็ตเมื่อยืนยันกับต้นไม้"; tree icons on the x-axis.

**p2-3-b · พื้นลื่น ล้อหมุนฟรี** — duration 16 s
- Cam: follow, offset (−2, 3.5, 6).
- Scene: muddy patch (glossy brown decal) x ∈ [10, 16] in lane L1; ghost mower (odometry belief, translucent grey) plus real mower.
- Timeline: 0–3 both move together from x = 8. 3–8 inside mud: real speed 0.6×, ghost 1.0×; drive wheels spin faster with mud particles. 8: ghost reaches x = 22 (abeam `R1-T3` by odometry); HUD "ล้อบอก: ถึง R1-T3 แล้ว". Depth camera line to `R1-T3` is angled forward; label "ต้นยังอยู่หน้ากล้อง {dx} ม.". 8–10 ghost snaps back to real (red arrow "แก้ตำแหน่ง −{dx} ม."). 10–14 real mower continues until `R1-T3` is centered → banner "ยืนยันแล้ว". 14–16 hold.
- Caption: **บนพื้นลื่น ล้อหมุนมากกว่าที่รถเคลื่อนจริง ตัวนับรอบล้อจึงบอกว่าถึงแล้ว แต่กล้องยังเห็นต้นอยู่ด้านหน้า ระบบเชื่อต้นไม้ที่จับคู่กับแผนที่ได้ จึงแก้ตำแหน่งถอยกลับ แล้ววิ่งต่อจนต้นอยู่กลางภาพ**
- Clip: `landmark-check` variant `slip` (12 s): top view: real mower, ghost mower, tree, camera cone to the left; inset strip "ภาพจากกล้องซ้าย" showing the trunk right of the image center line ("ขวาของภาพ = หน้ารถ"); 0–4 drift grows; 4–7 mismatch measured: "แผนที่: ต้นควรอยู่กลางภาพ · กล้อง: ต้นอยู่หน้า 1.6 ม."; 7–9 correction arrow; 9–12 mower advances, trunk slides to center, "ถึงจริง". Note text at bottom: "ต้องรู้ก่อนว่าต้นนี้คือต้นไหนในแผนที่ จึงใช้ยืนยันได้".

**p2-3-c · ตกหลุม ถึงช้ากว่าที่คาด** — duration 16 s
- Cam: follow, offset (−2, 3.5, 6).
- Scene: small hole decal at (16, 10.4) under the right drive wheel's path.
- Timeline: 0–4 normal. 4–7 right wheel drops (mower roll −6°, pitch 3°), stalls; wheels keep spinning; HUD timer "คาดว่าจะถึง R1-T3 ใน {s} วิ" counts down to 0 and turns amber "เลยเวลาแล้ว · ยังไม่ยืนยัน". 7–9 mower climbs out. 9–14 continues; at `R1-T3` abeam: banner "ถึงจริง (ช้ากว่าคาด 3.2 วิ)". HUD line throughout: "เกณฑ์: เกิน 115% ของระยะแล้วไม่เจอต้น = หยุด (ตัวอย่าง)".
- Caption: **ล้อตกหลุมหรือติดหญ้าหนา รถจึงถึงช้ากว่าที่คาดจากเวลาและคำสั่งความเร็ว ระบบไม่เดาจากเวลา แต่รอจน LiDAR และกล้องเห็นต้นที่ควรเจอตรงตำแหน่ง ถ้าวิ่งเกินระยะที่กำหนดแล้วยังไม่เจอ จะหยุดและแจ้งคน**
- Clip: `landmark-check` variant `hole` (12 s): two horizontal timelines "คาดการณ์" vs "จริง", the real one has a flat stall segment; tree marker on both; text "ยืนยันด้วยต้นไม้ ไม่ใช่ด้วยเวลา"; acceptance window bar 90–115% of expected distance drawn under the track.

#### p2-4 แดดแรงรบกวน LiDAR

Shared scene: mower in lane L1 heading +x, low sun on the mower's **right-front** (+z side, ~10° elevation) so the left-facing depth camera has the sun behind it. Sun = emissive disc sprite far away + 3 translucent light-shaft quads aimed at the LiDAR; `world.sunLight` moved to that direction (restore on unmount).

**p2-4-a · แดดส่อง LiDAR** — duration 12 s
- Cam: follow, offset (−4, 3, 5).
- Timeline: 0–3 clean LiDAR scan (lime). 3–12 glare on: points toward the sun sector (±40°) jitter strongly and drop out (red), the rest of the scan gets mild jitter (amber); HUD "LiDAR: ค่ากระโดด/หาย {pct}%".
- Caption: **แดดช่วงเช้าและเย็นที่ส่องเข้าตัวรับของ LiDAR ทำให้ค่าระยะกระโดดหรือหายไปเป็นช่วง โดยเฉพาะฝั่งที่หันเข้าหาแดด จุดสีแดงคือค่าที่เชื่อไม่ได้**
- Clip: none.

**p2-4-b · ใช้กล้องวัดระยะแทน** — duration 14 s
- Cam: follow, offset (−2, 3.5, 6).
- Timeline: glare on from 0. Depth camera line to nearest left trunk, stable blue label "กล้อง {d} ม."; LiDAR label to same trunk flickers "LiDAR {d'} ม."; HUD weight bars "น้ำหนัก LiDAR {w1}% · กล้อง {w2}%" sliding from 60/40 to 15/85 at t = 4 when difference exceeds threshold; tree confirmations continue using camera distance.
- Caption: **กล้องวัดความลึกที่หันซ้ายวัดระยะถึงลำต้นเดียวกันได้ เมื่อค่าจากสองเซนเซอร์ต่างกันเกินเกณฑ์ ระบบลดความเชื่อถือ LiDAR ช่วงที่โดนแดด แล้วใช้ระยะจากกล้องแทนชั่วคราว**
- Clip: `glare-crosscheck` variant `camera` (14 s): time-series plot; grey "ระยะจริง", lime "LiDAR" noisy after 4 s, blue "กล้อง" stable; shaded band "ต่างกันเกินเกณฑ์"; bottom strip shows which source is used ("ใช้ LiDAR" → "ใช้กล้อง").

**p2-4-c · เชื่อไม่ได้ทั้งคู่** — duration 12 s
- Cam: follow, offset (−4, 3, 5).
- Scene: sun moves to the left (−z) side by t = 3, flare sprite on the depth camera.
- Timeline: 3–6 both labels flicker; HUD "ทั้งคู่เชื่อไม่ได้ → ชะลอ". 6–10 speed bar drops to 30%; counter "วิ่งโดยไม่มีจุดอ้างอิง {d} / 3.0 ม. (ตัวอย่าง)". 10 limit reached → stop, banner (warn) "หยุดรอ".
- Caption: **ถ้าแดดเข้ากล้องด้วย ค่าจากทั้งสองตัวเชื่อไม่ได้ รถชะลอและวิ่งต่อด้วยระยะจากล้อและ IMU ได้แค่ช่วงสั้น ถ้าเกินระยะที่กำหนดแล้วยังไม่เห็นต้นไม้ชัด รถจะหยุดรอ**
- Clip: `glare-crosscheck` variant `both` (12 s): both lines noisy from 3 s; source strip "ใช้กล้อง" → "ใช้ล้อ + IMU (ช่วงสั้น)" → "หยุด" with distance budget bar.

#### p2-5 กล้องหน้า: สิ่งมีชีวิตและสิ่งกีดขวาง

Shared scene: mower in lane L2 (z = 18) heading +x from x = 8 (pond is far ahead at x = 30; cases end before it). Front camera FOV (teal frustum, ~60° illustrative). Ground zones attached to the mower: **risk zone** red rect from bumper forward 3 m, width 0.65 + 2 × 0.5 = 1.65 m; **watch zone** amber rect forward 6 m, width 4 m. Detection frames = CSS2D bracket labels "{class} {conf}". Cam: follow, offset (−6, 3.2, 0), look-ahead 6.

**p2-5-a · คนเดินเข้ามา** — 14 s
- Timeline: 0–3 drive. 3–6 person (1.7 m capsule figure) walks from the left row toward the path. 5 enters watch zone → HUD "สิ่งมีชีวิตในเขตเฝ้าระวัง → ชะลอ". 6 enters risk zone → stop; blade spin visual stops; banner (danger) "หยุด · ดับเครื่องใบมีด". 6–14 person walks away; mower stays stopped; HUD "รอคนตรวจและสั่งเริ่มใหม่".
- Caption: **กล้องหน้าจับได้ว่ามีคนเข้ามาในเขตเสี่ยงหน้ารถ รถหยุดทันทีและดับเครื่องใบมีด แม้คนเดินออกไปแล้ว รถก็ไม่ออกตัวเอง ต้องให้คนตรวจแล้วสั่งเริ่มใหม่**

**p2-5-b · สุนัขหรือแมว** — 14 s
- Timeline: 0–3 drive. 3–7 dog (low box body + head, 0.6 m) trots across from right to left. 4.5 enters risk zone → stop, banner "หยุด · สิ่งมีชีวิต". 7.5 dog leaves the risk zone; HUD countdown "พ้นเขตแล้ว รออีก {s} วิ (ตัวอย่าง 5 วิ)". 12.5–14 slow restart ("ออกตัวช้าๆ").
- Caption: **สุนัขหรือแมวเคลื่อนที่เร็วและเปลี่ยนทิศได้ทันที ถ้าเข้ามาในเขตเสี่ยงรถจะหยุด เมื่อสัตว์ออกไปพ้นเขตแล้วรอเพิ่มอีกครู่จึงค่อยออกตัวช้าๆ ถ้าสัตว์เข้ามาใกล้ตัวรถมาก ระบบจะดับเครื่องใบมีดด้วย**

**p2-5-c · ของขวางทาง** — 14 s
- Scene: bucket on the path at x = 16.
- Timeline: 0–3 drive; frame "ถัง (ไม่มีชีวิต)" appears at 6 m. 3–5 slow; local detour ribbon (lime) planned: offset 1.0 m to the right around the bucket. 5–11 follow detour and rejoin the pass. 11–14 continue; HUD "อ้อมแล้ว กลับเข้าเส้นเดิม".
- Caption: **ถังหรือกิ่งไม้บนเส้นทางเป็นของไม่มีชีวิต รถไม่ต้องหยุดนาน แต่ชะลอแล้ววางทางอ้อมโดยเว้นระยะ จากนั้นกลับเข้าเส้นเดิม ถ้าอ้อมไม่ได้จึงหยุดรอคน**

**p2-5-d · ต้นไม้ข้างทาง ไม่ต้องหยุด** — 14 s
- Timeline: mower drives x 8 → 24 with no stops; every tree inside the camera FOV gets a grey frame "ต้นไม้ · นอกเขตเสี่ยง"; risk zone stays green-outlined ("ทางโล่ง"). At 9–12 a dashed counterfactual banner (muted) "ถ้าหยุดทุกครั้งที่เห็นต้นไม้ รถจะไม่ได้วิ่งเลย".
- Caption: **ต้นทุเรียนสองข้างอยู่ในภาพตลอดเวลา แต่อยู่นอกเขตเสี่ยงที่รถกำลังจะวิ่งผ่าน รถจึงวิ่งต่อได้ ระบบหยุดเฉพาะเมื่อมีของอยู่บนทางหรือในเขตเสี่ยงเท่านั้น**

- Clip for all four cases: `risk-zone` with variant `person | animal | object | trees` (12 s each). Layout: left = top-view of mower + watch/risk zones + the object's track; right = two-row table:
  - Row 1 "รู้ว่าคืออะไร (Object Recognition)": shows the class label (คน / สุนัข / ถัง / ต้นไม้).
  - Row 2 "รู้ว่ามีของขวางไหม (Geometric Obstacle Detection)": "อยู่ในเขตเสี่ยง" / "นอกเขต".
  - Decision line (big): "หยุด" (person, animal) / "อ้อม" (object) / "วิ่งต่อ" (trees).
  - Footer (all variants): "ไม่มีระบบไหนจับได้ 100% จึงยังมีกันชน ปุ่มหยุดฉุกเฉิน และรีโมทเป็นชั้นป้องกันถัดไป".

#### p2-6 ชนแล้วหยุด ขยับออกข้าง

Shared scene: mower in lane L1 heading +x; bumper and its 4 limit switches visible; low stump (0.25 m) hidden inside a tall-grass tuft at x = 14, z = 10.

**p2-6-a · ชนแล้วขยับออกข้าง** — 14 s
- Cam: pos (13.5, 1.3, 12.5), target (13, 0.2, 10) (low side view).
- Timeline: 0–4 drive x 9 → 13.4. 4 contact: bumper pushed back 3 cm, switch glows red; banner (danger) "กันชนโดน → หยุดทันที". 5–7 reverse 0.4 m. 7–9 rotate 30° to the right (+z). 9–11 forward 1.0 m. 11–12.5 rotate back to heading 0 (now ~0.5 m to the side). 12.5–14 drive past the stump; red X marker placed at the stump with label "จดไว้ในแผนที่".
- Caption: **ถ้ามีของที่กล้องมองไม่เห็น เช่นตอไม้เตี้ยในหญ้า กันชนหน้าจะถูกดันจนสวิตช์ทำงาน รถหยุดทันที ถอยเล็กน้อย แล้วเลี้ยวขยับออกด้านข้างเพื่ออ้อมผ่าน และจดจุดนั้นไว้ในแผนที่**

**p2-6-b · ชนซ้ำ** — 14 s
- Same as (a) up to 12.5, but a second hidden obstacle (fallen branch, 1.2 m long) lies on the new line at x = 15.2; 13 second hit; banner (danger) "ชนซ้ำ 2 ครั้ง → หยุดรอคน"; alert icon blinks; mower stays stopped.
- Caption: **ถ้าอ้อมแล้วยังชนซ้ำ แปลว่าทางนั้นไปต่อไม่ได้ รถจะหยุดนิ่งและแจ้งคน แทนที่จะพยายามดันไปเอง**

**p2-6-c · สายขาดก็หยุด** — 10 s
- Cam: pos (1.6, 1.0, 1.4) relative to mower (close on bumper), mower stationary.
- Timeline: 0–3 wiring of the 4 switches highlighted (series loop, lime = closed circuit). 3 a cut appears on one wire (spark sprite). 3–5 loop turns red "วงจรเปิด". 5–10 banner "ESP32 เห็นเหมือนโดนชน → หยุด".
- Caption: **สวิตช์กันชนต่อแบบปกติปิดวงจรและต่ออนุกรมกัน ถ้าสายหลุดหรือขาด ESP32 จะเห็นเหมือนโดนชนแล้วหยุดรถทันที ความเสียหายของสายจึงจบที่การหยุดซึ่งปลอดภัยไว้ก่อน**

- Clip for all three: `bump-sequence` variant `hit | repeat | wire` (10 s): top: side-view sketch of bumper + spring + roller switch; middle: circuit (4 NC switches in series → ESP32 input, state "ปิด/เปิด"); bottom: action timeline chips "หยุด → ถอย → เลี้ยว → อ้อม → ไปต่อ" (hit), "... → ชนซ้ำ → หยุดรอคน" (repeat), "สายขาด → หยุด" (wire).

#### p2-7 4 เซนเซอร์ช่วยกันแก้ค่าคลาด

Shared scene: mower in lane L2 driving +x for 10 m (x 10 → 20) over 10 s then holding. Part highlights + labels on: `imu` "IMU", `encoderL/encoderR` "ตัวนับรอบล้อ", `driverBox` "กระแสมอเตอร์ (BTS7960)", `deadWheel` "ล้ออิสระ". A translucent violet "Visual SLAM" ghost mower drifts ahead/aside (up to 0.6 m) and is pulled back toward the fused estimate at t = 10–12. Cam: pos mower + (−3, 2.5, 3.5) target mower (follow).
HUD for all: four rows "IMU {d} ม.", "ล้อขับ {d} ม.", "มอเตอร์ {d} ม.", "ล้ออิสระ {d} ม.", then "รวม {d} ม."; an outlier row turns red with suffix " · ไม่นับ".

**p2-7-a · ปกติ ทุกตัวตรงกัน** — 14 s · values at 10 s: IMU 9.9, ล้อขับ 10.1, มอเตอร์ 9.8, ล้ออิสระ 10.0 → รวม 10.0.
- Caption: **IMU ตัวนับรอบล้อ กระแสมอเตอร์ และล้ออิสระ ต่างคำนวณระยะที่รถวิ่งได้ เมื่อทุกตัวใกล้กัน ระบบรวมเป็นค่าเดียว แล้วใช้ดึงตำแหน่งที่ Visual SLAM คาดไว้ไม่ให้เพี้ยนสะสม**

**p2-7-b · ล้อลื่น ตัวนับรอบล้อผิด** — 14 s · mud patch under the drive wheels; wheels spin fast; ล้อขับ 12.4 (outlier), others ≈ 10.
- Caption: **ล้อขับหมุนฟรีบนพื้นลื่น ตัวนับรอบล้อจึงบอกระยะเกินจริง อีกสามตัวยังตรงกัน ระบบเห็นว่าค่าของล้อขับต่างจากกลุ่มเกินเกณฑ์ จึงไม่นับค่านั้นในช่วงนี้**

**p2-7-c · ล้ออิสระลอย** — 14 s · a root bump at x = 14 lifts the dead wheel (animate wheel arm up 4 cm for 1.5 s); ล้ออิสระ 9.2 (outlier).
- Caption: **ล้ออิสระไม่มีแรงขับจึงไม่ค่อยลื่น แต่ถ้าเด้งข้ามรากไม้ ล้อจะลอยและนับขาดไป ค่าที่ต่ำผิดกลุ่มนี้ก็ถูกตัดออกแบบเดียวกัน**

**p2-7-d · หญ้าหนา กระแสมอเตอร์หลอก** — 14 s · dense tall-grass patch (instanced blades) x ∈ [12, 18]; `driverBox` glows amber; มอเตอร์ 8.6 (outlier).
- Caption: **ในหญ้าหนาหรือตอนขึ้นเนิน มอเตอร์ใช้กระแสสูง ระยะที่ประมาณจากมอเตอร์จึงคลาด เซนเซอร์ตัวใดตัวหนึ่งเพี้ยน อีกสามตัวยังตัดสินได้ แต่ถ้าเพี้ยนพร้อมกันหลายตัว รถจะชะลอและหยุด**

- Clip for all four: `sensor-vote` variant `normal | encoder | deadwheel | motor` (12 s): 0–6 four horizontal bars grow with distance (labels as HUD); 6–8 median line drawn "ค่ากลางของกลุ่ม", tolerance band ±5% (at least 0.3 m) shaded; 8–10 outlier bar turns red "ต่างจากกลุ่ม → ไม่นับ"; 10–12 fused bar (brand) + a "Visual SLAM" bar that drifted, arrow pulling it to fused "แก้ค่าเพี้ยนของ SLAM". Footer: "ใช้ IMU วัดทิศและบอกว่ารถเคลื่อนจริงไหม ระยะจาก IMU เชื่อได้แค่ช่วงสั้น".

#### p2-8 กลับจุดเริ่มและยืนยันด้วย UWB

**p2-8-a · กลับและยืนยันด้วย UWB** — 18 s
- Cam: 0–12 pos (26, 40, −10), target (26, 0, 16); at 12 `setView` pos (−8, 9, 10), target (0, 0.5, 0) (derived from t).
- Scene: mowed swath fully shown (all passes done), mower at the end of the `mow` path; `ret` path drawn brand-green.
- Timeline: 0–12 mower drives `ret` path along the road to CP. 12–15 UWB rings re-appear, intersection at (0.10, −0.08); arrow from CP: "คลาด 0.13 ม. (ตัวอย่าง)". 15–18 HUD log "บันทึกรอบนี้: คลาด 0.13 ม. · ผ่านเกณฑ์", banner "จบงาน".
- Caption: **ตัดครบทุกช่องแล้ว รถวิ่งกลับจุดเริ่มทางถนนรอบสวน บีคอน UWB วัดตำแหน่งอีกครั้ง ระบบบันทึกว่ารอบนี้คลาดไปเท่าไร ไว้ใช้ปรับค่าในรอบถัดไป**
- Clip: `return-check` variant `ok` (10 s): bar chart of 5 runs' end errors (0.11, 0.09, 0.16, 0.12, 0.13 m — labelled "ตัวอย่าง"), threshold line 0.30 m "เกณฑ์ (ตัวอย่าง)"; newest bar animates in green "ผ่าน".

**p2-8-b · กลับมาแล้วไม่ตรง** — 16 s
- Cam: pos (−8, 9, 10), target (0, 0.5, 0).
- Timeline: 0–4 mower arrives at (0.45, 0.4) (last 6 m of `ret`). 4–7 UWB fix → arrow "คลาด 0.60 ม. เกินเกณฑ์". 7–11 mower creeps slowly toward UWB-estimated CP. 11–13 recheck rings → "คลาด 0.08 ม. ผ่าน". 13–16 HUD "บันทึก: ต้องขยับแก้ 0.6 ม. · ควรตรวจเส้นทางรอบนี้"; small note "ถ้าบีคอนขัดกัน → หยุดแจ้งคน".
- Caption: **ถ้า UWB บอกว่ารถห่างจากจุดเริ่มเกินเกณฑ์ รถจะค่อยๆ ขยับเข้าหาจุดที่ UWB บอกแล้ววัดซ้ำ ถ้ายังไม่ตรงหรือค่าจากบีคอนขัดกัน รถจะหยุดและแจ้งคน**
- Clip: `return-check` variant `offset` (10 s): decision flow boxes lighting up in order: "วัด UWB" → "คลาด > เกณฑ์?" → "ขยับเข้าหา" → "วัดซ้ำ" → "ผ่าน · บันทึก" (alt branch shown dimmed "ยังไม่ผ่าน / บีคอนขัดกัน → หยุด แจ้งคน").

---

## 5. App mock (Part 1, owned by T2) — behaviour spec

- Rendered as HTML inside the panel: a phone frame (rounded rect, 360 × 640 logical, scales to panel width, max 380 px wide) with status bar "TaSuan-Setup · 192.168.4.1" and a top bar "ตาสวน · ตั้งค่า".
- Bottom tab bar (always visible): "ตรวจต้นไม้", "เขตแดง", "ระยะปลูก", "แผนที่". The active tab is chosen by the case (p1-2-b → ตรวจต้นไม้, p1-3-a/b → เขตแดง, p1-4-a → ระยะปลูก). Other tabs are clickable and simply switch the mock view; they also navigate the site to the matching case (`location.hash`) so 3D stays in sync.
- Map view is an inline SVG top-view of the store map (field, grid, trees/detections, rings, zones, CP, anchors) using the same colors as 3D. Tap targets ≥ 32 px radius on phone (enlarged invisible hit circles).
- Every edit calls the store; the store persists to `localStorage` (try/catch). The footer of the mock has "บันทึกในเครื่องนี้แล้ว" after a change.
- A small note under the phone: "หน้าจอนี้เป็นตัวอย่าง แอปจริงเปิดจาก ESP32 ผ่าน Wi-Fi ของรถ".

---

## 6. Accuracy notes (put a short version in the site footer "เกี่ยวกับภาพจำลองนี้" `<details>`)

What is **from the team's documents** (safe to show):
- Raspberry Pi 5 (upper brain), ESP32 (motor control, always decides STOP), 2D LiDAR at 45–55 cm, MPU6050 IMU, BTS7960 drivers (current sense pin used as "motor current"), 2 × 24 V 350 W gear motors, 12-inch drive wheels + 8-inch front casters, FlySky remote for manual driving, bumper with 4 roller limit switches wired NC in series, hardware e-stop, UWB anchors around the parking spot, tree rings, row/lane driving, step ≈ blade width − overlap, tree-based correction, 90–115% distance window, tilt/bumper/remote-loss stops.

What follows the **new user spec** and differs from older docs (show it, but these are design choices still open):
- Blade: site uses **16-inch** (≈ 40 cm, step ≈ 35 cm) as in `durian_mower_motion_cases.md`; `durian_mower_v2_parts.md` lists a 20-inch blade. Do not print the engine model/HP anywhere.
- Dead wheel: included (as in `durian_mower_dev_plan.md`); the motion-cases doc had decided against it.
- Depth camera faces **left 90°** to see trunks; the v2 parts doc had it forward-down for ditch detection. Consequence (state honestly in p2-5 footer and here): forward ground hazards rely on the front camera + LiDAR + the red zones drawn in the map; holes/ditches must be mapped as red zones.
- Bump response: site shows stop → back up → turn → pass (user spec). The v2 safety logic kills the engine and requires manual reset on bumper hit; the team must choose one. Site caption avoids claiming automatic engine restart.
- Living things: person → stop + kill blade engine, wait for human restart; animal → stop, wait, slow restart; kill blade if very close. Distances/timers are illustrative.
- Drive: wheels (v2 BOM), not tracks.

What is **illustrative only** (label "(ตัวอย่าง)" where shown as a number):
- All error magnitudes (0.8 m loop error, 0.25 m sawtooth, 0.13 m return), thresholds (0.30 m UWB, 3.0 m no-landmark budget, ±5% vote band, 5 s animal wait), sensor values in p2-7, FOV angles, risk/watch zone sizes, speed-up factors, confidence 42%.
- Visual SLAM is shown as a concept (camera-based pose estimate that drifts); no library or accuracy is claimed.
- Motor-current distance is a rough model-based estimate; IMU distance is short-term only (accelerometer integration drifts). The site says so in p2-7.
- UWB: needs ≥ 3 anchors, good geometry (not collinear), and line of sight; no centimetre accuracy figure is printed.
- Detection is never 100%: object recognition (what it is) and geometric obstacle detection (is something in the way) are separate; bumper, e-stop and remote remain as backup layers.
- Depth cameras can also degrade in direct sunlight (especially active IR / ToF types); p2-4-c covers "both unreliable".
- Demo coverage step 1.0 m (real ≈ 0.35 m) and time is sped up (HUD shows ×k).
- The spacing input in this demo regenerates the example orchard; in the real app spacing only shapes the grid used to name/regularize trees, it does not move real trees.

Footer short text (final): **ภาพจำลองนี้ใช้อธิบายหลักการ ตัวเลขที่มีคำว่า (ตัวอย่าง) ยังไม่ได้มาจากการทดลองจริง ระบบตรวจจับใดๆ ไม่ถูกต้อง 100% จึงมีกันชน ปุ่มหยุดฉุกเฉิน และรีโมทเป็นชั้นความปลอดภัยสำรองเสมอ**
