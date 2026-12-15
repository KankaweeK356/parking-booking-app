import assert from "node:assert/strict";
import { attachTickets, buildTicketArchiveRows, buildTicketDays, parseTicketArchiveRows, summarizeTicketReport, ticketPlace } from "../lib/ticket-report.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const DATE = "2026-12-14";
const ms = (text) => Date.parse(`${text}+07:00`);
const ticket = (docId, time, quantity = 1, day = DATE) => ({ docId, ms: ms(`${day}T${time}:00`), quantity });
const slot = (startTime, lot, booked, paid = 0, late = 0) => ({ startTime, lot, booked, paid, late });
const customer = (docId, slots) => ({ date: DATE, docId, customer: `ชื่อ ${docId}`, slots });
const A = "ลานจอด 5";
const B = "ผักทั่วไป 2";
const slotCountByLot = { [A]: 63, [B]: 40, "ลานจอด 4": 65, "ลานจอด 3/2": 56, "ศูนย์อาหาร": 65, "ลานจอดรถผู้ซื้อรายใหญ่": 46 };

test("รอบของตั๋ว: นับล่วงหน้า 1 ชั่วโมงก่อนรอบ และวันเดินตามรอบ 07:00", () => {
  const place = (text, date = DATE) => ticketPlace(ms(text), date);
  assert.equal(place("2026-12-14T18:59:00"), "19:00");
  assert.equal(place("2026-12-14T19:01:00"), "19:00");
  assert.equal(place("2026-12-14T17:30:00"), "15:00");
  assert.equal(place("2026-12-15T00:03:00"), "23:00");
  assert.equal(place("2026-12-15T05:59:00"), "03:00");
  assert.equal(place("2026-12-15T06:30:00"), null);
  assert.equal(place("2026-12-15T06:30:00", "2026-12-15"), "07:00");
  assert.equal(place("2026-12-14T05:30:00"), null);
});

test("จ่ายจริงต่อรอบ = สิทธิ์จากกติกาเกลี่ย แต่ไม่เกินตั๋วที่ตีวันนั้น", () => {
  const [row] = buildTicketDays({ date: DATE, customers: [customer("1", [slot("11:00", A, 2, 1, 1), slot("07:00", A, 2, 2)])], tickets: [ticket("1", "07:10", 3)] });
  assert.equal(row.tickets, 3);
  assert.deepEqual(row.slots, [
    { startTime: "07:00", lot: A, booked: 2, paid: 2, extra: 0 },
    { startTime: "11:00", lot: A, booked: 2, paid: 1, extra: 0 },
  ]);
  assert.deepEqual(row.walkins, []);
});

test("ตั๋วเกินยอดจองลงเฉพาะรอบที่จอง (ตีหลังรอบจองสุดท้ายลงรอบจองสุดท้าย)", () => {
  const [row] = buildTicketDays({
    date: DATE,
    customers: [customer("1", [slot("15:00", A, 1, 1), slot("19:00", B, 1, 1)])],
    tickets: [ticket("1", "14:30"), ticket("1", "15:00"), ticket("1", "18:30"), ticket("1", "23:30")],
  });
  assert.deepEqual(row.slots, [
    { startTime: "15:00", lot: A, booked: 1, paid: 1, extra: 0 },
    { startTime: "19:00", lot: B, booked: 1, paid: 1, extra: 2 },
  ]);
});

test("หลายลานในรอบเดียว ผลรวมตั๋วไม่เปลี่ยน", () => {
  const [row] = buildTicketDays({
    date: DATE,
    customers: [customer("1", [slot("07:00", A, 2, 2), slot("07:00", B, 2, 1)])],
    tickets: [ticket("1", "06:30", 4)],
  });
  const total = row.slots.reduce((sum, s) => sum + s.paid + s.extra, 0);
  assert.equal(total, 4);
  assert.equal(row.tickets, 4);
});

test("ตั๋วเมื่อวานคลุมรอบ 07 และตั๋ว 06:30 วันนี้ยังนับเป็นตั๋ววันนี้ในรอบถัดไป", () => {
  const rows = buildTicketDays({
    date: DATE,
    customers: [customer("1", [slot("07:00", A, 1, 1), slot("15:00", A, 1, 1)])],
    tickets: [ticket("1", "06:30", 1)],
    carryInByDoc: new Map([["1", 2]]), // 1 ใบจากเมื่อวาน + 1 ใบ 06:30 วันนี้
  });
  const [row] = rows;
  assert.deepEqual(row.slots, [
    { startTime: "07:00", lot: A, booked: 1, paid: 0, extra: 0, prevCovered: 1 },
    { startTime: "15:00", lot: A, booked: 1, paid: 1, extra: 0 },
  ]);
  assert.equal(row.tickets, 1);
  const report = summarizeTicketReport(rows, { slotCountByLot, dates: [DATE] });
  assert.equal(report.lots[0].rounds[0].prevCovered, true);
});

test("ตีตั๋วแต่ไม่มียอดจอง: แยกรายชื่อ พร้อมเวลาและรอบ", () => {
  const rows = buildTicketDays({
    date: DATE,
    customers: [customer("1", [slot("07:00", A, 1, 1)])],
    tickets: [ticket("1", "07:30"), ticket("9", "21:47", 2), ticket("9", "13:15"), ticket("9", "06:30", 1, "2026-12-15")],
    names: new Map([["9", "นายเก้า"]]),
  });
  assert.deepEqual(rows[1], { date: DATE, docId: "9", customer: "นายเก้า", tickets: 3, slots: [], walkins: [{ startTime: "11:00", time: "13:15" }, { startTime: "19:00", time: "21:47" }, { startTime: "19:00", time: "21:47" }] });
});

test("การจองที่ไม่มีเลขสัญญา จับคู่ตั๋วด้วยชื่อ ไม่ให้กลายเป็นคนไม่จอง", () => {
  const rows = buildTicketDays({
    date: DATE,
    customers: [{ date: DATE, docId: "", customer: "นายเก้า", slots: [slot("07:00", A, 1, 1)] }],
    tickets: [ticket("9", "07:10")],
    names: new Map([["9", "นายเก้า"]]),
  });
  assert.deepEqual(rows, [{ date: DATE, docId: "", customer: "นายเก้า", tickets: 1, slots: [{ startTime: "07:00", lot: A, booked: 1, paid: 1, extra: 0 }], walkins: [] }]);
});

const sampleRows = () => buildTicketDays({
  date: DATE,
  customers: [customer("1", [slot("15:00", A, 2, 2), slot("19:00", B, 4, 1)]), customer("2", [slot("19:00", A, 1, 1)])],
  tickets: [ticket("1", "14:10", 3), ticket("2", "18:10", 3), ticket("9", "21:00")],
  names: new Map([["9", "นายเก้า"]]),
});

test("สรุปต่อลาน: ช่องตามรายงานเก่า % ของยอดจองเกิน 100 ได้ ลานจอด 4 อยู่ล่างสุดและไม่นับ", () => {
  const report = summarizeTicketReport(sampleRows(), { slotCountByLot, dates: [DATE] });
  assert.deepEqual(report.lots.map((lot) => [lot.lot, lot.slots, lot.counted]), [
    [A, 63, true], ["ลานจอด 3/2", 34, true], [B, 28, true], ["ศูนย์อาหาร", 34, true], ["ลานจอดรถผู้ซื้อรายใหญ่", 7, true], ["ลานจอด 4", 65, false],
  ]);
  const a = report.lots[0];
  assert.deepEqual([a.booked, a.paid, a.capacity, a.paidOfBookedPct, a.bookedPct, a.paidPct], [3, 5, 378, 167, 1, 1]);
  assert.deepEqual([report.lots[5].capacity, report.lots[5].bookedPct, report.lots[5].paidOfBookedPct], [0, null, null]);
});

test("ยอดรวม = ตั๋วทุกใบ (คนจอง + ไม่จอง) และรายรอบรวมได้เท่ากัน", () => {
  const report = summarizeTicketReport(sampleRows(), { slotCountByLot, dates: [DATE] });
  const t = report.totals;
  assert.deepEqual([t.slots, t.capacity, t.booked, t.tickets, t.bookedPaid, t.excess, t.unbooked, t.unbookedPeople], [166, 996, 7, 7, 6, 2, 1, 1]);
  assert.deepEqual([t.paidOfBookedPct, t.bookedCustomersPct, t.bookedPct, t.paidPct], [100, 86, 1, 1]);
  assert.equal(report.rounds.reduce((sum, round) => sum + round.tickets, 0), 7);
  assert.equal(report.lots.reduce((sum, lot) => sum + lot.paid, 0) + t.unbooked, 7);
  assert.deepEqual(report.rounds[3], { startTime: "19:00", booked: 5, unbooked: 1, tickets: 5, pct: 100 });
  assert.deepEqual([report.rounds[2].booked, report.rounds[2].tickets], [2, 2]);
  assert.deepEqual(report.unbooked, [{ docId: "9", customer: "นายเก้า", tickets: 1, rounds: [[], [], [], ["21:00"], [], []] }]);
});

test("หลายวันคูณความจุตามจำนวนวัน · ลานจอด 4 ถูกนับเมื่อมียอดจอง", () => {
  const rows = buildTicketDays({ date: DATE, customers: [customer("1", [slot("07:00", "ลานจอด 4", 1, 1)])], tickets: [ticket("1", "07:10")] });
  const report = summarizeTicketReport(rows, { slotCountByLot, dates: ["2026-12-13", DATE] });
  const lot4 = report.lots.find((lot) => lot.lot === "ลานจอด 4");
  assert.deepEqual([lot4.counted, lot4.capacity, report.totals.slots, report.totals.capacity, report.totals.days], [true, 780, 231, 2772, 2]);
});

test("ยอดตั๋วรายคนสำหรับแท็บลูกค้า", () => {
  const customers = [customer("1", [slot("15:00", A, 2, 2), slot("19:00", B, 4, 1)]), customer("2", [slot("19:00", A, 1, 1)])];
  const legacy = { date: "2026-12-01", docId: "1", customer: "ชื่อ 1" };
  const result = attachTickets([legacy, ...customers], sampleRows());
  assert.deepEqual(result.rows.map((row) => [row.tickets, row.excess]), [[undefined, undefined], [3, 0], [3, 2]]);
  assert.deepEqual(result.unbooked, { people: 1, tickets: 1 });
  assert.equal(result.tickets, 7);
});

test("แถวเก็บในชีตอ่านกลับได้ค่าเดิม และข้ามแถวเสีย", () => {
  const rows = sampleRows();
  assert.deepEqual(parseTicketArchiveRows(buildTicketArchiveRows(rows, "t")), rows);
  assert.equal(parseTicketArchiveRows([["bad"], [], [DATE, "1", "ก", 1, "ไม่ใช่ JSON"]]).length, 0);
});

test("คนไม่จองที่คนตรวจกดพบรถ ตั๋วลงลานและรอบที่กด", () => {
  const withExtra = buildTicketDays({
    date: DATE,
    customers: [{ date: DATE, docId: "U1", customer: "นายยู", booked: 0, slots: [], rounds: [{ startTime: "07:00", checked: false, lots: [{ lot: A, units: 1 }] }] }],
    tickets: [ticket("U1", "08:05", 1)],
    names: new Map([["U1", "นายยู"]]),
  });
  assert.deepEqual(withExtra[0].slots, [{ startTime: "07:00", lot: A, booked: 0, paid: 1, extra: 0 }]);
  assert.deepEqual(withExtra[0].walkins, []);

  // ถ้ามีตั๋วเหลือจากช่อง Urgent → ที่เหลือเป็น walkins ตามเวลาตี
  const withExtraAndLeftover = buildTicketDays({
    date: DATE,
    customers: [{ date: DATE, docId: "U1", customer: "นายยู", booked: 0, slots: [], rounds: [{ startTime: "07:00", checked: false, lots: [{ lot: A, units: 1 }] }] }],
    tickets: [ticket("U1", "08:05", 1), ticket("U1", "13:00", 1)],
    names: new Map([["U1", "นายยู"]]),
  });
  assert.deepEqual(withExtraAndLeftover[0].slots, [{ startTime: "07:00", lot: A, booked: 0, paid: 1, extra: 0 }]);
  assert.deepEqual(withExtraAndLeftover[0].walkins, [{ startTime: "11:00", time: "13:00" }]);

  // ไม่มี extra → เป็น walkins 1 รอบ 07
  const withoutExtra = buildTicketDays({
    date: DATE,
    customers: [],
    tickets: [ticket("U1", "08:05", 1)],
    names: new Map([["U1", "นายยู"]]),
  });
  assert.deepEqual(withoutExtra[0].slots, []);
  assert.deepEqual(withoutExtra[0].walkins, [{ startTime: "07:00", time: "08:05" }]);
});

test("ข้อ 13: ลูกค้าที่เมื่อวานไม่มีการจอง (ไม่มี carryIn) ตั๋ว 04:00 คลุมรอบ 07 และตั๋ว 10:00 ลงรอบ 15", () => {
  const rows = buildTicketDays({
    date: DATE,
    customers: [customer("1", [slot("07:00", A, 1, 1), slot("15:00", A, 1, 1)])],
    tickets: [ticket("1", "04:00", 1), ticket("1", "10:00", 1)],
    carryInByDoc: new Map(), // เมื่อวานไม่มีการจอง จึงไม่มี key "1"
  });
  const [row] = rows;
  assert.equal(row.tickets, 1); // นับเฉพาะตั๋ว 06:00–05:59 (10:00)
  assert.deepEqual(row.slots, [
    { startTime: "07:00", lot: A, booked: 1, paid: 0, extra: 0, prevCovered: 1 },
    { startTime: "15:00", lot: A, booked: 1, paid: 1, extra: 0 },
  ]);
});

test("prevCovered: ถ้าลาน+รอบมีทั้งคนใช้ตั๋วเมื่อวานและคนไม่จ่ายจริง ห้ามขึ้น prevCovered ทับทั้งช่อง", () => {
  const rows = buildTicketDays({
    date: DATE,
    customers: [
      customer("1", [slot("07:00", A, 1, 1)]),
      customer("2", [slot("07:00", A, 1, 0)]), // ไม่ได้จ่ายจริง
    ],
    tickets: [],
    carryInByDoc: new Map([["1", 1]]),
  });
  const report = summarizeTicketReport(rows, { slotCountByLot, dates: [DATE] });
  const round07 = report.lots[0].rounds[0];
  assert.equal(round07.booked, 2);
  assert.equal(round07.paid, 0);
  assert.equal(Boolean(round07.prevCovered), false);
});

console.log(`\n${passed} tests passed`);
