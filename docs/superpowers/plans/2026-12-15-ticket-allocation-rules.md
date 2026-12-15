# Ticket allocation rules — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ตารางจอง/จ่ายจริงและหน้าคนตรวจใช้กติกาเดียวกัน: ตั๋วของคนจองอยู่ในรอบที่จอง, คนตรวจบันทึกอะไรยึดตามนั้น, ไม่บันทึกยึดระบบ

**Architecture:** แก้ที่ฟังก์ชันล้วน 3 ตัว (`round-payment.js` นับตั๋วที่ใช้จริงต่อรอบ, `ticket-assign.js` ใหม่ ลงตั๋วทีละใบเข้ารอบ/ลาน, `ticket-report.js` เรียกใช้) แล้วส่งผลเดียวกันให้หน้าคนตรวจ (ป้าย "ตั๋วเกิน" / "ไม่ได้จอง") ไม่แตะรูปแบบข้อมูลที่เก็บถาวรใน Google Sheets

**Tech Stack:** Next.js (pages router) · Google Sheets เป็นฐานข้อมูล · เทสต์เป็นไฟล์ `tests/*.mjs` รันด้วย `node tests/<ชื่อ>.mjs` (ไม่มี npm test)

**Spec:** ไม่มีเอกสารแยก — กติกาที่ตกลงกับเจ้าของเมื่อ 2026-12-15 อยู่ในหัวข้อ "Rules" ด้านล่าง และจดไว้ในความจำโปรเจกต์ `ticket-allocation-rules-2026-12-15`

## Rules (ตกลงแล้ว)

1. ตั๋วของคนจองลงเฉพาะรอบที่จอง ไม่ตามเวลาตี: ตั๋วใบที่ถูกใช้ลงรอบที่ใช้ (เรียงตั๋วเก่าก่อน) ใบที่ยังไม่ถูกใช้ ("ตั๋วเกิน") ลงรอบจองรอบแรกที่ไม่ก่อนรอบตามเวลาตี (ล่วงหน้า 1 ชม.) โดยข้ามรอบที่คนตรวจตรวจแล้วไม่ใช้ ถ้าไม่เหลือรอบจองให้ลงรอบจองสุดท้าย
2. ตั๋วที่ถูกใช้โดยตั๋วเมื่อวานไม่นับในตารางวันนี้ (ตั๋วนับตามวันที่ตี ตัด 07:00 เหมือนเดิม) ตั๋ววันนี้จึงลงรอบที่ยังไม่มีตั๋วคลุม
3. คนตรวจบันทึกใช้น้อยกว่าที่จ่าย → ตั๋วส่วนที่ไม่ใช้คืนเข้า pool ไปช่วยรอบถัดไปหรือเป็นสิทธิ์พรุ่งนี้ ไม่บันทึก → ตั๋วอยู่รอบนั้น
4. คนตรวจกด ➕ (ช่อง Urgent) ใช้ตั๋วตามเดิม ตั๋วนั้นนับในรอบ/ลานที่กด
5. คนไม่จอง: ลงตามเวลาตีในตารางคนไม่จอง จนกว่าคนตรวจกด "พบรถ" เลือกลาน/ช่อง จากนั้นลงลานและรอบที่กด
6. ตัวเลขย้อนหลังต้องไม่ขยับหลังผ่าน 1 วัน (ใช้ข้อมูลที่เก็บถาวรก่อนข้อมูลสด)

## Global Constraints

- ห้ามตัวเลขรวมเปลี่ยน: ผลรวมตั๋วในตารางของวัน D = ตั๋วที่ตี 06:00 D ถึง 05:59 D+1 เท่านั้น (ทดสอบเป็น invariant)
- รอบ = `["07:00","11:00","15:00","19:00","23:00","03:00"]`, `ticketPlace(ms, date)` ใน `lib/ticket-report.js` คือกติกาล่วงหน้า 1 ชม.
- ห้ามเขียนข้อมูลทดสอบลงชีตจริง สคริปต์ตรวจข้อมูลจริงอ่านอย่างเดียว (วางใน scratchpad)
- ห้าม commit/push เอง ให้ผู้ใช้ commit เอง
- ห้ามเปลี่ยนหัวคอลัมน์/รูปแบบแถวของ `Customer_Round_Daily`, `Ticket_Day_Daily`, `Lot_Usage_Daily`
- ข้อความหน้าจอเป็นภาษาไทยสั้น ๆ

## Review Focus (ไม่มีเทสต์ครอบในสเปกเดิม — แต่ละข้อมีเทสต์ในงานที่ระบุ)

- ลูกค้าซื้อตั๋วรวดสำหรับหลายวัน (เช่น 124 ซื้อ 11 ใบ): ป้าย "ตั๋วเกิน" ต้องไม่ท่วมจอ → Task 4
- คนตรวจบันทึก 0 แล้วรถมาทีหลัง แก้ได้ตลอดรอบ ตั๋วต้องกลับมา → Task 1
- ตั๋ว 06:00–06:59 เป็นของวันใหม่ แม้ pool ของเมื่อวานนับด้วย → Task 2
- ลูกค้าไม่มีรอบจองวันนี้แต่มีช่อง Urgent ที่เพิ่งกด → Task 3
- หลายลานในรอบเดียว (ข้อ 14 ยังไม่ตัดสิน: ไม่เปลี่ยนพฤติกรรม ต้องเทสต์ว่าไม่พัง) → Task 2
- ข้อมูลตั๋วเก่า/ขาดช่วง (`ticketsStale`) ไม่ทำให้ตารางพัง → Task 4

---

### Task 1: round-payment คืนตั๋วที่คนตรวจบันทึกว่าไม่ใช้

**Files:**
- Modify: `parking-app/lib/round-payment.js` (วนรอบ ~บรรทัด 144–205)
- Test: `parking-app/tests/round-payment.mock.mjs`

**Interfaces:**
- Produces: ทุก group มีฟิลด์เพิ่ม `usedFromTickets: number` = `hasOverride ? min(paid, actualUsed) : paid` และ `coveredExtra: number` (ระดับ ลูกค้า+รอบ ค่าเดียวกันทุก group) = `min(onSiteExtra + extraSlots, available)`
- Behavior: ตั๋วที่จ่ายแต่ไม่ถูกใช้ตามบันทึก (`paid - usedFromTickets`) คืนเข้า `remaining` ก่อนคำนวณ `available`; ไม่มีบันทึก = เหมือนเดิม

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** ชื่อ `ตั๋วที่คนตรวจบันทึกว่าไม่ใช้ คืนให้รอบถัดไป`: จอง 07 และ 15 รอบละ 1 ช่อง ตั๋ว 1 ใบตี 06:30; ผลตรวจรอบ 07 ใช้ 0 → assert `paid` รอบ 15 = 1 และ `carryOutByDoc` = 0; กรณีไม่มีผลตรวจ → รอบ 07 paid 1, รอบ 15 paid 0
- [ ] **Step 2:** รัน `node tests/round-payment.mock.mjs` ต้อง FAIL ที่ assert รอบ 15
- [ ] **Step 3:** implement ตามบล็อก Interfaces (คำนวณ `released` ต่อ group แล้วบวกเข้า `remaining` หลังวนทุก group ของรอบ; ห้ามคืนข้ามรอบที่ผ่านไปแล้ว)
- [ ] **Step 4:** แก้เทสต์เก่าที่ยืนยันว่า "ตั๋วไม่ใช้หมดไปกับรอบ" ให้ตรงกติกาใหม่เฉพาะกรณีมีบันทึก แล้วรันทั้ง `node tests/round-payment.mock.mjs` ต้อง PASS
- [ ] **Step 5:** แจ้งผู้ใช้ให้ commit

### Task 2: ticket-assign ใหม่ + buildTicketDays ใช้ลงตั๋วทีละใบ

**Files:**
- Create: `parking-app/lib/ticket-assign.js`
- Modify: `parking-app/lib/customer-days.js` (`buildCustomerDays` เพิ่ม `rounds`), `parking-app/lib/ticket-report.js` (`buildTicketDays`)
- Test: `parking-app/tests/ticket-assign.mock.mjs` (ใหม่), `parking-app/tests/ticket-report.mock.mjs`, `parking-app/tests/customer-days.mock.mjs`

**Interfaces:**
- Consumes: Task 1 (`usedFromTickets`, `coveredExtra`)
- Produces:
  - `buildCustomerDays` แต่ละแถวมี `rounds: [{ startTime, checked: boolean, lots: [{ lot, units: number }] }]` เรียงตามรอบ; `units` = `usedFromTickets` + ส่วนจ่ายช้าของลานนั้น, `coveredExtra` ที่เหลือบวกเข้าลานสุดท้ายของรอบ
  - `assignTickets({ date, tickets, rounds }) => [{ ms, time, startTime, lot, kind }]` โดย `tickets: [{ ms }]` ของลูกค้าคนเดียวเรียงเก่าก่อน (รวมตั๋วก่อนวัน D 03:00 ที่ยังถูกใช้วันนี้), `kind` = `"used"` หรือ `"leftover"`; ตั๋วใช้แล้ว = ใบเก่าสุด Σunits ใบ ลงตามลำดับ units ของรอบ/ลาน; ตั๋วที่เหลือลงตาม Rules ข้อ 1; ผลคืนเฉพาะใบที่ `ticketPlace(ms, date)` ไม่เป็น null (ตั๋ววันนี้)
  - `buildTicketDays` เรียก `assignTickets` แทนการแบ่งตาม `slot.paid+slot.late`; คนไม่มีแถวใน `customers` ยังเป็น walkins ตามเวลาตีเหมือนเดิม; รูปแบบผลลัพธ์ (`slots[{startTime,lot,booked,paid,extra}]`, `walkins`) ไม่เปลี่ยน โดย `extra` = จำนวนตั๋ว `leftover` ที่ลงช่องนั้น

- [ ] **Step 1: เขียนเทสต์ใน `ticket-assign.mock.mjs`** ตัวอย่างต้องมีตามนี้ (ชื่อเทสต์ = คำอธิบาย): (a) จอง 15 ช่องเดียว ตั๋ว 2 ใบตี 07:10 → รอบ 15 = 2; (b) จอง 07,15 รอบละ 1 ตั๋ว 3 ใบก่อน 07:00 → 07=2, 15=1; ถ้ารอบ 07 `checked` และ units=1 → 07=1, 15=2; (c) ตั๋วเมื่อวาน 1 ใบถูกใช้รอบ 07 + ตั๋ว 10:00 วันนี้ → รอบ 07 ไม่มีตั๋ววันนี้, รอบ 15 = 1; (d) ตี 22:00 หลังรอบจองสุดท้าย 15 → ลงรอบ 15; (e) ตั๋ว 06:30 ของวัน D+1 อยู่ในผลของ D+1 ไม่ใช่ D; (f) invariant: จำนวนตั๋วที่คืน = จำนวนตั๋วที่ตี 06:00–05:59
- [ ] **Step 2:** รัน `node tests/ticket-assign.mock.mjs` ต้อง FAIL (ไฟล์ยังไม่มี)
- [ ] **Step 3:** implement `assignTickets` ใน `lib/ticket-assign.js` (ใช้ `ticketPlace` จาก `ticket-report.js` หรือย้ายไปไว้ที่นี่แล้ว re-export เพื่อไม่ให้ import วนกัน)
- [ ] **Step 4:** รันเทสต์ผ่าน แล้วแก้ `buildCustomerDays` + `buildTicketDays` ให้ใช้ และอัปเดตเทสต์เดิมใน `ticket-report.mock.mjs` / `customer-days.mock.mjs` ที่ยืนยันกติกา "ตามเวลาตี" ให้ตรงกติกาใหม่; เพิ่มเทสต์หลายลานในรอบเดียวว่าผลรวมไม่เปลี่ยน
- [ ] **Step 5:** รันทุกไฟล์ใน `tests/` (`node tests/<ไฟล์>.mjs` ทีละไฟล์) ทั้งหมดต้อง exit 0, แจ้งผู้ใช้ให้ commit

### Task 3: คนไม่จองที่คนตรวจกดพบรถ (ช่อง Urgent ของลูกค้าที่ไม่มีการจอง)

**Files:**
- Modify: `parking-app/lib/round-payment.js` (`byDoc` รวมลูกค้าที่มีเฉพาะ `urgentExtras`), `parking-app/lib/customer-days.js`, `parking-app/lib/ticket-report.js`
- Test: `parking-app/tests/round-payment.mock.mjs`, `parking-app/tests/ticket-report.mock.mjs`

**Interfaces:**
- Consumes: Task 2 `assignTickets`
- Produces: ลูกค้าที่ไม่มีการจองวันนั้นแต่มี Urgent extra ในรอบ R ลาน L: ตั๋วเก่าสุดตามจำนวน extra ลงช่อง `{startTime: R, lot: L, booked: 0, paid: 1, extra: 0}` ที่เหลือเป็น walkins ตามเวลาตี

- [ ] **Step 1:** เขียนเทสต์ชื่อ `คนไม่จองที่คนตรวจกดพบรถ ตั๋วลงลานและรอบที่กด` (ตั๋ว 1 ใบตี 08:05, Urgent extra รอบ 07 ลาน 5 → รอบ 07 ลาน 5 = 1 และ walkins ว่าง; ไม่มี extra → walkins 1 รอบ 07)
- [ ] **Step 2:** รันต้อง FAIL, **Step 3:** implement, **Step 4:** รันทุกเทสต์ผ่าน, **Step 5:** แจ้งผู้ใช้ commit

### Task 4: ข้อมูลสำหรับหน้าคนตรวจ + การเก็บตัวเลข

**Files:**
- Modify: `parking-app/lib/sheets.js` (`getDashboardData` ส่วน `roundPayment.groups` ~บรรทัด 2627 และเพิ่ม `roundPayment.unbooked`; `getRoundDaysData`/`getTicketDayRows` ส่ง `rounds` ผ่านตามที่ Task 2 ต้องการ), `parking-app/lib/field-round-view.js`
- Test: `parking-app/tests/field-round-view.mock.mjs`

**Interfaces:**
- Consumes: Task 2–3
- Produces: แต่ละ group ใน `roundPayment.groups` มี `excessTickets: number` = ตั๋ว `leftover` ของวันนี้ที่ `assignTickets` วางไว้ที่ group นี้ (นับเฉพาะตั๋วที่ตีวันนี้ ตั๋วสต็อกจากเมื่อวานไม่ขึ้นป้าย); `roundPayment.unbooked: [{ docId, customer, tickets, times: string[] }]` = คนไม่มีการจองวันนี้ที่มีตั๋ว `leftover` ในช่วงรอบปัจจุบัน และยังไม่มี Urgent extra ในรอบนี้; `buildFieldRows` คืน `row.excessTickets` และ `row.excessTag` (`"ตั๋วเกิน N"` หรือ `""`); ฟังก์ชันใหม่ `buildUnbookedRows(unbooked) => [{ key, docId, customer, tickets, tag: "ไม่ได้จอง", timesText }]`
- Freeze (Rules ข้อ 6): ใน `parking-app/pages/api/admin/follow-up.js` และ `lot-usage.js` ให้ข้อมูลที่เก็บถาวร (archive) ชนะข้อมูลสดเมื่อมีวันนั้นอยู่แล้ว (กลับกับตอนนี้)

- [ ] **Step 1:** เขียนเทสต์ใน `field-round-view.mock.mjs`: group ที่ `excessTickets=2` → `excessTag` = `"ตั๋วเกิน 2"`, ศูนย์ → `""`; `buildUnbookedRows` เรียงตามเวลาตี
- [ ] **Step 2:** รันต้อง FAIL, **Step 3:** implement (ใช้ `assignTickets` เดียวกับรายงาน ห้ามเขียนกติกาซ้ำ), **Step 4:** รันทุกเทสต์ผ่าน
- [ ] **Step 5:** เขียนสคริปต์อ่านอย่างเดียวใน scratchpad รันกับข้อมูลจริงวันที่ 14/12 ต้องได้: ผลรวมตั๋วต่อวัน = ตั๋วที่ตี (237), รอบ 07 ลาน 5 ของ 660/686 ยัง 4; แจ้งผู้ใช้ commit

### Task 5: หน้าจอคนตรวจ

**Files:**
- Modify: `parking-app/components/FieldRoundInspection.js` (แถวลูกค้า ~บรรทัด 150–185, ท้ายรายการ)
- Test: ดูด้วยตาด้วยเบราว์เซอร์ (ไม่มีเทสต์คอมโพเนนต์ในโปรเจกต์)

**Interfaces:**
- Consumes: `row.excessTag`, `buildUnbookedRows`, `roundPayment.unbooked`
- Behavior: tag `ตั๋วเกิน N` ต่อท้ายชื่อในแถวเดิม (สไตล์ `fr-tag`); แถวไม่จองอยู่ท้ายรายการ มี tag `ไม่ได้จอง` กดแล้วเปิดตัวเลือกลาน+ช่อง (ใช้ picker เดิมของ ➕ ส่งไป `POST /api/inspection-extra {action:"add", customer, lot, slot}`) เมื่อสำเร็จแถวหายจากรายการ; แถวปกติหน้าตาเหมือนเดิมทุกอย่าง

- [ ] **Step 1:** ใช้ `preview_start` ดูหน้า `/mobile` ด้วยข้อมูลจำลองหรือบัญชีทดสอบ (ห้ามกดบันทึกลงชีตจริง)
- [ ] **Step 2:** implement ตาม Behavior, **Step 3:** ตรวจ 3 กรณี: ไม่มีตั๋วเกิน (หน้าเดิม), มีตั๋วเกิน (tag), มีคนไม่จอง (แถวท้าย + picker)
- [ ] **Step 4:** `npm run build` ใน `parking-app` ต้อง exit 0, แจ้งผู้ใช้ commit

### Task 6: ข้อความรายงาน และตรวจก่อนปล่อย

**Files:**
- Modify: `parking-app/components/TicketReport.js` (ข้อความท้ายตาราง ~บรรทัด 135), `docs/pending-changes.md`

- [ ] **Step 1:** แก้ข้อความท้ายตารางให้ตรงกติกา (ตั๋วของคนจองอยู่ในรอบที่จอง; คนไม่จองตามเวลาตี) และเมื่อรอบที่จองถูกคลุมด้วยตั๋วเมื่อวานให้แสดง "ใช้ตั๋วเมื่อวาน" แทนเลข 0 ในช่องนั้น
- [ ] **Step 2:** รันทุกไฟล์ใน `tests/` + `npm run build` + สคริปต์ตรวจข้อมูลจริง 12–14/12 เทียบก่อน/หลัง (ยอดรวมต้องเท่าเดิม: 12/12 = 228, 14/12 = 237)
- [ ] **Step 3:** เพิ่มรายการใน `docs/pending-changes.md`: ตัวเลขวันที่ 10–14 ที่เก็บถาวรก่อนวันปล่อยเป็น logic เก่า ต้องตัดสินใจว่าจะเก็บใหม่หรือไม่ + แจ้งฝ่ายบัญชี
- [ ] **Step 4:** แจ้งผู้ใช้ commit และ push เอง

## Self-review

- Rules 1–6 ครอบด้วย Task 1 (ข้อ 3), 2 (ข้อ 1, 2, 4), 3 (ข้อ 5), 4 (ข้อ 6 และข้อมูลหน้าจอ), 5 (หน้าจอ), 6 (ข้อความ + ตรวจ)
- ข้อ 14 (เจอรถคนละลาน) ตั้งใจไม่แก้
- ชื่อ/ฟิลด์ที่ใช้ข้ามงาน: `usedFromTickets`, `coveredExtra`, `rounds`, `assignTickets`, `excessTickets`, `excessTag`, `buildUnbookedRows`, `roundPayment.unbooked`
