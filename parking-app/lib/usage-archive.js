// แปลงผลการใช้ลานรายวัน <-> แถวในชีต Lot_Usage_Daily (ฟังก์ชันล้วน ไม่แตะชีต)
// เก็บระดับ ลาน × รอบ ต่อวัน (ประมาณ ลาน×6 แถว/วัน) เพื่อดูย้อนหลังหลังจาก MIS ลบตั๋วเก่าไปแล้ว
import { OPERATIONAL_TIME_BLOCKS } from "./operational-day.js";

export const LOT_USAGE_HEADERS = ["Operational_Date", "Lot", "Round", "Slot_Count", "Used", "Inspected", "Booked", "Paid", "Extra_Slots", "Recorded_At"];

export function buildArchiveRows({ date, groups = [], extras = [], inspectedKeys = [], slotCountByLot = {}, recordedAt }) {
  const inspected = new Set(inspectedKeys);
  const rows = [];
  Object.keys(slotCountByLot).forEach((lot) => {
    OPERATIONAL_TIME_BLOCKS.forEach((block) => {
      const lotGroups = groups.filter((group) => group.lot === lot && group.startTime === block.startTime);
      const lotExtras = extras.filter((extra) => extra.lot === lot && extra.startTime === block.startTime);
      const used = lotGroups.reduce((sum, group) => sum + (group.actualUsed || 0), 0) + lotExtras.length;
      const booked = lotGroups.reduce((sum, group) => sum + (group.contracted || 0), 0);
      const paid = lotGroups.reduce((sum, group) => sum + (group.paid || 0), 0);
      rows.push([date, lot, block.startTime, slotCountByLot[lot], used, inspected.has(`${lot}::${block.startTime}`) ? "Y" : "N", booked, paid, lotExtras.length, recordedAt]);
    });
  });
  return rows;
}

export function parseArchiveRows(values = []) {
  return values
    .map((row) => ({
      date: String(row[0] || "").trim(),
      lot: String(row[1] || "").trim(),
      startTime: String(row[2] || "").trim(),
      slotCount: Number(row[3]) || 0,
      used: Number(row[4]) || 0,
      inspected: String(row[5] || "").trim() === "Y",
      booked: Number(row[6]) || 0,
      paid: Number(row[7]) || 0,
      extra: Number(row[8]) || 0,
    }))
    .filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.lot && row.startTime);
}

// วันที่ปิดแล้วที่ควรเก็บในรอบ cron: cron รันหลังเที่ยงคืน (ปฏิทิน) วันปฏิบัติการของเมื่อวานยังเปิดถึง 07:00 / 05:50
// จึงเก็บ 3 วันย้อนหลังที่ปิดแล้ว (ปฏิทินวันนี้ − 2, −3, −4) ซ้ำได้ ไม่เขียนซ้ำถ้ามีอยู่แล้ว
export function archiveTargetDates(todayIso, startDate, addDays) {
  return [2, 3, 4].map((n) => addDays(todayIso, -n)).filter((date) => date && date >= startDate).sort();
}
