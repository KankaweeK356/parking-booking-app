// ทดสอบตัวสร้างข้อมูลหน้า "ติดตามลูกค้าและงานจัดพื้นที่"
// รัน: node tests/follow-up.mock.mjs
import assert from "node:assert/strict";
import { buildCustomerFollowUp, buildStaffFollowUp, normalizeFollowUpRange, paymentOutcome } from "../lib/follow-up.js";

let passed = 0;
function test(name, fn) { fn(); passed += 1; console.log(`ok - ${name}`); }
const bkk = (iso) => new Date(`${iso}+07:00`).toISOString();

test("ช่วงวันที่: เลือกได้ถึงเมื่อวานเท่านั้น", () => {
  const ok = normalizeFollowUpRange({ from: "2026-12-07", to: "2026-12-07", currentOperationalDate: "2026-12-08" });
  assert.equal(ok.maxDate, "2026-12-07");
  assert.throws(() => normalizeFollowUpRange({ from: "2026-12-08", to: "2026-12-08", currentOperationalDate: "2026-12-08" }), /ปิดแล้ว/);
});

test("ช่วงวันที่: ไม่ก่อน 2026-11-16, ไม่เกิน 31 วัน, รูปแบบผิดถูกปฏิเสธ", () => {
  assert.throws(() => normalizeFollowUpRange({ from: "2026-11-15", to: "2026-11-20", currentOperationalDate: "2026-12-08" }), /2026-11-16/);
  assert.throws(() => normalizeFollowUpRange({ from: "2026-11-16", to: "2026-12-17", currentOperationalDate: "2027-01-01" }), /31/);
  assert.doesNotThrow(() => normalizeFollowUpRange({ from: "2026-11-16", to: "2026-12-16", currentOperationalDate: "2027-01-01" }));
  assert.throws(() => normalizeFollowUpRange({ from: "abc", to: "2026-12-01", currentOperationalDate: "2026-12-08" }));
  assert.throws(() => normalizeFollowUpRange({ from: "2026-12-05", to: "2026-12-01", currentOperationalDate: "2026-12-08" }));
});

test("สถานะตามผลการชำระ", () => {
  assert.equal(paymentOutcome({ booked: 10, paid: 0 }).key, "zero");
  assert.equal(paymentOutcome({ booked: 10, paid: 7 }).key, "less");
  assert.equal(paymentOutcome({ booked: 10, paid: 10 }).key, "equal");
  assert.equal(paymentOutcome({ booked: 10, paid: 12 }).key, "more");
  assert.equal(paymentOutcome({ booked: 0, paid: 0 }).key, "equal");
});

test("ลูกค้า: ขาดรวมนับเฉพาะวันที่จ่ายน้อยกว่า ไม่หักลบกับวันที่จ่ายเกิน", () => {
  const result = buildCustomerFollowUp([
    { date: "2026-12-01", docId: "D1", customerName: "A", booked: 10, paid: 7 },
    { date: "2026-12-02", docId: "D1", customerName: "A", booked: 10, paid: 13 },
    { date: "2026-12-03", docId: "D1", customerName: "A", booked: 10, paid: 0 },
    { date: "2026-12-01", docId: "D2", customerName: "B", booked: 5, paid: 5 },
  ]);
  const a = result.customers.find((c) => c.docId === "D1");
  assert.equal(a.shortfall, 13); // 3 + 0 + 10
  assert.deepEqual(a.counts, { less: 1, equal: 0, more: 1, zero: 1 });
  assert.equal(a.problemDays, 2);
  assert.equal(result.customers[0].docId, "D1"); // เรียงขาดมากสุดก่อน
  assert.equal(result.totals.shortfall, 13);
  assert.equal(result.totals.customerCount, 2);
  assert.deepEqual(a.days.map((d) => d.date), ["2026-12-01", "2026-12-02", "2026-12-03"]);
});

const log = (over) => ({
  createdAt: bkk("2026-12-01T12:00:00"), operationalDate: "2026-12-01", docId: "D1", customer: "A", lot: "A", startTime: "11:00",
  contractedSlots: 3, actualUsedSlots: 2, createdByEmployeeId: "E1", createdByName: "สมชาย", action: "", previousUsed: "", timing: "", ...over,
});

test("จัดพื้นที่: นับในรอบ/ย้อนหลัง/แก้ไข และแยกตามรอบและคน (แถวเก่าเติมค่าให้เอง)", () => {
  const logs = [
    log({ createdAt: bkk("2026-12-01T12:00:00") }), // ในรอบ ครั้งแรก
    log({ createdAt: bkk("2026-12-01T16:00:00"), actualUsedSlots: 1 }), // แก้ไข ย้อนหลัง
    log({ createdAt: bkk("2026-12-01T20:00:00"), startTime: "15:00", createdByEmployeeId: "E2", createdByName: "สมหญิง" }), // ย้อนหลัง ครั้งแรก
    log({ createdAt: bkk("2026-11-20T12:00:00"), operationalDate: "2026-11-20" }), // นอกช่วง
  ];
  const result = buildStaffFollowUp(logs, { from: "2026-12-01", to: "2026-12-01" });
  assert.deepEqual(result.team, { records: 3, first: 2, edits: 1, inRound: 1, backfill: 2, customers: 1 });
  const eleven = result.rounds.find((r) => r.startTime === "11:00");
  assert.deepEqual([eleven.records, eleven.inRound, eleven.backfill], [2, 1, 1]);
  assert.equal(result.rounds.length, 6);
  assert.equal(result.people[0].name, "สมชาย");
  assert.equal(result.people[0].records, 2);
  assert.equal(result.people[0].items[0].createdAt, bkk("2026-12-01T16:00:00")); // ใหม่สุดก่อน
});

test("จัดพื้นที่: ช่วงที่ไม่มีบันทึกไม่ error", () => {
  const result = buildStaffFollowUp([], { from: "2026-12-01", to: "2026-12-02" });
  assert.equal(result.team.records, 0);
  assert.deepEqual(result.people, []);
});

console.log(`\n${passed} tests passed`);
