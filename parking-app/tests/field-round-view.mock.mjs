import assert from "node:assert/strict";
import {
  buildFieldRows,
  buildUnbookedRows,
  canAddExtra,
  cancellableExtras,
  carryTagText,
  extractUnbookedForRound,
  freeSlotsForLot,
  groupForSlot,
  inspectionResult,
  inspectionTag,
  splitRowsForTab,
} from "../lib/field-round-view.js";
import { computeRoundPayments, roundStartMs } from "../lib/round-payment.js";
import { buildCustomerDays } from "../lib/customer-days.js";
import { buildTicketDays } from "../lib/ticket-report.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const base = { lot: "A", startTime: "07:00", isCurrentRound: true };
const groups = [
  { ...base, docId: "D2", customer: "บริษัท ข", contracted: 4, paid: 4, actualUsed: 4, inspectionCount: 0, slotNumbers: ["12", "13", "14", "15"], slotCodes: ["A12", "A13", "A14", "A15"], carryFrom: null, extraSlots: 0 },
  { ...base, docId: "D1", customer: "บริษัท ก", contracted: 4, paid: 2, actualUsed: 2, inspectionCount: 1, slotNumbers: ["3", "4", "5", "6"], slotCodes: ["A3", "A4", "A5", "A6"], carryFrom: null, extraSlots: 0 },
  { ...base, docId: "D3", customer: "บริษัท ค", contracted: 2, paid: 2, actualUsed: 2, inspectionCount: 2, slotNumbers: ["30", "31"], slotCodes: ["A30", "A31"], carryFrom: { startTime: "03:00", deficit: 1 }, extraSlots: 0 },
  { ...base, docId: "D9", customer: "ลานอื่น", lot: "B", contracted: 1, paid: 1, actualUsed: 1, slotNumbers: ["1"], slotCodes: ["B1"] },
  { ...base, docId: "D8", customer: "รอบเก่า", startTime: "03:00", isCurrentRound: false, contracted: 1, paid: 1, actualUsed: 1, slotNumbers: ["2"], slotCodes: ["A2"] },
];
const inspections = [
  { docId: "D1", lot: "A", startTime: "07:00", used: 2, checkedAt: "t1" },
  { docId: "D3", lot: "A", startTime: "07:00", used: 2, checkedAt: "t2" },
  { docId: "D3", lot: "A", startTime: "07:00", used: 1, checkedAt: "t3" },
];

test("แถวเรียงตามเลขช่องน้อยสุด และเอาเฉพาะลาน/รอบปัจจุบัน", () => {
  const rows = buildFieldRows({ groups, inspections, lot: "A", startTime: "07:00" });
  assert.deepEqual(rows.map((row) => row.docId), ["D1", "D2", "D3"]);
});

test("เลขช่องเรียงแบบตัวเลข (3 มาก่อน 12 ไม่ใช่ตามตัวอักษร)", () => {
  const rows = buildFieldRows({ groups, inspections, lot: "A", startTime: "07:00" });
  assert.equal(rows[0].minSlotNumber, 3);
  assert.equal(rows[1].minSlotNumber, 12);
});

test("ประเภทแถว: จ่ายครบไม่มีค้าง = 1, จ่ายไม่เท่าจอง = 2, มีป้ายค้างตั๋ว = 2", () => {
  const rows = buildFieldRows({ groups, inspections, lot: "A", startTime: "07:00" });
  const byDoc = Object.fromEntries(rows.map((row) => [row.docId, row.rowType]));
  assert.deepEqual(byDoc, { D1: 2, D2: 1, D3: 2 });
});

test("ป้ายค้างตั๋วแสดงจำนวนและรอบ ไม่ติดลบ", () => {
  assert.equal(carryTagText({ startTime: "03:00", deficit: 1 }), "ค้างตั๋ว 1 จากรอบ 03:00");
  assert.equal(carryTagText({ startTime: "03:00", deficit: 0 }), "");
  assert.equal(carryTagText(null), "");
});

test("แท็บครั้งที่ 1: ที่ตรวจแล้วอยู่ล่าง ยังไม่ตรวจอยู่บน", () => {
  const rows = buildFieldRows({ groups, inspections, lot: "A", startTime: "07:00" });
  const tab1 = splitRowsForTab(rows, 1);
  assert.deepEqual(tab1.pending.map((row) => row.docId), ["D2"]);
  assert.deepEqual(tab1.done.map((row) => row.docId), ["D1", "D3"]);
});

test("แท็บครั้งที่ 2: เหลือแถวที่ตรวจไม่ถึง 2 ครั้ง และเห็นผลครั้งที่ 1", () => {
  const rows = buildFieldRows({ groups, inspections, lot: "A", startTime: "07:00" });
  const tab2 = splitRowsForTab(rows, 2);
  assert.deepEqual(tab2.pending.map((row) => row.docId), ["D1", "D2"]);
  assert.deepEqual(tab2.done.map((row) => row.docId), ["D3"]);
  const d1 = rows.find((row) => row.docId === "D1");
  assert.deepEqual(inspectionResult(d1, 1), { used: 2, checkedAt: "t1" });
  assert.equal(inspectionResult(d1, 2), null);
});

test("ครั้งหลังสุดของรอบเป็นผลที่ใช้ (ครั้งที่ 2 ของ D3 = 1)", () => {
  const rows = buildFieldRows({ groups, inspections, lot: "A", startTime: "07:00" });
  const d3 = rows.find((row) => row.docId === "D3");
  assert.deepEqual(inspectionResult(d3, 2), { used: 1, checkedAt: "t3" });
});

test("ป้ายตรวจครั้งที่ N ✓ มีเมื่อตรวจแล้วเท่านั้น", () => {
  assert.equal(inspectionTag(0), "");
  assert.equal(inspectionTag(1), "ตรวจครั้งที่ 1 ✓");
  assert.equal(inspectionTag(2), "ตรวจครั้งที่ 2 ✓");
});

test("หา group จากรหัสช่อง รวมช่องที่ถูกปล่อยว่างแล้ว", () => {
  assert.equal(groupForSlot(groups, "A5", "A", "07:00").docId, "D1");
  assert.equal(groupForSlot(groups, "A99", "A", "07:00"), null);
  assert.equal(groupForSlot(groups, "A2", "A", "07:00"), null);
});

test("ช่องว่างสำหรับปุ่ม +: เฉพาะลานเดียวกัน ไม่ปิด ไม่ใช่ถนน ไม่มีรถ เรียงเลขช่อง", () => {
  const slots = [
    { code: "A10", lot: "A", number: "10" },
    { code: "A2", lot: "A", number: "2" },
    { code: "A3", lot: "A", number: "3", isClosed: true },
    { code: "A4", lot: "A", number: "4", isRoad: true },
    { code: "A5", lot: "A", number: "5" },
    { code: "B1", lot: "B", number: "1" },
  ];
  const bookings = [{ slot: "A5", startTime: "07:00" }, { slot: "A10", startTime: "11:00" }];
  const free = freeSlotsForLot({ slots, bookings, lot: "A", startTime: "07:00" });
  assert.deepEqual(free.map((slot) => slot.code), ["A2", "A10"]);
});

test("ลานเต็ม = ไม่มีช่องว่างให้เลือก", () => {
  const slots = [{ code: "A1", lot: "A", number: "1" }];
  const free = freeSlotsForLot({ slots, bookings: [{ slot: "A1", startTime: "07:00" }], lot: "A", startTime: "07:00" });
  assert.equal(free.length, 0);
});

test("+ ได้เมื่อใช้จริงเต็มจำนวนจองเท่านั้น", () => {
  assert.equal(canAddExtra({ actualUsed: 4, contracted: 4 }), true);
  assert.equal(canAddExtra({ actualUsed: 3, contracted: 4 }), false);
  assert.equal(canAddExtra(null), false);
});

test("จัดพื้นที่ยกเลิกได้เฉพาะช่องที่ตัวเองเพิ่ม ส่วนแอดมินยกเลิกได้ทั้งหมด", () => {
  const row = { docId: "D1", lot: "A" };
  const extras = [
    { docId: "D1", lot: "A", startTime: "07:00", rowNumber: 1, createdByEmployeeId: "E1" },
    { docId: "D1", lot: "A", startTime: "07:00", rowNumber: 2, createdByEmployeeId: "E2" },
    { docId: "D1", lot: "A", startTime: "11:00", rowNumber: 3, createdByEmployeeId: "E1" },
    { docId: "D2", lot: "A", startTime: "07:00", rowNumber: 4, createdByEmployeeId: "E1" },
  ];
  const field = cancellableExtras({ extras, row, startTime: "07:00", employeeId: "E1", role: "Field" });
  assert.deepEqual(field.map((extra) => extra.rowNumber), [1]);
  const admin = cancellableExtras({ extras, row, startTime: "07:00", employeeId: "E9", role: "Admin" });
  assert.deepEqual(admin.map((extra) => extra.rowNumber), [1, 2]);
});

test("ไม่มีข้อมูล = ไม่พัง", () => {
  assert.deepEqual(buildFieldRows({ lot: "A", startTime: "07:00" }), []);
  assert.deepEqual(splitRowsForTab([], 1), { pending: [], done: [] });
});

test("ป้ายตั๋วเกิน: excessTickets=2 → 'ตั๋วเกิน 2', 0 หรือไม่มี → ''", () => {
  const rows = buildFieldRows({
    groups: [
      { ...base, docId: "E1", customer: "ก", contracted: 1, paid: 1, actualUsed: 1, excessTickets: 2, slotNumbers: ["1"], slotCodes: ["A1"] },
      { ...base, docId: "E2", customer: "ข", contracted: 1, paid: 1, actualUsed: 1, excessTickets: 0, slotNumbers: ["2"], slotCodes: ["A2"] },
      { ...base, docId: "E3", customer: "ค", contracted: 1, paid: 1, actualUsed: 1, slotNumbers: ["3"], slotCodes: ["A3"] },
    ],
    lot: "A",
    startTime: "07:00",
  });
  assert.deepEqual(rows.map((r) => [r.docId, r.excessTickets, r.excessTag]), [
    ["E1", 2, "ตั๋วเกิน 2"],
    ["E2", 0, ""],
    ["E3", 0, ""],
  ]);
});

test("buildUnbookedRows เรียงตามเวลาตีและติดป้าย 'ไม่ได้จอง'", () => {
  const rows = buildUnbookedRows([
    { docId: "U2", customer: "นายข", tickets: 2, times: ["09:15", "09:40"] },
    { docId: "U1", customer: "นายก", tickets: 1, times: ["07:20"] },
  ]);
  assert.deepEqual(rows, [
    { key: "U1", docId: "U1", customer: "นายก", tickets: 1, tag: "ไม่ได้จอง", timesText: "07:20" },
    { key: "U2", docId: "U2", customer: "นายข", tickets: 2, tag: "ไม่ได้จอง", timesText: "09:15, 09:40" },
  ]);
  assert.deepEqual(buildUnbookedRows([]), []);
});

test("คนไม่จองที่มีตั๋ว 2 ใบ: กดพบรถคันแรกแล้วแถวยังอยู่เหลือ 1 ใบ กดคันที่สองถึงหาย", () => {
  const date = "2026-12-14";
  const nowMs = roundStartMs(date, "07:00") + 2 * 3600 * 1000;
  const tickets = [
    { docId: "U1", ms: roundStartMs(date, "07:00") + 65 * 60000, quantity: 1 }, // 08:05
    { docId: "U1", ms: roundStartMs(date, "07:00") + 70 * 60000, quantity: 1 }, // 08:10
  ];
  const names = new Map([["U1", "นายยู"]]);

  const runFor = (urgentExtras) => {
    const rp = computeRoundPayments({ operationalDate: date, nowMs, bookings: [], tickets, urgentExtras });
    const customerDays = buildCustomerDays({ date, groups: rp.groups });
    const ticketDays = buildTicketDays({ date, customers: customerDays, tickets, names });
    return extractUnbookedForRound({ ticketDays, customerDays, currentRoundTime: "07:00" });
  };

  assert.deepEqual(runFor([]), [{ docId: "U1", customer: "นายยู", tickets: 2, times: ["08:05", "08:10"] }]);
  assert.deepEqual(runFor([{ docId: "U1", customer: "นายยู", lot: "L5", startTime: "07:00" }]), [{ docId: "U1", customer: "นายยู", tickets: 1, times: ["08:10"] }]);
  assert.deepEqual(runFor([
    { docId: "U1", customer: "นายยู", lot: "L5", startTime: "07:00" },
    { docId: "U1", customer: "นายยู", lot: "L5", startTime: "07:00" },
  ]), []);
});

console.log(`\n${passed} tests passed`);
