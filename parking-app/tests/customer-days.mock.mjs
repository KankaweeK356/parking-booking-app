import assert from "node:assert/strict";
import { buildCustomerArchiveRows, buildCustomerDays, buildInspectionCoverage, legacyCustomerDays, parseCustomerArchiveRows, recordedCustomerDays, summarizeCustomers } from "../lib/customer-days.js";
import { attachTickets } from "../lib/ticket-report.js";
import { computeRoundPayments, roundStartMs } from "../lib/round-payment.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const group = (over) => ({ docId: "D1", customer: "ก", lot: "A", startTime: "07:00", contracted: 4, paid: 1, actualUsed: 1, hasOverride: false, onSiteExtra: 0, ticketsDuringRound: 0, ...over });

test("จ่ายช้า = ตั๋วที่ซื้อระหว่างรอบและใช้ครอบช่องที่จอดเกินสิทธิ์ · ยังขาด = จอง − ก่อนรอบ − ช้า", () => {
  const [row] = buildCustomerDays({ date: "2026-12-11", groups: [group({ hasOverride: true, actualUsed: 4, onSiteExtra: 3, ticketsDuringRound: 2 })] });
  assert.deepEqual([row.booked, row.paid, row.late, row.short, row.noTicket, row.carsSeen], [4, 1, 2, 1, false, true]);
});

test("ลูกค้าหลายลานในรอบเดียว นับตั๋วระหว่างรอบครั้งเดียว", () => {
  const shared = { onSiteExtra: 2, ticketsDuringRound: 2, hasOverride: true };
  const [row] = buildCustomerDays({ date: "2026-12-11", groups: [group({ ...shared, lot: "A", contracted: 2, paid: 0, actualUsed: 1 }), group({ ...shared, lot: "B", contracted: 2, paid: 0, actualUsed: 1 })] });
  assert.deepEqual([row.booked, row.paid, row.late, row.short], [4, 0, 2, 2]);
});

test("ไม่มีตั๋ว: ไม่มีทั้งก่อนรอบและระหว่างรอบ · เจอรถเฉพาะผลตรวจที่บันทึกว่ามีรถ", () => {
  const rows = buildCustomerDays({ date: "2026-12-11", groups: [
    group({ docId: "D1", paid: 0, actualUsed: 0 }),
    group({ docId: "D2", paid: 0, actualUsed: 2, hasOverride: true, onSiteExtra: 2 }),
    group({ docId: "D3", paid: 0, actualUsed: 0, ticketsDuringRound: 1 }),
  ] });
  assert.deepEqual(rows.map((row) => [row.noTicket, row.carsSeen]), [[true, false], [true, true], [false, false]]);
});

test("ตั๋วที่ซื้อระหว่างรอบโดยไม่มีรถเกินสิทธิ์ ยกไปเป็นจ่ายก่อนรอบถัดไป ไม่นับซ้ำเป็นจ่ายช้า", () => {
  const date = "2026-12-11";
  const bookings = [1, 2].map((n) => ({ rowNumber: n, docId: "D1", customer: "ก", lot: "A", slot: `A${n}`, startTime: n === 1 ? "07:00" : "11:00" }));
  const tickets = [{ docId: "D1", ms: roundStartMs(date, "07:00") + 60000, quantity: 1 }];
  const { groups } = computeRoundPayments({ operationalDate: date, nowMs: roundStartMs(date, "07:00") + 86400000, bookings, tickets });
  const [row] = buildCustomerDays({ date, groups });
  assert.deepEqual([row.booked, row.paid, row.late, row.short], [2, 1, 0, 1]);
});

test("วันก่อนเริ่มกติกาใหม่ใช้ตัวเลขเดิม (จ่ายช้า = 0)", () => {
  const [a, b] = legacyCustomerDays([{ date: "2026-12-01", docId: "D1", customerName: "ก", booked: 6, paid: 8 }, { date: "2026-12-01", docId: "D2", customerName: "ข", booked: 6, paid: 0 }]);
  assert.deepEqual([a.paid, a.late, a.short, a.noTicket], [8, 0, 0, false]);
  assert.deepEqual([b.short, b.noTicket, b.carsSeen], [6, true, false]);
  assert.deepEqual([a.oldLogic, b.oldLogic], [true, true]);
});

const saved = (date, docId, booked, paid, urgent = 0) => ({ date, docId, customerName: `ชื่อ ${docId}`, booked, paid, urgent });

test("วันที่คำนวณรายรอบไม่ได้: จอง = ยอดบันทึกของวันนั้น · ตั๋ว = ยอดบันทึกของวันถัดไป · ติดป้าย logic เก่า", () => {
  const result = recordedCustomerDays([
    saved("2026-12-10", "D1", 4, 9), // จ่ายของวันเดียวกันคือตั๋วของเมื่อวาน ไม่ใช้
    saved("2026-12-10", "D2", 3, 0),
    saved("2026-12-10", "D9", 0, 1),
    saved("2026-12-11", "D1", 4, 5, 1),
    saved("2026-12-11", "D3", 2, 2),
  ], ["2026-12-10"]);
  assert.deepEqual(result.dates, ["2026-12-10"]);
  assert.deepEqual(result.rows.map((r) => [r.docId, r.booked, r.paid, r.late, r.short, r.noTicket, r.oldLogic]), [["D1", 4, 4, 0, 0, false, true], ["D2", 3, 0, 0, 3, true, true]]);
  const attached = attachTickets(result.rows, result.ticketRows);
  assert.deepEqual(attached.rows.map((r) => [r.tickets, r.excess]), [[6, 2], [0, 0]]);
  assert.deepEqual([attached.tickets, attached.unbooked], [8, { people: 1, tickets: 2 }]);
});

test("ยังไม่มียอดบันทึกของวันถัดไป = ยังแสดงวันนั้นไม่ได้", () => {
  const result = recordedCustomerDays([saved("2026-12-10", "D1", 4, 4)], ["2026-12-10"]);
  assert.deepEqual([result.dates, result.rows, result.ticketRows], [[], [], []]);
});

test("สรุปรายลูกค้า: จำนวนคน วันไม่มีตั๋ว วันไม่ครบ และลำดับที่ต้องตาม", () => {
  const day = (over) => ({ date: "2026-12-11", docId: "D1", customer: "ก", booked: 6, paid: 6, late: 0, short: 0, noTicket: false, carsSeen: false, ...over });
  const result = summarizeCustomers([
    day({}),
    day({ date: "2026-12-12", paid: 0, short: 6, noTicket: true }),
    day({ date: "2026-12-13", paid: 0, short: 6, noTicket: true, carsSeen: true }),
    day({ docId: "D2", customer: "ข", paid: 2, late: 1, short: 3 }),
    day({ docId: "D3", customer: "ค", paid: 5, late: 1 }),
  ]);
  assert.deepEqual(result.customers.map((c) => c.docId), ["D1", "D2", "D3"]);
  const d1 = result.customers[0];
  assert.deepEqual([d1.daysCount, d1.shortDays.length, d1.fullDays, d1.short], [3, 0, 1, 12]);
  assert.deepEqual(d1.noTicketDays, [{ date: "2026-12-12", carsSeen: false }, { date: "2026-12-13", carsSeen: true }]);
  assert.deepEqual([result.totals.customerCount, result.totals.lateCustomers, result.totals.shortCustomers, result.totals.noTicketCustomers], [3, 2, 2, 1]);
  assert.deepEqual(result.customers[1].shortDays, [{ date: "2026-12-11", short: 3 }]);
});

test("สรุปรายลูกค้า: รวมตั๋วและตั๋วเกิน · % ของยอดจองคิดเฉพาะวันที่มีข้อมูลตั๋ว", () => {
  const day = (over) => ({ date: "2026-12-11", docId: "D1", customer: "ก", booked: 3, paid: 3, late: 0, short: 0, noTicket: false, carsSeen: false, ...over });
  const result = summarizeCustomers([
    day({ tickets: 7, excess: 4 }),
    day({ date: "2026-12-01" }),
    day({ docId: "D2", customer: "ข", booked: 4, paid: 2, short: 2, tickets: 2, excess: 0 }),
    day({ docId: "D3", customer: "ค", date: "2026-12-01" }),
  ]);
  const byId = Object.fromEntries(result.customers.map((c) => [c.docId, c]));
  assert.deepEqual([byId.D1.tickets, byId.D1.excess, byId.D1.ticketPct], [7, 4, 233]);
  assert.deepEqual([byId.D3.tickets, byId.D3.ticketPct], [null, null]);
  assert.deepEqual([result.totals.tickets, result.totals.excess, result.totals.ticketPct], [9, 4, 129]);
});

test("ตรวจครบไหม: ครั้งที่ 1 / 2 ต่อรอบ และนับเฉพาะชุดที่ตัวเลขเปลี่ยน", () => {
  const needs = [{ date: "2026-12-11", keys: ["D1::A::07:00", "D2::A::07:00", "D1::A::11:00"] }];
  const log = (docId, startTime, used, createdAt) => ({ operationalDate: "2026-12-11", docId, lot: "A", startTime, actualUsedSlots: used, createdAt });
  const result = buildInspectionCoverage(needs, [
    log("D1", "07:00", 4, "1"), log("D1", "07:00", 4, "2"),
    log("D2", "07:00", 3, "1"), log("D2", "07:00", 1, "2"),
    log("D9", "07:00", 1, "1"),
  ]);
  assert.deepEqual([result.totals.need, result.totals.first, result.totals.second, result.totals.changed], [3, 2, 2, 1]);
  assert.deepEqual(result.rounds.find((r) => r.startTime === "11:00"), { startTime: "11:00", need: 1, first: 0, second: 0 });
});

test("แถวเก็บในชีตอ่านกลับได้ค่าเดิม", () => {
  const rows = buildCustomerArchiveRows([{ date: "2026-12-11", docId: "D1", customer: "ก", booked: 4, paid: 1, late: 2, short: 1, noTicket: false, carsSeen: true }], "t");
  assert.deepEqual(parseCustomerArchiveRows(rows)[0], { date: "2026-12-11", docId: "D1", customer: "ก", booked: 4, paid: 1, late: 2, short: 1, noTicket: false, carsSeen: true });
  assert.equal(parseCustomerArchiveRows([["bad"], []]).length, 0);
});

test("รายละเอียดลาน/รอบ: แบ่งยอดจ่ายช้าให้ลานที่จอดเกินสิทธิ์ และรวมแล้วเท่ายอดของคนนั้น", () => {
  const shared = { startTime: "15:00", onSiteExtra: 3, ticketsDuringRound: 2, hasOverride: true };
  const [row] = buildCustomerDays({ date: "2026-12-11", groups: [
    group({ lot: "A", contracted: 2, paid: 2, actualUsed: 2 }),
    group({ ...shared, lot: "A", contracted: 2, paid: 0, actualUsed: 1 }),
    group({ ...shared, lot: "B", contracted: 3, paid: 1, actualUsed: 3 }),
  ] });
  assert.deepEqual(row.slots, [
    { startTime: "07:00", lot: "A", booked: 2, paid: 2, late: 0 },
    { startTime: "15:00", lot: "A", booked: 2, paid: 0, late: 1 },
    { startTime: "15:00", lot: "B", booked: 3, paid: 1, late: 1 },
  ]);
  assert.deepEqual([row.booked, row.paid, row.late, row.short], [7, 3, 2, 2]);
});

test("รายละเอียดลาน/รอบเก็บลงชีตแล้วอ่านกลับได้ · แถวเก่าที่ไม่มีคอลัมน์นี้ยังอ่านได้", () => {
  const slots = [{ startTime: "07:00", lot: "ลานจอด 5", booked: 4, paid: 1, late: 2 }];
  const rows = buildCustomerArchiveRows([{ date: "2026-12-11", docId: "D1", customer: "ก", booked: 4, paid: 1, late: 2, short: 1, noTicket: false, carsSeen: true, slots }], "t");
  assert.deepEqual(parseCustomerArchiveRows(rows)[0].slots, slots);
  assert.equal("slots" in parseCustomerArchiveRows([rows[0].slice(0, 10)])[0], false);
  assert.equal("slots" in parseCustomerArchiveRows([[...rows[0].slice(0, 10), "เสีย"]])[0], false);
});

test("rounds เรียงตามรอบ รวม usedFromTickets + late และบวก coveredExtra ที่เหลือเข้าลานสุดท้ายของรอบ", () => {
  const [row] = buildCustomerDays({
    date: "2026-12-11",
    groups: [
      group({ startTime: "15:00", lot: "A", contracted: 2, paid: 1, actualUsed: 2, usedFromTickets: 1, hasOverride: true, onSiteExtra: 1, ticketsDuringRound: 2, coveredExtra: 2 }),
      group({ startTime: "07:00", lot: "A", contracted: 2, paid: 2, actualUsed: 1, usedFromTickets: 1, hasOverride: true, onSiteExtra: 0, ticketsDuringRound: 0, coveredExtra: 0 }),
    ],
  });
  assert.deepEqual(row.rounds, [
    { startTime: "07:00", checked: true, lots: [{ lot: "A", units: 1 }] },
    { startTime: "15:00", checked: true, lots: [{ lot: "A", units: 3 }] },
  ]);
});

test("คืนตั๋วเมื่อคนตรวจบันทึกใช้ 0: ไม่นับจ่ายซ้ำในหน้าติดตามลูกค้า (จ่าย 1 ขาด 1)", () => {
  const date = "2026-12-11";
  const bookings = [
    { rowNumber: 1, docId: "D1", customer: "ก", lot: "A", slot: "A1", startTime: "07:00" },
    { rowNumber: 2, docId: "D1", customer: "ก", lot: "A", slot: "A1", startTime: "15:00" },
  ];
  const tickets = [{ docId: "D1", ms: roundStartMs(date, "07:00") - 30 * 60000, quantity: 1 }];
  const inspectionLogs = [{ operationalDate: date, docId: "D1", customer: "ก", lot: "A", startTime: "07:00", actualUsedSlots: 0, createdAt: "2026-12-11T01:30:00.000Z" }];
  const { groups } = computeRoundPayments({ operationalDate: date, nowMs: roundStartMs(date, "07:00") + 86400000, bookings, tickets, inspectionLogs });
  const [row] = buildCustomerDays({ date, groups });
  assert.deepEqual([row.booked, row.paid, row.late, row.short], [2, 1, 0, 1]);
  assert.deepEqual(row.slots.map((s) => [s.startTime, s.paid, s.late]), [["07:00", 0, 0], ["15:00", 1, 0]]);
});

test("ตั๋วคืนจากลานหนึ่งไปช่วยอีกลานในรอบเดียวกัน: ไม่ขึ้นขาดเกินจริง", () => {
  const date = "2026-12-11";
  const bookings = [
    { rowNumber: 1, docId: "D1", customer: "ก", lot: "A", slot: "A1", startTime: "07:00" },
    { rowNumber: 2, docId: "D1", customer: "ก", lot: "B", slot: "B1", startTime: "07:00" },
  ];
  const tickets = [{ docId: "D1", ms: roundStartMs(date, "07:00") - 30 * 60000, quantity: 1 }];
  const inspectionLogs = [
    { operationalDate: date, docId: "D1", customer: "ก", lot: "A", startTime: "07:00", actualUsedSlots: 0, createdAt: "2026-12-11T01:30:00.000Z" },
    { operationalDate: date, docId: "D1", customer: "ก", lot: "B", startTime: "07:00", actualUsedSlots: 1, createdAt: "2026-12-11T01:31:00.000Z" },
  ];
  const { groups } = computeRoundPayments({ operationalDate: date, nowMs: roundStartMs(date, "07:00") + 86400000, bookings, tickets, inspectionLogs });
  const [row] = buildCustomerDays({ date, groups });
  assert.deepEqual([row.booked, row.paid, row.late, row.short, row.noTicket], [2, 0, 1, 1, false]);
});

console.log(`\n${passed} tests passed`);
