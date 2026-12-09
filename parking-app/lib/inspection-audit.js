// กติกา "บันทึกใครแก้อะไร" ของ Field_Inspection_Log — ฟังก์ชันล้วน ไม่ติดต่อ Google Sheets
import { classifyInspectionTiming } from "./operational-day.js";

export const INSPECTION_ACTION_FIRST = "ตรวจครั้งแรก";
export const INSPECTION_ACTION_EDIT = "แก้ไข";

export function inspectionGroupKey(log) {
  const who = log.docId || log.customer || "";
  return `${log.operationalDate}::${who}::${log.lot}::${log.startTime}`;
}

// คำนวณ 3 คอลัมน์ใหม่ของแถวที่กำลังจะบันทึก จากบันทึกเดิมของวันนั้น
export function describeNewInspection(existingLogs, entry, createdAt) {
  const key = inspectionGroupKey(entry);
  let previous = null;
  (existingLogs || []).forEach((log) => {
    if (inspectionGroupKey(log) !== key) return;
    if (!previous || String(log.createdAt || "") >= String(previous.createdAt || "")) previous = log;
  });
  return {
    action: previous ? INSPECTION_ACTION_EDIT : INSPECTION_ACTION_FIRST,
    previousUsed: previous ? Number(previous.actualUsedSlots) || 0 : "",
    timing: classifyInspectionTiming(entry.operationalDate, entry.startTime, createdAt),
  };
}

// แถวเก่าก่อนมี 3 คอลัมน์ใหม่ยังว่างอยู่ — เติมค่าจากลำดับเวลาบันทึกจริง (ไม่แก้ชีต)
export function withDerivedInspectionAudit(logs) {
  const list = (logs || []).map((log) => ({ ...log }));
  const order = list.map((_, index) => index).sort((a, b) => {
    const byTime = String(list[a].createdAt || "").localeCompare(String(list[b].createdAt || ""));
    return byTime || a - b;
  });
  const lastByKey = new Map();
  order.forEach((index) => {
    const log = list[index];
    const key = inspectionGroupKey(log);
    const previous = lastByKey.get(key);
    if (!log.action) log.action = previous ? INSPECTION_ACTION_EDIT : INSPECTION_ACTION_FIRST;
    if (log.previousUsed === "" || log.previousUsed === undefined || log.previousUsed === null) {
      log.previousUsed = previous ? Number(previous.actualUsedSlots) || 0 : "";
    }
    if (!log.timing) log.timing = classifyInspectionTiming(log.operationalDate, log.startTime, log.createdAt);
    lastByKey.set(key, log);
  });
  return list;
}
