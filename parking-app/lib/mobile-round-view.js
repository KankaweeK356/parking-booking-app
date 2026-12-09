// ตรรกะล้วนของหน้า /mobile (เลือกรอบ รายชื่อรอตรวจ ตัวกรองสถานะ) — ไม่แตะ Google Sheets เพื่อทดสอบได้
import { OPERATIONAL_TIME_BLOCKS, hasRoundStarted } from "./operational-day.js";

export function operationalMinutes(startTime) {
  const [hour, minute] = String(startTime || "").split(":").map(Number);
  const value = (hour || 0) * 60 + (minute || 0);
  return value < 420 ? value + 1440 : value;
}

// เห็นเฉพาะรอบที่ถึงเวลาแล้วของวันนี้ (ไม่มีรอบอนาคต)
export function getReachedRounds(operationalDate, now = new Date()) {
  return OPERATIONAL_TIME_BLOCKS.filter((block) => hasRoundStarted(operationalDate, block.startTime, now));
}

export function summarizeRound(underpaidCustomers, lot, startTime) {
  const items = (underpaidCustomers || []).filter((item) => item.lot === lot && item.startTime === startTime);
  const pending = items.filter((item) => !item.hasOverride).length;
  return { total: items.length, pending, checked: items.length - pending };
}

export function buildRoundOptions({ underpaidCustomers, lot, reachedRounds, currentStartTime }) {
  return (reachedRounds || []).map((block) => {
    const summary = summarizeRound(underpaidCustomers, lot, block.startTime);
    const isCurrent = block.startTime === currentStartTime;
    let label = `${block.startTime}${isCurrent ? " (ตอนนี้)" : ""}`;
    if (summary.total > 0) {
      label += summary.pending === 0 ? " · ตรวจครบ" : ` · รอตรวจ ${summary.pending}${isCurrent ? "" : " (ลืม)"}`;
    }
    return { value: block.startTime, label, isCurrent, ...summary };
  });
}

// ค่ารอบที่จำไว้ใช้ได้เฉพาะเมื่อยังเป็นรอบที่ถึงเวลาแล้ว ไม่งั้นกลับไปรอบปัจจุบัน
export function pickRound({ stored, reachedRounds, currentStartTime }) {
  const reached = (reachedRounds || []).map((block) => block.startTime);
  if (stored && reached.includes(stored)) return stored;
  if (reached.includes(currentStartTime)) return currentStartTime;
  return reached[reached.length - 1] || currentStartTime;
}

function sameCustomer(left, right) {
  return (left.docId || left.customer) === (right.docId || right.customer);
}

// ลูกค้าคนนี้ยังมีรอบก่อนหน้า (ในทุกลาน) ที่ยังไม่ได้ตรวจ — สถานะรอบนี้อาจเปลี่ยนเมื่อรอบก่อนถูกบันทึก
export function hasEarlierUnchecked(underpaidCustomers, item) {
  const minutes = operationalMinutes(item.startTime);
  return (underpaidCustomers || []).some(
    (other) => sameCustomer(other, item) && operationalMinutes(other.startTime) < minutes && !other.hasOverride
  );
}

// ลูกค้าคนนี้มีรอบถัดไปที่ตรวจแล้ว — การแก้รอบนี้อาจทำให้สถานะรอบถัดไปเปลี่ยน
export function hasLaterChecked(underpaidCustomers, item) {
  const minutes = operationalMinutes(item.startTime);
  return (underpaidCustomers || []).some(
    (other) => sameCustomer(other, item) && operationalMinutes(other.startTime) > minutes && other.hasOverride
  );
}

export const SLOT_FILTER_GROUPS = [
  { key: "ticket-check", label: "รอตรวจตั๋ว" },
  { key: "unpaid-booking", label: "ไม่ตีตั๋ว" },
  { key: "booked", label: "มีการใช้งาน" },
  { key: "expired", label: "หมดเวลา" },
];

// ตัวกรองสถานะช่อง: แสดงเฉพาะสถานะที่มีอยู่จริง พร้อมจำนวน
export function buildStatusFilterOptions(statuses) {
  const list = statuses || [];
  const options = [{ key: "all", label: "ทั้งหมด", count: list.length }];
  SLOT_FILTER_GROUPS.forEach((group) => {
    const count = list.filter((status) => status === group.key).length;
    if (count > 0) options.push({ ...group, count });
  });
  return options;
}

// สิทธิ์ตั๋วเก่ากว่าบันทึกตรวจของวันก่อนหน้า = มีการบันทึกหลังคำนวณสิทธิ์ล่าสุด
export function isSnapshotStale({ snapshotUpdatedAt, latestPreviousDayInspectionAt }) {
  const snapshot = Date.parse(snapshotUpdatedAt || "");
  const latest = Date.parse(latestPreviousDayInspectionAt || "");
  if (Number.isNaN(snapshot) || Number.isNaN(latest)) return false;
  return latest > snapshot;
}
