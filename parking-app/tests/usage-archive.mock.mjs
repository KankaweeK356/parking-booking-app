import assert from "node:assert/strict";
import { archiveTargetDates, buildArchiveRows, parseArchiveRows } from "../lib/usage-archive.js";
import { buildLotUsage } from "../lib/lot-usage.js";
import { addDaysToIso } from "../lib/operational-day.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const group = { lot: "A", startTime: "07:00", contracted: 4, paid: 3, actualUsed: 4 };

test("แถวเก็บ = ลาน × 6 รอบ ต่อวัน พร้อมธง Inspected", () => {
  const rows = buildArchiveRows({ date: "2026-12-10", groups: [group], extras: [{ lot: "A", startTime: "07:00" }], inspectedKeys: ["A::07:00"], slotCountByLot: { A: 10, B: 5 }, recordedAt: "t" });
  assert.equal(rows.length, 12);
  const first = rows.find((row) => row[1] === "A" && row[2] === "07:00");
  assert.deepEqual(first, ["2026-12-10", "A", "07:00", 10, 5, "Y", 4, 3, 1, "t"]);
  assert.equal(rows.find((row) => row[1] === "B" && row[2] === "07:00")[5], "N");
});

test("อ่านกลับจากชีตได้ และตัดแถวเสีย", () => {
  const parsed = parseArchiveRows([["2026-12-10", "A", "07:00", 10, 5, "Y", 4, 3, 1, "t"], ["bad", "A", "07:00"], []]);
  assert.equal(parsed.length, 1);
  assert.deepEqual([parsed[0].used, parsed[0].inspected, parsed[0].slotCount], [5, true, 10]);
});

test("รวมข้อมูลที่เก็บไว้กับวันสด: นับเฉพาะรอบที่ตรวจแล้ว", () => {
  const archived = parseArchiveRows([
    ["2026-12-01", "A", "07:00", 10, 6, "Y"],
    ["2026-12-01", "A", "11:00", 10, 0, "N"],
  ]);
  const days = [{ date: "2026-12-10", groups: [{ ...group, docId: "D1", customer: "ก", actualUsed: 4 }], extras: [], inspectedKeys: ["A::07:00"] }];
  const lotA = buildLotUsage({ days, archived, slotCountByLot: { A: 10 } }).lots[0];
  assert.equal(lotA.used, 10);
  assert.equal(lotA.capacity, 20);
  assert.equal(lotA.roundsWithData, 2);
  assert.equal(lotA.roundsTotal, 6 + 2);
});

test("ลานที่มีแต่ในชีตเก็บ (ไม่มีแล้วในปัจจุบัน) ยังแสดง ไม่พัง", () => {
  const archived = parseArchiveRows([["2026-12-01", "Z", "07:00", 8, 4, "Y"]]);
  const result = buildLotUsage({ days: [], archived, slotCountByLot: { A: 10 } });
  assert.equal(result.lots.find((lot) => lot.lot === "Z").used, 4);
});

test("วันที่ต้องเก็บในรอบ cron: วันนี้−2..−4 และไม่ก่อนวันเริ่ม", () => {
  assert.deepEqual(archiveTargetDates("2026-12-13", "2026-12-10", addDaysToIso), ["2026-12-10", "2026-12-11"]);
  assert.deepEqual(archiveTargetDates("2026-12-11", "2026-12-10", addDaysToIso), []);
});

console.log(`\n${passed} tests passed`);
