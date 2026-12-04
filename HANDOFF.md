# HANDOFF — เว็บจำลองรถตัดหญ้า "ตาสวน" (sim_web)

> ไฟล์นี้สำหรับส่งต่องานให้ AI ตัวอื่นทำต่อ อัปเดตล่าสุด: 2026-12-04

## งานคืออะไร
เว็บ HTML ภาษาไทย มีโมเดล 3D (Three.js) + คลิป 2D (canvas) แบ่ง 2 Part:
- **Part 1 ทำแผนที่**: ขับรีโมทสแกน, แอป ESP32 ติ๊กว่าอันไหนเป็นต้นไม้, red zone (ค่าเริ่มต้นวงรอบต้น 1.5 ม.), ตั้งระยะห่างต้น, แผนที่ top view สุดท้าย
- **Part 2 อัลกอริทึมวิ่ง**: UWB จุดเริ่ม, เส้นทางฟันปลา, เช็กมาถึงจริง (ลื่น/หลุม) ด้วย LiDAR + กล้อง depth หันซ้าย 90°, แสงจ้ารบกวน LiDAR, กล้องหน้า (มีชีวิต=หยุด, ไม่มีชีวิต=หลบ), เซนเซอร์กระแทก, เซนเซอร์ 4 ตัว (IMU/encoder/motor/dead wheel) โหวต, กลับจุดเริ่ม

ผู้ใช้เลือก: คลิป 2D เป็นแอนิเมชันในเว็บ, ส่งเป็นไฟล์ HTML + ลิงก์ artifact ส่วนตัว, สวน 4 แถว × 6 ต้น ห่าง 8 ม.
วิธีทำงานที่ผู้ใช้ต้องการ: Opus วางแผน/ตรวจ, Sonnet (high) สร้าง, แบ่งงานหลายตัว

## เอกสารอ้างอิง (อ่านก่อน)
- `PLAN.md` — ทุก sub-part ทุกเคส, คำบรรยายไทย, สตอรีบอร์ดคลิป (13 sub-part, 38 เคส)
- `ARCHITECTURE.md` — โครงไฟล์, สัญญา API, ระบบพิกัด
- `TASKS.md` — แบ่งงาน T1A–T5 และเกณฑ์เสร็จ

## สถานะ
| งาน | ไฟล์ | สถานะ |
|---|---|---|
| T1A แกนเว็บ | index.html, css/site.css, js/app.js, js/core/{store,world,anim}.js, js/clips/{player,draw2d}.js | เสร็จ ทดสอบแล้ว |
| T1B 3D/แผนที่/planner | js/core/{orchard-data,orchard3d,mower,planner,geom,fx}.js, dev/core-test.html | เสร็จ ทดสอบแล้ว (draw calls ~166 เกินงบ 150 เล็กน้อย) |
| T2 Part 1 | js/part1/*.js, css/part1.css, clips: lidar-arc, loop-closure, wifi-connect, inflation, snap-grid, final-map | **เสร็จ ทดสอบในเบราว์เซอร์ครบ 13 เคส** (วงแดงรอบต้นจางในโหมดสว่าง — orchard3d.js; p1-5 แสดงแผนที่ที่รีวิวแล้ว แต่ store ไม่ถูกแก้ ดังนั้น Part 2 ต้องใช้ applyTruthLabels เมื่อยังไม่รีวิว) |
| T3 Part 2 ข้อ 1–4 | js/part2/p2-1..p2-4, p2a-common.js, css/part2a.css, clips: trilateration, boustrophedon, error-sawtooth, landmark-check, glare-crosscheck | **เสร็จ ทดสอบในเบราว์เซอร์ครบ 12 เคส** |
| แก้บั๊กแกน | js/core/fx.js เส้นประวนลูปไม่จบ (`phase < dash - 1e-9`) | แก้แล้ว |
| Opus ตรวจ | `REVIEW.md` รายการแก้ P0/P1/P2 แยก 4 กลุ่ม (core/part1/part2a/part2b) | เสร็จ (P0-1 เส้นทางไม่แสดง แก้ใน fx.js แล้ว) |
| แก้ตาม REVIEW | Sonnet 4 ตัวแยกกลุ่ม | เสร็จทุกข้อ ทดสอบครบ 38 เคส 0 error |
| เผยแพร่ | artifact ส่วนตัว https://claude.ai/artifact/ETeZnn3G1bip5zrUDSc3Pe (slug 6cff4a82-ca2e-429b-8c7a-53abcb0c8d31) 51 ไฟล์ | เผยแพร่แล้ว ยังไม่ได้เปิดตรวจใน iframe (เบราว์เซอร์ทดสอบไม่ได้ล็อกอิน) |

## ข้อจำกัดที่ยังเหลือ
- ตั้งระยะห่างต้น 6 ม. (หรือแผนที่ที่ยังไม่ติ๊ก) planner มีช่วงตัดไม่ถึง และเส้นเลี้ยวตัว L หลังช่วงนั้นอาจผ่านเขตห้าม (planner.js step 6) — ค่าเริ่มต้น 8 ม. ไม่มีปัญหา
- เคส p2-7 ป้ายค่าเซนเซอร์เคยอ่านได้ 0.0 ตอนแท็บอยู่เบื้องหลัง ยังไม่ยืนยันบนหน้าจริง
| T4 Part 2 ข้อ 5–8 | js/part2/p2-5..p2-8, p2b-common.js, css/part2b.css, clips: risk-zone, bump-sequence, sensor-vote, return-check, p2b-kit | **เสร็จ ทดสอบในเบราว์เซอร์ครบ 13 เคส** (ยังไม่เช็กโหมดสว่าง, reduced-motion) |
| T5 รวม/QA/เผยแพร่ | — | ยังไม่เริ่ม |
| Opus ตรวจ | — | ยังไม่เริ่ม |

## วิธีทดสอบ
```
cd "D:\Desktop\Lawn mower\Lawn mower\sim_web"
python -m http.server 8000
```
เปิด http://localhost:8000/#p1-1-a (ES modules ต้องเปิดผ่าน http ไม่ใช่ file://) เคสทั้งหมดดูใน PLAN.md
ตรวจไวยากรณ์: `node --check <file>`

## ข้อควรรู้
- แผนที่ค่าเริ่มต้นยังไม่ได้รีวิว: เสาและท่อถูกนับเป็นต้นไม้ → planner มีช่วงตัดไม่ถึง ใช้ `applyTruthLabels(map)` ใน orchard-data.js ถ้าผู้ใช้ยังไม่ติ๊ก
- ค่าที่แก้ในแอปจำลองเก็บใน localStorage key `tasuan-map-v1` (store.js)
- ข้อที่ขัดกับเอกสารเก่า (ใบมีด 16", มี dead wheel, กล้อง depth หันซ้าย, ชนแล้วขยับออกข้าง, ใช้ล้อ) — ทำตามสเปกใหม่ของผู้ใช้ ดู PLAN.md §6

## งานที่เหลือ (ตามลำดับ)
1. สร้าง `p2-8-return.js` + `return-check.js` ตาม PLAN.md
2. เปิดทุกเคส 38 เคสในเบราว์เซอร์ แก้ error console, คำบรรยาย, คลิป
3. QA: มือถือ 375 px, โหมดมืด, memory ไม่รั่วเมื่อสลับเคส, draw calls
4. Opus ตรวจความถูกต้องเนื้อหาและภาพรวม
5. เผยแพร่ artifact หลายไฟล์ (ทุกไฟล์ใน sim_web ยกเว้น dev/ และ .md) แล้วส่งลิงก์ให้ผู้ใช้
