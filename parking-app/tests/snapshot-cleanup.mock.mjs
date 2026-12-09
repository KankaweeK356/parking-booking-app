import assert from "node:assert/strict";
import { planSnapshotCleanup } from "../lib/snapshot-cleanup.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const dateOf = (row) => row.date;
const rows = (dates) => dates.map((date) => ({ date }));

test("ลบเฉพาะแถวที่เก่ากว่า 30 วัน", () => {
  const plan = planSnapshotCleanup({ todayIso: "2026-12-31", dateOf, rows: rows(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-30"]) });
  assert.equal(plan.cutoffIso, "2026-12-01");
  assert.equal(plan.deleteCount, 2);
  assert.deepEqual(plan.ranges, [{ start: 0, end: 2 }]);
});

test("แถวที่ไม่ต่อเนื่อง: ช่วงเรียงจากท้ายขึ้นหน้า", () => {
  const plan = planSnapshotCleanup({ todayIso: "2026-12-31", dateOf, rows: rows(["2026-11-01", "2026-12-20", "2026-11-02", "2026-11-03", "2026-12-30"]) });
  assert.deepEqual(plan.ranges, [{ start: 2, end: 4 }, { start: 0, end: 1 }]);
  assert.equal(plan.deleteCount, 3);
});

test("ไม่ลบ 2 วันล่าสุดเด็ดขาด แม้ตั้งเก็บไว้น้อยวัน", () => {
  const plan = planSnapshotCleanup({ todayIso: "2026-12-10", keepDays: 0, dateOf, rows: rows(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]) });
  assert.equal(plan.cutoffIso, "2026-12-08");
  assert.deepEqual(plan.ranges, [{ start: 0, end: 1 }]);
});

test("แถวที่อ่านวันที่ไม่ออกไม่ถูกลบ", () => {
  const plan = planSnapshotCleanup({ todayIso: "2026-12-31", dateOf, rows: rows(["", "abc", "2026-10-01", "46000"]) });
  assert.equal(plan.deleteCount, 1);
  assert.deepEqual(plan.ranges, [{ start: 2, end: 3 }]);
});

test("จะลบทุกแถว = ปฏิเสธ", () => {
  const plan = planSnapshotCleanup({ todayIso: "2026-12-31", dateOf, rows: rows(["2026-01-01", "2026-01-02"]) });
  assert.equal(plan.deleteCount, 0);
  assert.ok(plan.refused);
});

test("ไม่มีแถวเก่า = ไม่ทำอะไร", () => {
  const plan = planSnapshotCleanup({ todayIso: "2026-12-31", dateOf, rows: rows(["2026-12-30", "2026-12-31"]) });
  assert.equal(plan.deleteCount, 0);
  assert.deepEqual(plan.ranges, []);
  assert.equal(plan.refused, "");
});

test("ชีตว่าง = ไม่พัง", () => {
  const plan = planSnapshotCleanup({ todayIso: "2026-12-31", dateOf, rows: [] });
  assert.equal(plan.deleteCount, 0);
});

console.log(`\n${passed} tests passed`);
