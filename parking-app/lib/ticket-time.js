// อ่านเวลาซื้อตั๋วจาก tbt_DailyFee ให้เป็นเวลาไทยเสมอ (UTC+7) — ฟังก์ชันล้วน ทดสอบได้
// CreateDate อาจมาเป็นข้อความ "2026-12-09 07:50:52", ISO ไม่มีเขตเวลา, "09/12/2026 07:50:52" หรือเลข serial ของ Google Sheets
// ค่าที่ไม่ระบุเขตเวลาถือเป็นเวลาไทย ส่วน ISO ที่มี Z หรือ +hh:mm ใช้ตามที่ระบุ
const BANGKOK_OFFSET_HOURS = 7;
const SHEETS_EPOCH_DAYS = 25569; // 1970-01-01 เมื่อเทียบกับ serial ของ Google Sheets

function bangkokWallClockToMs(year, month, day, hour, minute, second) {
  return Date.UTC(year, month - 1, day, hour - BANGKOK_OFFSET_HOURS, minute, second);
}

export function parseTicketInstant(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 30000 || value > 80000) return null;
    const hasTime = Math.abs(value - Math.floor(value)) > 1e-9;
    const wallMs = Math.round((value - SHEETS_EPOCH_DAYS) * 86400000);
    return { ms: wallMs - BANGKOK_OFFSET_HOURS * 3600000, hasTime };
  }
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d+(\.\d+)?$/.test(text)) return parseTicketInstant(Number(text));

  // ISO ที่ระบุเขตเวลาชัดเจน
  if (/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const ms = Date.parse(text);
    return Number.isNaN(ms) ? null : { ms, hasTime: true };
  }

  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  let parts = null;
  if (match) {
    parts = { year: +match[1], month: +match[2], day: +match[3], time: match[4] !== undefined ? [+match[4], +match[5], +(match[6] || 0)] : null };
  } else {
    match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (match) parts = { year: +match[3], month: +match[2], day: +match[1], time: match[4] !== undefined ? [+match[4], +match[5], +(match[6] || 0)] : null };
  }
  if (!parts || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31) return null;
  const [hour, minute, second] = parts.time || [0, 0, 0];
  // "00:00:00" ที่มาจากคอลัมน์วันที่ล้วน ๆ ถือว่าไม่มีเวลา
  const hasTime = Boolean(parts.time) && (hour !== 0 || minute !== 0 || second !== 0);
  return { ms: bangkokWallClockToMs(parts.year, parts.month, parts.day, hour, minute, second), hasTime };
}

// ตั๋วที่มีแต่วันที่ ไม่มีเวลา: นับเป็นของรอบแรกของวันนั้น (ก่อน 07:00 ของวันที่ระบุ)
export function dateOnlyTicketInstantMs(isoDate) {
  const [year, month, day] = String(isoDate || "").split("-").map(Number);
  if (!year || !month || !day) return null;
  return bangkokWallClockToMs(year, month, day, 6, 59, 59);
}

// instant ของตั๋วหนึ่งใบ: ใช้ CreateDate ที่มีเวลา, ถ้าไม่มีเวลาใช้วันที่ของ CreateDate/Docdate เป็นตั๋วก่อนรอบแรก
export function resolveTicketInstant({ createDate, docDate }) {
  const created = parseTicketInstant(createDate);
  if (created?.hasTime) return { ms: created.ms, hasTime: true };
  const dateSource = created || parseTicketInstant(docDate);
  if (!dateSource) return null;
  const iso = new Date(dateSource.ms + BANGKOK_OFFSET_HOURS * 3600000).toISOString().slice(0, 10);
  return { ms: dateOnlyTicketInstantMs(iso), hasTime: false };
}
