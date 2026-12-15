// ทดสอบตัวคำนวณสิทธิ์ตั๋วรายรอบ ด้วยข้อมูลจำลอง (ไม่แตะชีตจริง)
// รัน: node tests/round-payment.mock.mjs
import assert from "node:assert/strict";
import { computeRoundPayments } from "../lib/round-payment.js";

const DAY = "2026-12-10";
const bkk = (day, hour, minute = 0, second = 0) => Date.UTC(2026, 11, day, hour - 7, minute, second);
const sortBookings = (list) => [...list].sort((a, b) => String(a.lot).localeCompare(String(b.lot)) || a.slotNo - b.slotNo);
let row = 1;
function bookings(docId, lot, count, startTime, customer = docId) {
  return Array.from({ length: count }, (_, i) => ({ rowNumber: row++, docId, customer, lot, slot: `${lot}-${i + 1}`, slotNo: i + 1, startTime }));
}
const ticket = (docId, ms, quantity) => ({ docId, ms, quantity });
const log = (docId, lot, startTime, used, createdAt) => ({ docId, customer: docId, lot, startTime, actualUsedSlots: used, createdAt, operationalDate: DAY });
const urgent = (docId, lot, startTime) => ({ docId, customer: docId, lot, startTime });
function run(extra) {
  return computeRoundPayments({ operationalDate: DAY, sortBookings, ...extra });
}
function group(result, docId, startTime, lot) {
  return result.groups.find((g) => g.docId === docId && g.startTime === startTime && (!lot || g.lot === lot));
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log(`ok   ${name}`); }
  catch (error) { console.error(`FAIL ${name}\n     ${error.message}`); process.exitCode = 1; }
}

const A07 = () => bookings("A", "L5", 4, "07:00");
const A11 = () => bookings("A", "L5", 4, "11:00");

test("จ่ายก่อนรอบ 4 ใบ จอง 4 → รอบ 07:00 จ่าย 4/4", () => {
  const r = run({ nowMs: bkk(10, 7, 30), bookings: A07(), tickets: [ticket("A", bkk(10, 6, 30), 4)] });
  assert.equal(group(r, "A", "07:00").paid, 4);
  assert.equal(group(r, "A", "07:00").contracted, 4);
});

test("เส้นทางหลัก: เพิ่มช่อง 1 ซื้อ 4 ใบระหว่างรอบ → รอบ 11:00 จ่าย 3/4 ไม่ค้างตั๋ว", () => {
  const r = run({
    nowMs: bkk(10, 11, 5),
    bookings: [...A07(), ...A11()],
    tickets: [ticket("A", bkk(10, 6, 30), 4), ticket("A", bkk(10, 10, 20), 4)],
    urgentExtras: [urgent("A", "L5", "07:00")],
    inspectionLogs: [log("A", "L5", "07:00", 4, "2026-12-10T02:40:00.000Z")],
  });
  assert.equal(group(r, "A", "11:00").paid, 3);
  assert.equal(group(r, "A", "07:00").deficit, 0);
  assert.equal(group(r, "A", "11:00").carryFrom, null);
});

test("เพิ่มช่อง 1 ไม่ซื้อเลยระหว่างรอบ → รอบ 11:00 จ่าย 0 และค้างตั๋ว 1 จากรอบ 07:00", () => {
  const r = run({
    nowMs: bkk(10, 11, 5),
    bookings: [...A07(), ...A11()],
    tickets: [ticket("A", bkk(10, 6, 30), 4)],
    urgentExtras: [urgent("A", "L5", "07:00")],
  });
  assert.equal(group(r, "A", "11:00").paid, 0);
  assert.equal(group(r, "A", "07:00").deficit, 1);
  assert.deepEqual(group(r, "A", "11:00").carryFrom, { startTime: "07:00", deficit: 1 });
});

test("ซื้อ 5 ใบระหว่างรอบ หัก 1 → รอบ 11:00 จ่าย 4/4", () => {
  const r = run({
    nowMs: bkk(10, 11, 5),
    bookings: [...A07(), ...A11()],
    tickets: [ticket("A", bkk(10, 6, 30), 4), ticket("A", bkk(10, 10, 20), 5)],
    urgentExtras: [urgent("A", "L5", "07:00")],
  });
  assert.equal(group(r, "A", "11:00").paid, 4);
});

test("จ่ายล่วงหน้า 5 ใบก่อน 07:00 ครอบคลุมช่องเพิ่ม → ไม่ค้างตั๋ว", () => {
  const r = run({
    nowMs: bkk(10, 11, 5),
    bookings: [...A07(), ...A11()],
    tickets: [ticket("A", bkk(10, 6, 30), 5)],
    urgentExtras: [urgent("A", "L5", "07:00")],
  });
  assert.equal(group(r, "A", "07:00").deficit, 0);
  assert.equal(group(r, "A", "11:00").paid, 0);
});

test("จ่าย 3 จอง 4 ตรวจเจอ 4 คัน ใช้เกินสิทธิ์ 1 หักจากตั๋วที่ซื้อระหว่างรอบ", () => {
  const r = run({
    nowMs: bkk(10, 11, 5),
    bookings: [...A07(), ...A11()],
    tickets: [ticket("A", bkk(10, 6, 30), 3), ticket("A", bkk(10, 9, 0), 4)],
    inspectionLogs: [log("A", "L5", "07:00", 4, "2026-12-10T02:40:00.000Z")],
  });
  assert.equal(group(r, "A", "07:00").paid, 3);
  assert.equal(group(r, "A", "07:00").actualUsed, 4);
  assert.equal(group(r, "A", "11:00").paid, 3);
});

test("ตรวจพบรถน้อยกว่าที่จ่าย: ตั๋วส่วนที่คนตรวจบันทึกว่าไม่ใช้ คืนเข้า pool ไปรอบหน้า", () => {
  const r = run({
    nowMs: bkk(10, 11, 5),
    bookings: [...A07(), ...A11()],
    tickets: [ticket("A", bkk(10, 6, 30), 4)],
    inspectionLogs: [log("A", "L5", "07:00", 2, "2026-12-10T02:40:00.000Z")],
  });
  assert.equal(group(r, "A", "07:00").paid, 4);
  assert.equal(group(r, "A", "07:00").actualUsed, 2);
  assert.equal(group(r, "A", "07:00").usedFromTickets, 2);
  assert.equal(group(r, "A", "11:00").paid, 2);
});

test("ซื้อล่วงหน้า 36 ใบ จอง 6 ช่องทุกรอบ → ทุกรอบจ่าย 6 (รอบที่ยังไม่ถึงคำนวณ ณ ตอนนี้)", () => {
  const all = ["07:00", "11:00", "15:00", "19:00", "23:00", "03:00"].flatMap((t) => bookings("B", "L1", 6, t));
  const r = run({ nowMs: bkk(10, 8, 0), bookings: all, tickets: [ticket("B", bkk(10, 6, 0), 36)] });
  ["07:00", "11:00", "15:00", "19:00", "23:00", "03:00"].forEach((t) => assert.equal(group(r, "B", t).paid, 6, t));
});

test("กดอัปเดตตอนไหนก็ได้ผลรอบ 07:00 เท่ากัน", () => {
  const base = { bookings: A07(), tickets: [ticket("A", bkk(10, 6, 30), 4)] };
  assert.equal(group(run({ ...base, nowMs: bkk(10, 7, 1) }), "A", "07:00").paid, 4);
  assert.equal(group(run({ ...base, nowMs: bkk(10, 9, 59) }), "A", "07:00").paid, 4);
  assert.equal(group(run({ ...base, nowMs: bkk(10, 11, 30) }), "A", "07:00").paid, 4);
});

test("ลูกค้า 2 ลานในรอบเดียวกัน จ่าย 4 แบ่งตามลำดับลาน (L1 ได้ 3, L2 ได้ 1)", () => {
  const r = run({
    nowMs: bkk(10, 7, 30),
    bookings: [...bookings("C", "L1", 3, "07:00"), ...bookings("C", "L2", 3, "07:00")],
    tickets: [ticket("C", bkk(10, 6, 0), 4)],
  });
  assert.equal(group(r, "C", "07:00", "L1").paid, 3);
  assert.equal(group(r, "C", "07:00", "L2").paid, 1);
});

test("ตั๋วเวลา 10:59:59 นับให้รอบ 11:00 แต่ 11:00:00 ไม่นับ (เป็นของรอบถัดไป)", () => {
  const base = { nowMs: bkk(10, 12, 0), bookings: [...A07(), ...A11()] };
  const before = run({ ...base, tickets: [ticket("A", bkk(10, 10, 59, 59), 4)] });
  const after = run({ ...base, tickets: [ticket("A", bkk(10, 11, 0, 0), 4)] });
  assert.equal(group(before, "A", "11:00").paid, 4);
  assert.equal(group(after, "A", "11:00").paid, 0);
});

test("ข้ามคืน: ตั๋วช่วง 03:00-07:00 ยกไปรอบ 07:00 วันถัดไป หลังหักช่องเพิ่มของรอบ 03:00", () => {
  // คำนวณวันก่อนหน้า (2026-12-09) ณ เวลา 07:10 ของวันที่ 10
  const prevDay = computeRoundPayments({
    operationalDate: "2026-12-09",
    nowMs: bkk(10, 7, 10),
    sortBookings,
    bookings: bookings("D", "L3", 4, "03:00"),
    tickets: [ticket("D", bkk(10, 5, 0), 4)],
    urgentExtras: [urgent("D", "L3", "03:00")],
  });
  assert.equal(prevDay.carryOutByDoc.get("D"), 3);
  const today = run({ nowMs: bkk(10, 7, 10), bookings: bookings("D", "L3", 4, "07:00"), carryInByDoc: prevDay.carryOutByDoc });
  assert.equal(group(today, "D", "07:00").paid, 3);
});

test("ข้ามคืน: ค้างตั๋วของรอบ 03:00 ส่งต่อไปแสดงในรอบ 07:00", () => {
  const prevDay = computeRoundPayments({
    operationalDate: "2026-12-09",
    nowMs: bkk(10, 7, 10),
    sortBookings,
    bookings: bookings("D", "L3", 4, "03:00"),
    urgentExtras: [urgent("D", "L3", "03:00")],
  });
  assert.deepEqual(prevDay.carryDeficitOutByDoc.get("D"), { startTime: "03:00", deficit: 1 });
  const today = run({ nowMs: bkk(10, 7, 10), bookings: bookings("D", "L3", 4, "07:00"), carryDeficitInByDoc: prevDay.carryDeficitOutByDoc });
  assert.deepEqual(group(today, "D", "07:00").carryFrom, { startTime: "03:00", deficit: 1 });
});

test("สถานะรายช่อง: จ่าย 3 จอง 4 → 3 ช่องแรก paid, ช่องที่ 4 unpaid", () => {
  const list = A07();
  const r = run({ nowMs: bkk(10, 7, 30), bookings: list, tickets: [ticket("A", bkk(10, 6, 0), 3)] });
  assert.deepEqual(list.map((b) => r.statusByBookingRow.get(b.rowNumber)), ["paid", "paid", "paid", "unpaid"]);
});

test("นับจำนวนครั้งที่ตรวจ และใช้ผลล่าสุด", () => {
  const r = run({
    nowMs: bkk(10, 9, 30),
    bookings: A07(),
    tickets: [ticket("A", bkk(10, 6, 0), 4)],
    inspectionLogs: [log("A", "L5", "07:00", 3, "2026-12-10T01:00:00.000Z"), log("A", "L5", "07:00", 4, "2026-12-10T02:10:00.000Z")],
  });
  const g = group(r, "A", "07:00");
  assert.equal(g.inspectionCount, 2);
  assert.equal(g.actualUsed, 4);
});

test("ตั๋วลูกค้าอื่นไม่ปนกัน และลูกค้าที่ไม่มีตั๋วได้ 0", () => {
  const r = run({
    nowMs: bkk(10, 7, 30),
    bookings: [...bookings("A", "L5", 2, "07:00"), ...bookings("Z", "L5", 2, "07:00")],
    tickets: [ticket("A", bkk(10, 6, 0), 2)],
  });
  assert.equal(group(r, "A", "07:00").paid, 2);
  assert.equal(group(r, "Z", "07:00").paid, 0);
});

test("ตั๋วที่มีจำนวนไม่ถูกต้อง (0/ติดลบ/ไม่ใช่ตัวเลข) ถูกข้าม", () => {
  const r = run({
    nowMs: bkk(10, 7, 30),
    bookings: bookings("A", "L5", 2, "07:00"),
    tickets: [ticket("A", bkk(10, 6, 0), 0), ticket("A", bkk(10, 6, 1), -3), ticket("A", bkk(10, 6, 2), Number.NaN), ticket("A", bkk(10, 6, 3), 1)],
  });
  assert.equal(group(r, "A", "07:00").paid, 1);
});

test("เซ็ตข้อมูลว่างไม่พัง", () => {
  const r = run({ nowMs: bkk(10, 7, 30) });
  assert.equal(r.groups.length, 0);
});

test("ตั๋วที่คนตรวจบันทึกว่าไม่ใช้ คืนให้รอบถัดไป", () => {
  const b = [...bookings("A", "L5", 1, "07:00"), ...bookings("A", "L5", 1, "15:00")];
  const withLog = run({
    nowMs: bkk(10, 16, 0),
    bookings: b,
    tickets: [ticket("A", bkk(10, 6, 30), 1)],
    inspectionLogs: [log("A", "L5", "07:00", 0, "2026-12-10T01:30:00.000Z")],
  });
  assert.equal(group(withLog, "A", "07:00").usedFromTickets, 0);
  assert.equal(group(withLog, "A", "15:00").paid, 1);
  assert.equal(group(withLog, "A", "15:00").usedFromTickets, 1);
  assert.equal(withLog.carryOutByDoc.get("A"), 0);

  const withoutLog = run({
    nowMs: bkk(10, 16, 0),
    bookings: b,
    tickets: [ticket("A", bkk(10, 6, 30), 1)],
  });
  assert.equal(group(withoutLog, "A", "07:00").paid, 1);
  assert.equal(group(withoutLog, "A", "07:00").usedFromTickets, 1);
  assert.equal(group(withoutLog, "A", "15:00").paid, 0);
});

test("คนตรวจบันทึก 0 แล้วรถมาทีหลัง แก้เป็น 1 ตั๋วกลับมาที่รอบเดิม", () => {
  const b = [...bookings("A", "L5", 1, "07:00"), ...bookings("A", "L5", 1, "15:00")];
  const r = run({
    nowMs: bkk(10, 16, 0),
    bookings: b,
    tickets: [ticket("A", bkk(10, 6, 30), 1)],
    inspectionLogs: [
      log("A", "L5", "07:00", 0, "2026-12-10T01:00:00.000Z"),
      log("A", "L5", "07:00", 1, "2026-12-10T02:00:00.000Z"),
    ],
  });
  assert.equal(group(r, "A", "07:00").usedFromTickets, 1);
  assert.equal(group(r, "A", "15:00").paid, 0);
});

test("คนไม่จองที่คนตรวจกดพบรถ (มีเฉพาะ urgentExtras) หักตั๋วลงรอบ/ลานนั้น", () => {
  const r = run({
    nowMs: bkk(10, 9, 0),
    bookings: [],
    tickets: [ticket("U1", bkk(10, 8, 5), 1)],
    urgentExtras: [urgent("U1", "L5", "07:00")],
  });
  const g = group(r, "U1", "07:00", "L5");
  assert.ok(g);
  assert.equal(g.contracted, 0);
  assert.equal(g.extraSlots, 1);
  assert.equal(g.coveredExtra, 1);
  assert.equal(r.carryOutByDoc.get("U1"), 0);
});

console.log(`\n${passed} tests passed`);
