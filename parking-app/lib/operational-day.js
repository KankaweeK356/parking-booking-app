export const OPERATIONAL_TIME_BLOCKS = [
  { startTime: "07:00", label: "07:00–11:00", crossesMidnight: false },
  { startTime: "11:00", label: "11:00–15:00", crossesMidnight: false },
  { startTime: "15:00", label: "15:00–19:00", crossesMidnight: false },
  { startTime: "19:00", label: "19:00–23:00", crossesMidnight: false },
  { startTime: "23:00", label: "23:00–03:00 (+1)", crossesMidnight: true },
  { startTime: "03:00", label: "03:00–07:00 (+1)", crossesMidnight: true },
];

export const OPERATIONAL_TIME_VALUES = OPERATIONAL_TIME_BLOCKS.map((block) => block.startTime);

export function isOperationalTimeBlock(value) {
  return OPERATIONAL_TIME_VALUES.includes(String(value || ""));
}

export function addMonthsToIso(dateStr, months) {
  if (!dateStr) return "";
  const [year, month, day] = dateStr.split("-").map(Number);
  if (!year || !month || !day) return "";
  const result = new Date(Date.UTC(year, month - 1 + months, 1));
  const finalDay = Math.min(day, new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate());
  result.setUTCDate(finalDay);
  return result.toISOString().slice(0, 10);
}

// ใช้ UTC เฉพาะสำหรับ "เลขวัน" เพื่อไม่ให้วันที่ถอย 1 วันเมื่อผู้ใช้เปิดจากเวลาไทย
export function addDaysToIso(dateStr, days) {
  const [year, month, day] = String(dateStr || "").split("-").map(Number);
  if (!year || !month || !day || !Number.isInteger(days)) return "";
  const result = new Date(Date.UTC(year, month - 1, day));
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function getCurrentOperationalDateIso(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const value = (type) => parts.find((part) => part.type === type)?.value;
  const date = new Date(Date.UTC(Number(value("year")), Number(value("month")) - 1, Number(value("day"))));
  if (Number(value("hour")) < 7) date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function getNextOperationalDateIso(now = new Date()) {
  return addDaysToIso(getCurrentOperationalDateIso(now), 1);
}

export function formatBangkokDateTime(value = new Date()) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

export function formatBangkokTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isNaN(date.getTime())) {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Bangkok",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date);
  }
  const match = String(value).match(/T(\d{2}:\d{2})/) || String(value).match(/\s(\d{2}:\d{2})/);
  return match ? match[1] : "";
}

export const VERTICAL_ALLOCATION_CUTOVER_DATE = "2026-11-16";

export function isVerticalAllocationActive(operationalDate) {
  return String(operationalDate || "") >= VERTICAL_ALLOCATION_CUTOVER_DATE;
}

// วันปฏิบัติการแรกที่ใช้กติกา "จ่ายก่อนรอบ" (เริ่ม 07:00 ของวันนี้) — คำนวณสิทธิ์ตั๋วรายรอบจากเวลาตีตั๋วจริง
// ก่อนวันนี้ยังใช้ snapshot เดิม แก้ค่านี้ค่าเดียวเพื่อเลื่อนวันเริ่ม
export const ROUND_PAYMENT_START_DATE = "2026-12-10";

export function isRoundPaymentActive(operationalDate) {
  return String(operationalDate || "") >= ROUND_PAYMENT_START_DATE && isVerticalAllocationActive(operationalDate);
}

// วันที่สำหรับสิทธิ์ระหว่างวันอ้างอิงวันปฏิบัติการปัจจุบัน (07:00 ชน 07:00 วันถัดไป)
export function getUrgentAccessDefaultDateIso(now = new Date()) {
  return getCurrentOperationalDateIso(now);
}

export function getBangkokCalendarDateIso(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const value = (type) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function getBangkokMinutesAfterMidnight(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const value = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return (value("hour") * 60) + value("minute");
}

// อนุญาตให้จองรายวันได้ทั้งรอบที่ยังไม่เริ่ม และรอบปัจจุบันที่กำลังดำเนินการอยู่ (จนกว่าจะสิ้นสุดรอบ 4 ชม.)
export function isBeforeOperationalBlockStart(accessDate, startTime, now = new Date()) {
  if (!accessDate || !isOperationalTimeBlock(startTime)) return false;
  const [hour, minute] = String(startTime).split(":").map(Number);
  const [year, month, day] = String(accessDate).split("-").map(Number);
  // Bangkok ไม่มี daylight-saving time และรอบ 03:00 อยู่วันปฏิทินถัดไป
  const blockStart = new Date(Date.UTC(year, month - 1, day + (hour < 7 ? 1 : 0), hour - 7, minute));
  const blockEndMs = blockStart.getTime() + (4 * 60 * 60 * 1000);
  return now.getTime() < blockEndMs;
}

export function getCurrentOperationalBlock(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const value = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  const minutes = (value("hour") * 60) + value("minute");
  const operationalMinutes = minutes < 420 ? minutes + 1440 : minutes;
  return OPERATIONAL_TIME_BLOCKS.find((block) => {
    const [hour, minute] = block.startTime.split(":").map(Number);
    const start = ((hour * 60) + minute) < 420 ? (hour * 60) + minute + 1440 : (hour * 60) + minute;
    return operationalMinutes >= start && operationalMinutes < start + 240;
  }) || OPERATIONAL_TIME_BLOCKS[0];
}

// ---------- กติกาเวลาของการตรวจเช็กหน้างาน (ทุกอย่างอิงเวลาไทย UTC+7 ไม่มี daylight saving) ----------
// ปิดบันทึกทุกรอบของวันปฏิบัติการ D เวลา 05:50 ของวันปฏิทินถัดไป เพื่อให้รอบเช้า (cron 06:xx) คำนวณสิทธิ์ได้ครบก่อน 07:00
export const INSPECTION_CUTOFF_LABEL = "05:50";
const INSPECTION_CUTOFF_MINUTES = 5 * 60 + 50;

function bangkokInstant(isoDate, dayOffset, hour, minute) {
  const [year, month, day] = String(isoDate || "").split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(Date.UTC(year, month - 1, day + dayOffset, hour - 7, minute));
}

export function getInspectionCutoffInstant(operationalDate) {
  return bangkokInstant(operationalDate, 1, Math.floor(INSPECTION_CUTOFF_MINUTES / 60), INSPECTION_CUTOFF_MINUTES % 60);
}

export function isInspectionClosed(operationalDate, now = new Date()) {
  const cutoff = getInspectionCutoffInstant(operationalDate);
  return Boolean(cutoff) && now.getTime() >= cutoff.getTime();
}

export function getRoundStartInstant(operationalDate, startTime) {
  if (!isOperationalTimeBlock(startTime)) return null;
  const [hour, minute] = String(startTime).split(":").map(Number);
  return bangkokInstant(operationalDate, hour < 7 ? 1 : 0, hour, minute);
}

export function getRoundEndInstant(operationalDate, startTime) {
  const start = getRoundStartInstant(operationalDate, startTime);
  return start ? new Date(start.getTime() + 4 * 60 * 60 * 1000) : null;
}

export function hasRoundStarted(operationalDate, startTime, now = new Date()) {
  const start = getRoundStartInstant(operationalDate, startTime);
  return Boolean(start) && now.getTime() >= start.getTime();
}

// ในรอบ = บันทึกก่อนรอบนั้นสิ้นสุด, ย้อนหลัง = บันทึกหลังรอบนั้นสิ้นสุดแล้ว
export const INSPECTION_TIMING_IN_ROUND = "ในรอบ";
export const INSPECTION_TIMING_BACKFILL = "ย้อนหลัง";
export function classifyInspectionTiming(operationalDate, startTime, createdAt) {
  const end = getRoundEndInstant(operationalDate, startTime);
  const created = new Date(createdAt);
  if (!end || Number.isNaN(created.getTime())) return "";
  return created.getTime() >= end.getTime() ? INSPECTION_TIMING_BACKFILL : INSPECTION_TIMING_IN_ROUND;
}

export function getPreviousOperationalBlock(startTime) {
  const index = OPERATIONAL_TIME_VALUES.indexOf(String(startTime || ""));
  return OPERATIONAL_TIME_BLOCKS[(index <= 0 ? OPERATIONAL_TIME_BLOCKS.length : index) - 1];
}
