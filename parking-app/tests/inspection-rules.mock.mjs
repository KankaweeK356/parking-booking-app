// ทดสอบกติกาใหม่: เส้นตาย 05:50, รอบที่ถึงแล้ว, บันทึกใครแก้อะไร, ตัวเลือกรอบ/ตัวกรองหน้ามือถือ
// รัน: node tests/inspection-rules.mock.mjs
import assert from "node:assert/strict";
import {
  classifyInspectionTiming,
  getInspectionCutoffInstant,
  getRoundEndInstant,
  getRoundStartInstant,
  hasRoundStarted,
  isInspectionClosed,
} from "../lib/operational-day.js";
import { describeNewInspection, withDerivedInspectionAudit } from "../lib/inspection-audit.js";
import {
  buildRoundOptions,
  buildStatusFilterOptions,
  getReachedRounds,
  hasEarlierUnchecked,
  hasLaterChecked,
  isSnapshotStale,
  pickRound,
} from "../lib/mobile-round-view.js";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
// เวลาไทย -> Date (UTC+7)
const bkk = (iso) => new Date(`${iso}+07:00`);

test("เส้นตายของวัน D คือ 05:50 ของ D+1 (เวลาไทย)", () => {
  assert.equal(getInspectionCutoffInstant("2026-12-08").toISOString(), bkk("2026-12-09T05:50:00").toISOString());
});

test("05:49 ยังบันทึกได้ / 05:50 ปิด / ข้ามเที่ยงคืนยังเปิด", () => {
  assert.equal(isInspectionClosed("2026-12-08", bkk("2026-12-09T05:49:59")), false);
  assert.equal(isInspectionClosed("2026-12-08", bkk("2026-12-09T05:50:00")), true);
  assert.equal(isInspectionClosed("2026-12-08", bkk("2026-12-09T00:30:00")), false);
  assert.equal(isInspectionClosed("2026-12-08", bkk("2026-12-08T23:59:00")), false);
});

test("ปิดแล้วใช้กับทุกรอบเท่ากัน ไม่ขึ้นกับรอบ (เส้นตายเดียว)", () => {
  const afterCutoff = bkk("2026-12-09T05:51:00");
  assert.equal(isInspectionClosed("2026-12-08", afterCutoff), true);
});

test("รอบ 03:00 อยู่ในวันปฏิทินถัดไป", () => {
  assert.equal(getRoundStartInstant("2026-12-08", "03:00").toISOString(), bkk("2026-12-09T03:00:00").toISOString());
  assert.equal(getRoundEndInstant("2026-12-08", "03:00").toISOString(), bkk("2026-12-09T07:00:00").toISOString());
  assert.equal(getRoundStartInstant("2026-12-08", "23:00").toISOString(), bkk("2026-12-08T23:00:00").toISOString());
  assert.equal(getRoundEndInstant("2026-12-08", "23:00").toISOString(), bkk("2026-12-09T03:00:00").toISOString());
});

test("รอบที่ยังไม่ถึงเวลา บันทึกล่วงหน้าไม่ได้", () => {
  const now = bkk("2026-12-08T14:59:00");
  assert.equal(hasRoundStarted("2026-12-08", "11:00", now), true);
  assert.equal(hasRoundStarted("2026-12-08", "15:00", now), false);
  assert.equal(hasRoundStarted("2026-12-08", "15:00", bkk("2026-12-08T15:00:00")), true);
});

test("หลังเที่ยงคืน รอบ 23:00 ถึงแล้ว แต่ 03:00 ยังไม่ถึงจนกว่าจะ 03:00", () => {
  const now = bkk("2026-12-09T01:00:00");
  assert.equal(hasRoundStarted("2026-12-08", "23:00", now), true);
  assert.equal(hasRoundStarted("2026-12-08", "03:00", now), false);
  assert.equal(hasRoundStarted("2026-12-08", "03:00", bkk("2026-12-09T03:00:00")), true);
});

test("Timing: ก่อนจบรอบ = ในรอบ / ตั้งแต่จบรอบ = ย้อนหลัง", () => {
  assert.equal(classifyInspectionTiming("2026-12-08", "11:00", bkk("2026-12-08T14:59:59").toISOString()), "ในรอบ");
  assert.equal(classifyInspectionTiming("2026-12-08", "11:00", bkk("2026-12-08T15:00:00").toISOString()), "ย้อนหลัง");
  assert.equal(classifyInspectionTiming("2026-12-08", "03:00", bkk("2026-12-09T05:00:00").toISOString()), "ในรอบ");
  assert.equal(classifyInspectionTiming("2026-12-08", "07:00", bkk("2026-12-09T01:00:00").toISOString()), "ย้อนหลัง");
});

test("Action: ครั้งแรก / แก้ไข พร้อมค่าก่อนหน้า", () => {
  const base = { operationalDate: "2026-12-08", docId: "D1", customer: "A", lot: "A", startTime: "11:00" };
  const first = describeNewInspection([], { ...base, actualUsedSlots: 3 }, bkk("2026-12-08T12:00:00").toISOString());
  assert.deepEqual([first.action, first.previousUsed, first.timing], ["ตรวจครั้งแรก", "", "ในรอบ"]);
  const existing = [{ ...base, actualUsedSlots: 3, createdAt: bkk("2026-12-08T12:00:00").toISOString() }];
  const edit = describeNewInspection(existing, { ...base, actualUsedSlots: 2 }, bkk("2026-12-08T16:00:00").toISOString());
  assert.deepEqual([edit.action, edit.previousUsed, edit.timing], ["แก้ไข", 3, "ย้อนหลัง"]);
});

test("Action: คนละรอบ/คนละลานไม่นับเป็นการแก้ไข", () => {
  const base = { operationalDate: "2026-12-08", docId: "D1", customer: "A", lot: "A", startTime: "11:00" };
  const existing = [{ ...base, actualUsedSlots: 3, createdAt: bkk("2026-12-08T12:00:00").toISOString() }];
  const other = describeNewInspection(existing, { ...base, startTime: "15:00", actualUsedSlots: 1 }, bkk("2026-12-08T16:00:00").toISOString());
  assert.equal(other.action, "ตรวจครั้งแรก");
  const otherLot = describeNewInspection(existing, { ...base, lot: "B", actualUsedSlots: 1 }, bkk("2026-12-08T16:00:00").toISOString());
  assert.equal(otherLot.action, "ตรวจครั้งแรก");
});

test("แถวเก่าไม่มีคอลัมน์ใหม่: เติมค่าจากลำดับเวลา โดยไม่ทับค่าที่มีอยู่", () => {
  const base = { operationalDate: "2026-12-01", docId: "D1", customer: "A", lot: "A", startTime: "11:00", action: "", previousUsed: "", timing: "" };
  const logs = [
    { ...base, actualUsedSlots: 2, createdAt: bkk("2026-12-01T13:00:00").toISOString() },
    { ...base, actualUsedSlots: 4, createdAt: bkk("2026-12-01T10:00:00").toISOString() },
    { ...base, actualUsedSlots: 1, createdAt: bkk("2026-12-01T16:00:00").toISOString(), action: "แก้ไข", previousUsed: 9, timing: "ย้อนหลัง" },
  ];
  const result = withDerivedInspectionAudit(logs);
  assert.equal(result[1].action, "ตรวจครั้งแรก");
  assert.equal(result[0].action, "แก้ไข");
  assert.equal(result[0].previousUsed, 4);
  assert.equal(result[2].previousUsed, 9); // ค่าที่มีอยู่ไม่ถูกทับ
  assert.equal(logs[0].action, ""); // ไม่แก้ข้อมูลต้นฉบับ
});

const underpaid = [
  { docId: "D1", customer: "A", lot: "A", startTime: "07:00", hasOverride: false },
  { docId: "D1", customer: "A", lot: "A", startTime: "11:00", hasOverride: true },
  { docId: "D2", customer: "B", lot: "A", startTime: "11:00", hasOverride: true },
  { docId: "D3", customer: "C", lot: "A", startTime: "15:00", hasOverride: false },
  { docId: "D4", customer: "D", lot: "B", startTime: "15:00", hasOverride: false },
];

test("รอบที่ถึงแล้วเท่านั้น ไม่มีรอบอนาคต", () => {
  const rounds = getReachedRounds("2026-12-08", bkk("2026-12-08T15:30:00")).map((r) => r.startTime);
  assert.deepEqual(rounds, ["07:00", "11:00", "15:00"]);
  const late = getReachedRounds("2026-12-08", bkk("2026-12-09T04:00:00")).map((r) => r.startTime);
  assert.deepEqual(late, ["07:00", "11:00", "15:00", "19:00", "23:00", "03:00"]);
});

test("ตัวเลือกรอบ: ตอนนี้/ตรวจครบ/ลืม", () => {
  const reached = getReachedRounds("2026-12-08", bkk("2026-12-08T15:30:00"));
  const options = buildRoundOptions({ underpaidCustomers: underpaid, lot: "A", reachedRounds: reached, currentStartTime: "15:00" });
  assert.deepEqual(options.map((o) => o.label), [
    "07:00 · รอตรวจ 1 (ลืม)",
    "11:00 · ตรวจครบ",
    "15:00 (ตอนนี้) · รอตรวจ 1",
  ]);
  const lotB = buildRoundOptions({ underpaidCustomers: underpaid, lot: "B", reachedRounds: reached, currentStartTime: "15:00" });
  assert.equal(lotB[0].label, "07:00"); // ไม่มีลูกค้าให้ตรวจ ไม่ต่อท้าย
});

test("pickRound: ใช้ที่จำไว้ถ้ายังถึงรอบแล้ว ไม่งั้นกลับรอบปัจจุบัน", () => {
  const reached = getReachedRounds("2026-12-08", bkk("2026-12-08T15:30:00"));
  assert.equal(pickRound({ stored: "11:00", reachedRounds: reached, currentStartTime: "15:00" }), "11:00");
  assert.equal(pickRound({ stored: "19:00", reachedRounds: reached, currentStartTime: "15:00" }), "15:00");
  assert.equal(pickRound({ stored: "", reachedRounds: reached, currentStartTime: "15:00" }), "15:00");
});

test("คำเตือนรอบก่อน/รอบหลัง ดูตามลูกค้าคนเดียวกัน", () => {
  const d1Eleven = underpaid[1];
  assert.equal(hasEarlierUnchecked(underpaid, d1Eleven), true); // 07:00 ของ D1 ยังไม่ตรวจ
  assert.equal(hasEarlierUnchecked(underpaid, underpaid[2]), false); // D2 ไม่มีรอบก่อน
  assert.equal(hasLaterChecked(underpaid, underpaid[0]), true); // D1 ตรวจ 11:00 แล้ว
  assert.equal(hasLaterChecked(underpaid, underpaid[3]), false);
});

test("รอบ 03:00 ถือว่าหลัง 23:00 (ลำดับของวันจอด)", () => {
  const list = [
    { docId: "X", lot: "A", startTime: "23:00", hasOverride: false },
    { docId: "X", lot: "A", startTime: "03:00", hasOverride: true },
  ];
  assert.equal(hasLaterChecked(list, list[0]), true);
  assert.equal(hasEarlierUnchecked(list, list[1]), true);
});

test("ตัวกรองสถานะ: แสดงเฉพาะที่มีอยู่จริงพร้อมจำนวน", () => {
  const options = buildStatusFilterOptions(["booked", "booked", "vacant", "ticket-check", "closed"]);
  assert.deepEqual(options.map((o) => `${o.key}:${o.count}`), ["all:5", "ticket-check:1", "booked:2"]);
});

test("สิทธิ์ตั๋วเก่ากว่าบันทึกตรวจของเมื่อวาน = ค้าง", () => {
  const t = (s) => bkk(s).toISOString();
  assert.equal(isSnapshotStale({ snapshotUpdatedAt: t("2026-12-09T00:54:00"), latestPreviousDayInspectionAt: t("2026-12-09T05:40:00") }), true);
  assert.equal(isSnapshotStale({ snapshotUpdatedAt: t("2026-12-09T06:02:00"), latestPreviousDayInspectionAt: t("2026-12-09T05:40:00") }), false);
  assert.equal(isSnapshotStale({ snapshotUpdatedAt: "", latestPreviousDayInspectionAt: t("2026-12-09T05:40:00") }), false);
  assert.equal(isSnapshotStale({ snapshotUpdatedAt: t("2026-12-09T06:02:00"), latestPreviousDayInspectionAt: "" }), false);
});

console.log(`\n${passed} tests passed`);
