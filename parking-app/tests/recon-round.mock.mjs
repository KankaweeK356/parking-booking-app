import assert from "node:assert/strict";
import { buildRoundReconDay, countingWindow } from "../lib/recon-round.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const DATE = "2026-12-14";
const ms = (text) => Date.parse(`${text}+07:00`);
const ticket = (docId, time, quantity = 1, day = DATE) => ({ docId, ms: ms(`${day}T${time}:00`), quantity, createDate: `${day} ${time}`, sheetRow: 2 });
const slot = (startTime, booked, lot = "ลานจอด 5") => ({ startTime, lot, booked, paid: 0, late: 0 });
const customer = (docId, booked, paid, late, slots = [slot("19:00", booked)]) => ({ date: DATE, docId, customer: `ชื่อ ${docId}`, booked, paid, late, slots });
const build = (input) => buildRoundReconDay({ date: DATE, customers: [], tickets: [], urgentLogs: [], names: new Map(), price: 100, ...input });
const only = (result) => {
  assert.equal(result.items.length, 1);
  return result.items[0];
};

// ยอดแบบเดิมของวันก่อนหน้านับตั๋วหลังเที่ยงคืนไปแล้ว วันแรกของกติกาใหม่จึงเริ่ม 06:00 เหมือนทุกวัน ไม่งั้นนับซ้ำ
test("นับตั๋วของวันตามรอบ 07:00: 06:00 ถึง 06:00 ของวันถัดไป รวมทั้งวันแรกที่เปลี่ยนกติกา", () => {
  assert.deepEqual(countingWindow(DATE), { fromMs: ms("2026-12-14T06:00:00"), toMs: ms("2026-12-15T06:00:00") });
});

test("ข้อมูลเก็บย้อนหลังของการจองที่ไม่มีเลขสัญญา มีแต่ชื่อ ตั๋วต้องไม่หาย", () => {
  const item = only(build({
    customers: [{ ...customer("", 1, 1, 0), customer: "นายเก้า" }],
    tickets: [{ docId: "", customer: "นายเก้า", quantity: 1 }],
    names: new Map([["9", "นายเก้า"]]),
  }));
  assert.equal(item.boothCode, "9");
  assert.equal(item.paidTickets, 1);
});

test("ตั๋วเทียบกับยอดจองวันเดียวกัน: ก่อนรอบ / หน้างาน / เกินจอง", () => {
  const item = only(build({ customers: [customer("1", 3, 1, 1)], tickets: [ticket("1", "08:00", 4)] }));
  assert.equal(item.bookedTickets, 3);
  assert.equal(item.paidTickets, 4);
  assert.equal(item.advanceTomorrow, 100); // จ่ายก่อนรอบ
  assert.equal(item.earnedToday, 200); // จ่ายหน้างาน
  assert.equal(item.surplus, 100);
  assert.equal(item.shortfall, 0);
  assert.equal(item.totalPaid, 400);
  assert.equal(item.statusKey, "surplus");
});

test("สิทธิ์ที่ยกมาจากวันก่อนไม่นับเป็นเงินของวันนี้ซ้ำ", () => {
  const item = only(build({ customers: [customer("1", 2, 1, 0)], tickets: [] }));
  assert.equal(item.paidTickets, 0);
  assert.equal(item.advanceTomorrow, 0);
  assert.equal(item.shortfall, 200);
  assert.equal(item.statusKey, "shortfall");
});

test("สิทธิ์ด่วนของวันนั้นหักก่อน และรวมอยู่ในยอดจองกับกล่องรายวัน/หน้างาน", () => {
  const item = only(build({
    customers: [customer("1", 3, 2, 0)],
    tickets: [ticket("1", "08:00", 3)],
    urgentLogs: [{ accessDate: DATE, docId: "1", ticketCount: 1, slot: "A-1", startTime: "11:00" }, { accessDate: "2026-12-15", docId: "1", ticketCount: 5 }],
  }));
  assert.equal(item.urgentCount, 1);
  assert.equal(item.advanceCount, 3);
  assert.equal(item.bookedTickets, 4);
  assert.equal(item.earnedToday, 100);
  assert.equal(item.advanceTomorrow, 200);
  assert.equal(item.shortfall, 100);
  assert.equal(item.surplus, 0);
});

test("คนไม่จองเป็นตั๋วเกินยอดจองทั้งหมด และใช้ชื่อจากทะเบียน", () => {
  const item = only(build({ tickets: [ticket("9", "11:00", 2)], names: new Map([["9", "นายเก้า"]]) }));
  assert.equal(item.customerName, "นายเก้า");
  assert.equal(item.bookedTickets, 0);
  assert.equal(item.surplus, 200);
  assert.equal(item.statusKey, "surplus");
});

test("การจองที่ไม่มีเลขสัญญา จับคู่ตั๋วด้วยชื่อ", () => {
  const item = only(build({ customers: [{ ...customer("", 1, 1, 0), customer: "นายเก้า" }], tickets: [ticket("9", "08:00")], names: new Map([["9", "นายเก้า"]]) }));
  assert.equal(item.boothCode, "9");
  assert.equal(item.paidTickets, 1);
  assert.equal(item.statusKey, "balanced");
});

test("รายละเอียดตั๋วรายใบเรียงตามเวลา: ก่อนรอบ → หน้างาน → เกินจอง", () => {
  const { transactions } = build({
    customers: [customer("1", 2, 1, 1, [slot("19:00", 1), slot("15:00", 1, "ผักทั่วไป 2")])],
    tickets: [ticket("1", "20:00"), ticket("1", "08:00"), ticket("1", "21:00")],
  });
  assert.deepEqual(transactions.map((tx) => [tx.createDate.slice(-5), tx.attribution, tx.serviceDate, tx.slotInfo]), [
    ["08:00", "ตั๋วล่วงหน้า (จ่ายก่อนรอบ)", DATE, "ผักทั่วไป 2 (15:00)"],
    ["20:00", "ตั๋วรายวัน / จ่ายหน้างาน (จอดวันนั้น)", DATE, "ลานจอด 5 (19:00)"],
    ["21:00", "เกินยอดจอง (ตั๋วเกินสัญญา)", "-", "-"],
  ]);
  assert.equal(transactions[0].amount, 100);
  assert.equal(transactions[0].posDate, DATE);
});

test("เวลาตั๋วที่ชีตส่งมาเป็นเลข serial แสดงเป็นวันเวลาที่อ่านได้", () => {
  const { transactions } = build({ tickets: [{ ...ticket("9", "08:05"), createDate: "46370.33680555555" }] });
  assert.equal(transactions[0].createDate, "2026-12-14 08:05:00");
});

test("วันที่ดูจากข้อมูลเก็บย้อนหลัง (ไม่มีเวลาตั๋ว) คิดยอดได้ แต่ไม่มีรายละเอียดรายใบ", () => {
  const result = build({ customers: [customer("1", 2, 1, 1)], tickets: [{ docId: "1", quantity: 2 }] });
  assert.equal(only(result).totalPaid, 200);
  assert.deepEqual(result.transactions, []);
});

console.log(`\n${passed} tests passed`);
