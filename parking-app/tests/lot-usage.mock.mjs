import assert from "node:assert/strict";
import { buildLotUsage, usageLevel } from "../lib/lot-usage.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const slotCountByLot = { A: 10, B: 20 };
const group = (over) => ({ docId: "D1", customer: "ก", lot: "A", startTime: "07:00", contracted: 4, paid: 4, actualUsed: 4, deficit: 0, onSiteExtra: 0, extraSlots: 0, ticketsDuringRound: 0, ...over });

test("เกณฑ์สี: ≥80 แดง, 50–80 เหลือง, <50 เขียว", () => {
  assert.equal(usageLevel(80), "high");
  assert.equal(usageLevel(79.9), "medium");
  assert.equal(usageLevel(50), "medium");
  assert.equal(usageLevel(49.9), "low");
});

test("อัตราการใช้ = ใช้จริง ÷ ช่องทั้งหมดของลาน (ไม่ใช่ ÷ ยอดจอง)", () => {
  const days = [{ date: "2026-12-10", groups: [group({ actualUsed: 5, contracted: 6 })], extras: [], inspectedKeys: ["A::07:00"] }];
  const result = buildLotUsage({ days, slotCountByLot });
  const lotA = result.lots.find((lot) => lot.lot === "A");
  assert.equal(lotA.used, 5);
  assert.equal(lotA.capacity, 10);
  assert.equal(lotA.pct, 50);
});

test("รอบที่ไม่มีผลตรวจไม่นับ (ไม่ใช่ 0) และนับ coverage", () => {
  const days = [{ date: "2026-12-10", groups: [group({ actualUsed: 5 }), group({ startTime: "11:00", actualUsed: 9 })], extras: [], inspectedKeys: ["A::07:00"] }];
  const result = buildLotUsage({ days, slotCountByLot });
  const lotA = result.lots.find((lot) => lot.lot === "A");
  assert.equal(lotA.roundsWithData, 1);
  assert.equal(lotA.roundsTotal, 6);
  assert.equal(lotA.used, 5);
  assert.equal(lotA.capacity, 10);
  assert.equal(result.coverage.withData, 1);
  assert.equal(result.coverage.total, 12);
  assert.equal(lotA.rounds.find((round) => round.startTime === "11:00").hasData, false);
  assert.equal(result.lots.find((lot) => lot.lot === "B").hasData, false);
});

test("หลายวัน: ตัวเลขหลักเป็นผลรวมตั๋ว พร้อมค่าเฉลี่ยต่อรอบ", () => {
  const days = [
    { date: "2026-12-10", groups: [group({ actualUsed: 8 })], extras: [], inspectedKeys: ["A::07:00"] },
    { date: "2026-12-11", groups: [group({ actualUsed: 6 })], extras: [], inspectedKeys: ["A::07:00"] },
  ];
  const lotA = buildLotUsage({ days, slotCountByLot }).lots.find((lot) => lot.lot === "A");
  assert.equal(lotA.used, 14);
  assert.equal(lotA.capacity, 20);
  assert.equal(lotA.pct, 70);
  assert.equal(lotA.avgPerRound, 7);
});

test("ช่องเพิ่ม (กด +) นับเป็นการใช้งานเพิ่ม", () => {
  const days = [{ date: "2026-12-10", groups: [group({ actualUsed: 4 })], extras: [{ lot: "A", startTime: "07:00", docId: "D1", customer: "ก" }], inspectedKeys: ["A::07:00"] }];
  const lotA = buildLotUsage({ days, slotCountByLot }).lots.find((lot) => lot.lot === "A");
  assert.equal(lotA.used, 5);
  const customer = lotA.customers.find((item) => item.docId === "D1");
  assert.equal(customer.extra, 1);
  assert.equal(customer.used, 5);
});

test("รายลูกค้า: จอง | จ่าย | ใช้จริง และบันทึกค้างตั๋ว", () => {
  const days = [{ date: "2026-12-10", groups: [group({ contracted: 4, paid: 3, actualUsed: 4, deficit: 1 })], extras: [], inspectedKeys: ["A::07:00"] }];
  const customer = buildLotUsage({ days, slotCountByLot }).lots[0].customers[0];
  assert.deepEqual([customer.booked, customer.paid, customer.used, customer.carryTickets, customer.carryRounds], [4, 3, 4, 1, 1]);
});

test("สรุป: ลานแน่นสุด ลานว่างสุด รอบแน่นสุด", () => {
  const days = [{
    date: "2026-12-10",
    groups: [group({ lot: "A", actualUsed: 9 }), group({ lot: "B", docId: "D2", actualUsed: 4 }), group({ lot: "A", startTime: "11:00", actualUsed: 2 })],
    extras: [],
    inspectedKeys: ["A::07:00", "B::07:00", "A::11:00"],
  }];
  const { summary } = buildLotUsage({ days, slotCountByLot });
  assert.equal(summary.busiestLot, "A");
  assert.equal(summary.emptiestLot, "B");
  assert.equal(summary.busiestRound, "07:00");
});

test("ไม่มีข้อมูลเลย = summary เป็น null ไม่พัง", () => {
  const result = buildLotUsage({ days: [], slotCountByLot });
  assert.equal(result.summary, null);
  assert.equal(result.coverage.withData, 0);
});

test("รายลูกค้า: ใช้ usedFromTickets ไม่นับตั๋วที่คืนไปแล้วซ้ำ", () => {
  const days = [{
    date: "2026-12-10",
    groups: [
      group({ startTime: "07:00", contracted: 1, paid: 1, actualUsed: 0, usedFromTickets: 0 }),
      group({ startTime: "15:00", contracted: 1, paid: 1, actualUsed: 1, usedFromTickets: 1 }),
    ],
    extras: [],
    inspectedKeys: ["A::07:00", "A::15:00"],
  }];
  const customer = buildLotUsage({ days, slotCountByLot }).lots[0].customers[0];
  assert.deepEqual([customer.booked, customer.paid, customer.used], [2, 1, 1]);
});

console.log(`\n${passed} tests passed`);
