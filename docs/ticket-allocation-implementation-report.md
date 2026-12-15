# สรุปผลการดำเนินการ: Ticket Allocation Rules (Task 1–6)

อ้างอิงจากแผนการดำเนินงาน *Ticket allocation rules — Implementation Plan* (กติกาที่ตกลงวันที่ 2026-12-15) บนฐาน commit `4c2b3a1`

## เป้าหมายและกติกาที่ implement

1. **ตั๋วของคนจองลงเฉพาะรอบที่จอง** (ไม่ตามเวลาตี): ตั๋วใบที่ถูกใช้ลงรอบที่ใช้ (เรียงตั๋วเก่าก่อน), ใบที่ยังไม่ถูกใช้ (`leftover` / "ตั๋วเกิน") ลงรอบจองรอบแรกที่ไม่ก่อนรอบตามเวลาตี (ล่วงหน้า 1 ชม.) โดยข้ามรอบที่คนตรวจตรวจแล้ว (`checked: true`) ถ้าไม่เหลือรอบจองลงรอบจองสุดท้าย
2. **ตั๋วเมื่อวานที่ถูกใช้วันนี้ไม่นับในตารางวันนี้**: ตั๋ววัน `D` นับเฉพาะที่ตีช่วง `06:00 D` ถึง `05:59 D+1` (ตั๋ว `06:00–06:59` ของวันใหม่ยังเป็นของวันใหม่แม้ `carryIn` ของเมื่อวานนับรวมไว้)
3. **คืนตั๋วที่คนตรวจบันทึกว่าไม่ใช้**: ส่วนต่าง `paid - usedFromTickets` เมื่อมีผลตรวจ (`hasOverride`) คืนเข้า `remaining` หลังวนทุกลานในรอบ (ไม่คืนย้อนรอบเก่า; ไม่มีผลตรวจ = เหมือนเดิม; แก้ผลตรวจจาก `0` กลับเป็น `1` ระหว่างรอบ ตั๋วกลับมาที่รอบเดิม)
4. **ช่อง Urgent (กด ➕)**: นับตั๋วในรอบ/ลานที่กด
5. **คนไม่จอง**: ลง `walkins` ตามเวลาตีจนกว่าคนตรวจกด "พบรถ" เลือกลาน/ช่อง (Urgent extra) จากนั้นตั๋วเก่าสุดตามจำนวน extra ลงช่อง `{ booked: 0, paid: N, extra: 0 }` ที่เหลือเป็น `walkins` ตามเวลาตี
6. **Freeze ตัวเลขย้อนหลัง**: หน้าติดตามลูกค้าและหน้าการใช้ลานใช้ข้อมูลที่เก็บถาวร (archive) ก่อนข้อมูลสดเมื่อมีวันนั้นเก็บไว้แล้ว

---

## รายการไฟล์ที่แก้ไขและสร้างใหม่ (16 ไฟล์)

### ไฟล์ใหม่ (2 ไฟล์)
- `parking-app/lib/ticket-assign.js` — ฟังก์ชันล้วน `ticketPlace(ms, date)` และ `assignTickets({ date, tickets, rounds })`
- `parking-app/tests/ticket-assign.mock.mjs` — เทสต์ครบทั้งกรณี (a)–(f) รวมถึง invariant ผลรวมตั๋ว 06:00–05:59

### ไฟล์ที่แก้ไข (14 ไฟล์)
1. `parking-app/lib/round-payment.js`
   - เพิ่ม `usedFromTickets` และ `coveredExtra` ในแต่ละ group
   - คืนตั๋วส่วนที่คนตรวจบันทึกว่าไม่ใช้ (`paid - usedFromTickets`) เข้า `remaining` หลังวนทุกลานของรอบ
   - รวมลูกค้าที่มีเฉพาะ `urgentExtras` เข้า `byDoc` และสร้าง group (`contracted: 0, isUrgentOnly: true`) ในรอบที่ถึงเวลาแล้ว
2. `parking-app/lib/customer-days.js`
   - `buildCustomerDays`: เพิ่ม `rounds: [{ startTime, checked, lots: [{ lot, units }] }]` โดย `units = usedFromTickets + late` และบวก `coveredExtra` ที่เหลือเข้าลานสุดท้ายของรอบ
   - กันไม่ให้แถว `booked === 0` (urgent-only) ปนเข้า `row.slots`, `summarizeCustomers`, `inspectionNeedKeys`, และ `buildCustomerArchiveRows`
3. `parking-app/lib/ticket-report.js`
   - re-export `ticketPlace` จาก `./ticket-assign.js` (เลี่ยง circular import)
   - เปลี่ยน `buildTicketDays` ให้ใช้ `assignTickets` พร้อมรับ `carryInByDoc` เพื่อแยกตั๋วเมื่อวานกับตั๋ว `06:00–06:59` ของวันใหม่
   - รองรับลูกค้า `booked === 0` (urgent-only): ตั๋ว `used` ลง `slots`, ตั๋ว `leftover` ลง `walkins` ตามเวลาตี
   - แก้ `attachTickets` ให้นับ `unbooked.tickets` จาก `row.walkins.length`
   - ใส่ธงในหน่วยความจำ `coveredByPrev` / `prevCovered` สำหรับรอบที่ถูกคลุมด้วยตั๋วเมื่อวาน (ไม่เปลี่ยน schema ชีต `Ticket_Day_Daily`)
4. `parking-app/lib/sheets.js`
   - `getRoundDaysData`: แนบ `carryInByDoc` ไปกับแต่ละวัน และ `getTicketDayRows` ส่งต่อไปยัง `buildTicketDays`
   - `getDashboardData`: คำนวณ `excessTickets` ต่อ group และ `roundPayment.unbooked` ด้วย `buildTicketDays` / `assignTickets` ชุดเดียวกับรายงาน
5. `parking-app/lib/field-round-view.js`
   - กรอง `group.contracted > 0` ใน `buildFieldRows`
   - เพิ่ม `excessTickets`, `excessTag` (`"ตั๋วเกิน N"` หรือ `""`) และฟังก์ชัน `buildUnbookedRows(unbooked)` (`tag: "ไม่ได้จอง"`, เรียงตามเวลาตี)
6. `parking-app/pages/api/admin/follow-up.js`
   - ปรับลำดับความสำคัญให้ข้อมูล archive (`Customer_Round_Daily`, `Ticket_Day_Daily`) ชนะข้อมูลสดเมื่อมีวันนั้นเก็บไว้แล้ว
7. `parking-app/pages/api/admin/lot-usage.js`
   - ปรับลำดับความสำคัญให้ข้อมูล archive (`Lot_Usage_Daily`, `Ticket_Day_Daily`) ชนะข้อมูลสดเมื่อมีวันนั้นเก็บไว้แล้ว
8. `parking-app/components/FieldRoundInspection.js`
   - แสดงป้าย `ตั๋วเกิน N` (สไตล์ `fr-tag fr-tag-extra`) ต่อท้ายชื่อลูกค้าในแถวเดิม (แถวปกติเหมือนเดิม)
   - เพิ่มแถวคนไม่จองท้ายรายการพร้อมป้าย `ไม่ได้จอง` และปุ่ม `พบรถ` ที่เปิด picker เลือกลาน+ช่อง ส่งไป `POST /api/inspection-extra { action: "add", customer, lot, slot }` แล้วนำแถวออกจากรายการเมื่อสำเร็จ
9. `parking-app/components/TicketReport.js`
   - แสดง `"ใช้ตั๋วเมื่อวาน"` แทนเลข `0` ในช่องรอบที่ถูกคลุมด้วยตั๋วเมื่อวาน
   - ปรับข้อความอธิบายท้ายตารางให้ตรงกติกาใหม่
10. `docs/pending-changes.md`
    - เพิ่มรายการตัดสินใจเก็บข้อมูลย้อนหลังวันที่ 10–14/12 ใหม่ และแจ้งฝ่ายบัญชี
11. `parking-app/tests/round-payment.mock.mjs` — อัปเดตเทสต์เก่า + เพิ่มเทสต์ Task 1 (คืนตั๋ว, แก้ผลตรวจ 0→1) และ Task 3 (urgent-only)
12. `parking-app/tests/customer-days.mock.mjs` — เพิ่มเทสต์ฟิลด์ `rounds` (`usedFromTickets`, `coveredExtra`, `checked`)
13. `parking-app/tests/ticket-report.mock.mjs` — อัปเดตเทสต์เก่า + เพิ่มเทสต์หลายลานในรอบเดียว, ตั๋วเมื่อวาน+`06:30` วันนี้ (`prevCovered`), และคนไม่จองที่กดพบรถ
14. `parking-app/tests/field-round-view.mock.mjs` — เพิ่มเทสต์ `excessTag` และ `buildUnbookedRows`

---

## ผลการตรวจสอบที่รันแล้ว

- **Unit / Mock Tests:** รันครบทุกไฟล์ใน `parking-app/tests/` (**12 ไฟล์ `.mjs`** + **2 ไฟล์ `.cjs`** รวม 14 ไฟล์) — **PASS ทั้งหมด (exit 0)**
- **Production Build:** รัน `npm run build` ใน `parking-app/` (Next.js 14.2.35) — **PASS (exit 0, 18/18 pages)**
- **Schema Check:** ไม่ได้เปลี่ยนหัวคอลัมน์หรือรูปแบบแถวของ `Customer_Round_Daily`, `Ticket_Day_Daily`, `Lot_Usage_Daily`

---

## การแก้บั๊กจากการรีวิว (รอบหลัง commit `c920ae7`)

1. **บั๊ก 1 (สำคัญ) — คืนตั๋วแล้วไม่นับจ่ายซ้ำในหน้าติดตามลูกค้าและหน้าการใช้ลาน**
   - แก้ `parking-app/lib/customer-days.js`: ใช้ `usedFromTickets` (ถ้ามี) แทน `group.paid` ในการสะสม `row.paid` และ `slots[].paid`; คำนวณ `late` ของรอบจาก `Math.min(coveredExtra, onSiteExtra)` เมื่อมี `coveredExtra` เพื่อให้ตั๋วที่คืนจากลานหนึ่งไปช่วยอีกลานในรอบเดียวกันไม่ขึ้นขาดเกินจริง และอัปเดตเงื่อนไข `noTicket` ให้เช็ก `row.late === 0` ด้วย
   - แก้ `parking-app/lib/lot-usage.js`: ใช้ `usedFromTickets` (ถ้ามี) แทน `group.paid` ใน `entry.paid`
   - เทสต์ที่เพิ่ม: `customer-days.mock.mjs` (16/16 ผ่าน), `lot-usage.mock.mjs` (9/9 ผ่าน)

2. **บั๊ก 2 (สำคัญ) — ข้อ 13 สำหรับลูกค้าที่เมื่อวานไม่มีการจอง (ไม่มี `carryIn`)**
   - แก้ `parking-app/lib/ticket-report.js`: เก็บจำนวนตั๋วช่วง `03:00–06:00` ของวันนั้นแยกต่อ `docId` (`preByDoc`) และเมื่อลูกค้าไม่มี key ใน `carryInByDoc` ให้นำตั๋วช่วงนั้นมาเป็น `priorTickets` แบบเดียวกับ `round-payment.js` โดยยอดตั๋วประจำวันยังคงนับเฉพาะ `06:00–05:59` (invariant เดิมผ่าน)
   - เทสต์ที่เพิ่ม: `ticket-report.mock.mjs` (เคสตั๋ว 04:00 + 10:00 ไม่มี `carryIn` → 04:00 คลุมรอบ 07, 10:00 ลงรอบ 15)

3. **บั๊ก 3 (กลาง) — คนไม่จองที่มีตั๋วมากกว่า 1 ใบ กดพบรถได้มากกว่า 1 คัน**
   - เพิ่มฟังก์ชันล้วน `extractUnbookedForRound` ใน `parking-app/lib/field-round-view.js` และเรียกใช้ใน `parking-app/lib/sheets.js` แทนการกรองทิ้งด้วย `urgentInCurrentRound` — แถว `ไม่ได้จอง` จะยังอยู่ตราบใดที่ยังมี `walkins` เหลือในรอบปัจจุบัน พร้อมแสดงจำนวนตั๋วที่เหลือ
   - แก้ `parking-app/components/FieldRoundInspection.js`: ซ่อนแถวแบบ optimistic เฉพาะเมื่อ `tickets <= 1` และรีเซ็ต `resolvedUnbooked` เมื่อ `roundPayment.unbooked` อัปเดต
   - เทสต์ที่เพิ่ม: `field-round-view.mock.mjs` (17/17 ผ่าน — ทดสอบ 2 ใบ + 0/1/2 urgent extras)

4. **บั๊ก 4 (กลาง) — ข้อความ `"ใช้ตั๋วเมื่อวาน"` ไม่ทับช่องที่มีคนไม่จ่ายจริง + แนวทางข้อมูลเก็บถาวร**
   - แก้ `parking-app/lib/ticket-report.js`: นับจำนวนช่องที่ถูกคลุมด้วยตั๋วเมื่อวานจริงต่อช่อง (`prevCovered` count) และตั้ง `round.prevCovered = true` เฉพาะเมื่อ `round.booked > 0 && round.paid === 0 && _prevCoveredCount >= round.booked` (ทุกช่องจองในลาน+รอบนั้นถูกคลุมด้วยตั๋วเมื่อวานทั้งหมด) ถ้ามีคนไม่จ่ายจริงปนอยู่จะแสดงเลขตามจริง (`booked / 0`)
   - **การตัดสินใจเรื่องข้อมูลเก็บถาวร (`Ticket_Day_Daily`):** คงรูปแบบแถว/คอลัมน์ของชีต `Ticket_Day_Daily` เดิมไว้ตามข้อกำหนด (ไม่เพิ่มคอลัมน์หรือเปลี่ยน schema) ดังนั้นข้อมูลที่อ่านกลับจาก archive จะไม่มีธง `prevCovered` และจะ fallback แสดงเลขตามจริง (`booked / 0`) อย่างปลอดภัยโดยไม่เดา (หากเจ้าของต้องการให้ข้อความ `"ใช้ตั๋วเมื่อวาน"` คงอยู่หลัง archive ด้วย จะต้องอนุมัติการเพิ่มฟิลด์เสริมใน JSON `Detail` ในรอบถัดไป)
   - เทสต์ที่เพิ่ม: `ticket-report.mock.mjs` (15/15 ผ่าน)

5. **บั๊ก 5 (เล็ก) — แก้จำนวนไฟล์เทสต์ในรายงานนี้ให้ตรงจริง** (12 ไฟล์ `.mjs` + 2 ไฟล์ `.cjs`)

### รายการที่ยังเว้นไว้ (รอเจ้าของตัดสินใจ)
- ป้าย "ตั๋วเกิน" บนหน้าคนตรวจสำหรับลูกค้าที่ซื้อตั๋วล่วงหน้าไว้ใช้พรุ่งนี้
- ตัวเลขตารางจอง/จ่ายจริงที่เปลี่ยนมากจากกติกาใหม่
- กลไกล็อกตัวเลขด้วยข้อมูลที่เก็บถาวร (การสั่งเก็บใหม่ / กรณีวันที่มีเก็บแค่บางชีต)

---

## รายการที่ยังต้องตรวจบนเครื่องที่มี `.env.local` (ต่อ Google Sheets จริง)

1. รันสคริปต์อ่านอย่างเดียวกับข้อมูลจริงวันที่ `2026-12-12` ถึง `2026-12-14`:
   - ยอดรวมตั๋วในตารางต้องเท่ากับตั๋วที่ตี 06:00–05:59 (`12/12 = 228`, `14/12 = 237`)
   - วันที่ `14/12` รอบ `07:00` ลานจอด 5 ของเลขสัญญา `660` / `686` ยังเป็น `4`
2. เปิดหน้า `/mobile` ตรวจด้วยตาทั้ง 3 กรณี:
   - แถวปกติไม่มีตั๋วเกิน (หน้าตาเหมือนเดิม)
   - แถวที่มี `ตั๋วเกิน N` (ไม่ท่วมจอแม้ซื้อรวดหลายวัน)
   - แถวท้ายรายการ `ไม่ได้จอง` กด `พบรถ` เลือกลาน+ช่องได้ (ห้ามกดบันทึกลงชีตจริงระหว่างทดสอบ)
