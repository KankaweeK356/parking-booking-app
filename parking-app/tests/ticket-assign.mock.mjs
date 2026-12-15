import assert from "node:assert/strict";
import { assignTickets, ticketPlace } from "../lib/ticket-assign.js";

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`FAIL - ${name}\n  ${error.message}`);
    process.exitCode = 1;
  }
}

const DATE = "2026-12-14";
const NEXT = "2026-12-15";
const PREV = "2026-12-13";
const ms = (time, day = DATE) => Date.parse(`${day}T${time}:00+07:00`);
const t = (time, day = DATE) => ({ ms: ms(time, day) });
const round = (startTime, lots, checked = false) => ({ startTime, checked, lots });
const countByRound = (list) => list.reduce((acc, item) => ({ ...acc, [item.startTime]: (acc[item.startTime] || 0) + 1 }), {});

test("(a) จอง 15 ช่องเดียว ตั๋ว 2 ใบตี 07:10 → รอบ 15 = 2", () => {
  const result = assignTickets({
    date: DATE,
    tickets: [t("07:10"), t("07:10")],
    rounds: [round("15:00", [{ lot: "L5", units: 1 }])],
  });
  assert.deepEqual(countByRound(result), { "15:00": 2 });
  assert.deepEqual(result.map((x) => x.kind), ["used", "leftover"]);
});

test("(b) จอง 07,15 รอบละ 1 ตั๋ว 3 ใบก่อน 07:00 → 07=2, 15=1; ถ้ารอบ 07 checked → 07=1, 15=2", () => {
  const tickets = [t("06:20"), t("06:25"), t("06:30")];
  const unchecked = assignTickets({
    date: DATE,
    tickets,
    rounds: [round("07:00", [{ lot: "L5", units: 1 }], false), round("15:00", [{ lot: "L5", units: 1 }], false)],
  });
  assert.deepEqual(countByRound(unchecked), { "07:00": 2, "15:00": 1 });

  const checked = assignTickets({
    date: DATE,
    tickets,
    rounds: [round("07:00", [{ lot: "L5", units: 1 }], true), round("15:00", [{ lot: "L5", units: 1 }], false)],
  });
  assert.deepEqual(countByRound(checked), { "07:00": 1, "15:00": 2 });
});

test("(c) ตั๋วเมื่อวาน 1 ใบถูกใช้รอบ 07 + ตั๋ว 10:00 วันนี้ → รอบ 07 ไม่มีตั๋ววันนี้, รอบ 15 = 1", () => {
  const result = assignTickets({
    date: DATE,
    tickets: [t("22:00", PREV), t("10:00", DATE)],
    rounds: [round("07:00", [{ lot: "L5", units: 1 }]), round("15:00", [{ lot: "L5", units: 1 }])],
  });
  assert.deepEqual(countByRound(result), { "15:00": 1 });
  assert.equal(result[0].time, "10:00");
  assert.equal(result[0].kind, "used");
});

test("(d) ตี 22:00 หลังรอบจองสุดท้าย 15 → ลงรอบ 15", () => {
  const result = assignTickets({
    date: DATE,
    tickets: [t("14:30"), t("22:00")],
    rounds: [round("15:00", [{ lot: "L5", units: 1 }])],
  });
  assert.deepEqual(countByRound(result), { "15:00": 2 });
  assert.deepEqual(result.map((x) => [x.time, x.kind]), [["14:30", "used"], ["22:00", "leftover"]]);
});

test("(e) ตั๋ว 06:30 ของวัน D+1 อยู่ในผลของ D+1 ไม่ใช่ D", () => {
  const tickets = [t("07:10", DATE), t("06:30", NEXT)];
  const rounds = [round("07:00", [{ lot: "L5", units: 1 }])];
  const dayD = assignTickets({ date: DATE, tickets, rounds });
  const dayNext = assignTickets({ date: NEXT, tickets, rounds });
  assert.equal(dayD.length, 1);
  assert.equal(dayD[0].time, "07:10");
  assert.equal(dayNext.length, 1);
  assert.equal(dayNext[0].time, "06:30");
});

test("(f) invariant: จำนวนตั๋วที่คืน = จำนวนตั๋วที่ตี 06:00–05:59", () => {
  const tickets = [
    t("05:59", DATE), // ของเมื่อวาน
    t("06:00", DATE),
    t("07:30", DATE),
    t("14:00", DATE),
    t("23:50", DATE),
    t("05:59", NEXT),
    t("06:00", NEXT), // ของพรุ่งนี้
  ];
  const rounds = [
    round("07:00", [{ lot: "L1", units: 1 }, { lot: "L2", units: 1 }], true),
    round("15:00", [{ lot: "L1", units: 1 }], false),
  ];
  const result = assignTickets({ date: DATE, tickets, rounds });
  const expectedCount = tickets.filter((item) => ticketPlace(item.ms, DATE) !== null).length;
  assert.equal(expectedCount, 5);
  assert.equal(result.length, expectedCount);
});

console.log(`\n${passed} tests passed`);
