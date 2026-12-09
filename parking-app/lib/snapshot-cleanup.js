// วางแผนลบแถวเก่าของ Payment_Snapshot / Payment_Snapshot_Run (เก็บ 30 วัน) — ฟังก์ชันล้วน ไม่แตะชีต
// ความปลอดภัย: ไม่ลบแถวที่อ่านวันที่ไม่ออก, ไม่ลบ 2 วันล่าสุดเด็ดขาด, ไม่ลบทุกแถวในครั้งเดียว
import { addDaysToIso } from "./operational-day.js";

export const SNAPSHOT_KEEP_DAYS = 30;
export const SNAPSHOT_PROTECT_DAYS = 2;

/**
 * @param {Array}  rows       แถวข้อมูล (ไม่รวมหัวตาราง) ลำดับเดียวกับในชีต
 * @param {string} todayIso   วันที่ปัจจุบัน (ปฏิทิน Bangkok)
 * @param {Function} dateOf   (row) => "YYYY-MM-DD" หรือ "" ถ้าอ่านไม่ได้
 * @returns {{cutoffIso:string, deleteCount:number, ranges:Array<{start:number,end:number}>, refused:string}}
 *   ranges = ช่วงดัชนีแถวข้อมูล (เริ่ม 0, end ไม่รวม) เรียงจากท้ายขึ้นหน้า เพื่อลบทีละช่วงโดยดัชนีไม่เลื่อน
 */
export function planSnapshotCleanup({ rows = [], todayIso, keepDays = SNAPSHOT_KEEP_DAYS, protectDays = SNAPSHOT_PROTECT_DAYS, dateOf }) {
  const cutoffIso = addDaysToIso(todayIso, -Math.max(keepDays, protectDays));
  if (!cutoffIso) return { cutoffIso: "", deleteCount: 0, ranges: [], refused: "วันที่ปัจจุบันไม่ถูกต้อง" };

  const flags = rows.map((row) => {
    const date = dateOf(row);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && date < cutoffIso;
  });
  const deleteCount = flags.filter(Boolean).length;
  if (deleteCount === 0) return { cutoffIso, deleteCount: 0, ranges: [], refused: "" };
  if (deleteCount === rows.length) {
    return { cutoffIso, deleteCount: 0, ranges: [], refused: "จะลบทุกแถวในครั้งเดียว จึงไม่ลบ (ตรวจรูปแบบวันที่ในชีต)" };
  }

  const ranges = [];
  let start = -1;
  flags.forEach((flag, index) => {
    if (flag && start < 0) start = index;
    if (!flag && start >= 0) { ranges.push({ start, end: index }); start = -1; }
  });
  if (start >= 0) ranges.push({ start, end: flags.length });
  ranges.reverse();
  return { cutoffIso, deleteCount, ranges, refused: "" };
}
