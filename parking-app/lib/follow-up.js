// ตรรกะล้วนของหน้า "ติดตามลูกค้าและงานจัดพื้นที่" — ไม่ติดต่อ Google Sheets เพื่อทดสอบได้
import { OPERATIONAL_TIME_BLOCKS } from "./operational-day.js";
import { withDerivedInspectionAudit } from "./inspection-audit.js";

export const FOLLOW_UP_MIN_DATE = "2026-11-16"; // วันเริ่มจัดสิทธิ์แนวตั้ง ข้อมูลก่อนหน้านี้ไม่ใช่รูปแบบเดียวกัน
export const FOLLOW_UP_MAX_DAYS = 31;

function isoDayNumber(iso) {
  return Math.round(Date.parse(`${iso}T00:00:00Z`) / 86400000);
}

function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

// ช่วงที่เลือกได้: เฉพาะวันที่ปิดแล้ว (ไม่เกินวันปฏิบัติการปัจจุบัน − 1), ไม่ก่อนวันเริ่มระบบ, ไม่เกิน 31 วัน
export function normalizeFollowUpRange({ from, to, currentOperationalDate }) {
  if (!isIsoDate(from) || !isIsoDate(to)) throw new Error("รูปแบบวันที่ไม่ถูกต้อง");
  const maxDate = new Date((isoDayNumber(currentOperationalDate) - 1) * 86400000).toISOString().slice(0, 10);
  if (from > to) throw new Error("วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด");
  if (from < FOLLOW_UP_MIN_DATE) throw new Error(`ข้อมูลเริ่มตั้งแต่ ${FOLLOW_UP_MIN_DATE}`);
  if (to > maxDate) throw new Error("เลือกได้เฉพาะวันที่ปิดแล้ว (ถึงเมื่อวาน)");
  if (isoDayNumber(to) - isoDayNumber(from) + 1 > FOLLOW_UP_MAX_DAYS) throw new Error(`เลือกได้ไม่เกิน ${FOLLOW_UP_MAX_DAYS} วัน`);
  return { from, to, maxDate };
}

function actorKey(log) {
  return log.createdByEmployeeId || log.createdByName || "ไม่ระบุ";
}

export function buildStaffFollowUp(inspectionLogs, { from, to }) {
  // เติม Action/Timing ให้แถวเก่าจากประวัติทั้งหมดก่อน แล้วค่อยกรองช่วงวันที่
  const derived = withDerivedInspectionAudit(inspectionLogs || []).filter(
    (log) => log.operationalDate >= from && log.operationalDate <= to
  );
  const team = { records: derived.length, first: 0, edits: 0, inRound: 0, backfill: 0, customers: 0 };
  const customerDays = new Set();
  const byRound = new Map(OPERATIONAL_TIME_BLOCKS.map((block) => [block.startTime, { startTime: block.startTime, records: 0, inRound: 0, backfill: 0, customers: new Set() }]));
  const byPerson = new Map();

  derived.forEach((log) => {
    // ตรวจครั้งที่ 2 ที่ตัวเลขเท่าเดิมไม่ใช่การแก้ไข — นับเฉพาะที่ตัวเลขเปลี่ยน
    const changed = log.action === "แก้ไข" && Number(log.previousUsed) !== Number(log.actualUsedSlots);
    if (log.action !== "แก้ไข") team.first += 1;
    if (changed) team.edits += 1;
    if (log.timing === "ย้อนหลัง") team.backfill += 1; else team.inRound += 1;
    customerDays.add(`${log.operationalDate}::${log.docId || log.customer}`);

    const round = byRound.get(log.startTime);
    if (round) {
      round.records += 1;
      if (log.timing === "ย้อนหลัง") round.backfill += 1; else round.inRound += 1;
      round.customers.add(`${log.operationalDate}::${log.docId || log.customer}`);
    }

    const key = actorKey(log);
    if (!byPerson.has(key)) {
      byPerson.set(key, { key, name: log.createdByName || key, employeeId: log.createdByEmployeeId || "", records: 0, edits: 0, backfill: 0, days: new Set(), items: [] });
    }
    const person = byPerson.get(key);
    person.records += 1;
    if (changed) person.edits += 1;
    if (log.timing === "ย้อนหลัง") person.backfill += 1;
    person.days.add(log.operationalDate);
    person.items.push({
      createdAt: log.createdAt,
      operationalDate: log.operationalDate,
      customer: log.customer,
      docId: log.docId,
      lot: log.lot,
      startTime: log.startTime,
      contractedSlots: log.contractedSlots,
      actualUsedSlots: log.actualUsedSlots,
      action: log.action,
      previousUsed: log.previousUsed,
      timing: log.timing,
    });
  });
  team.customers = customerDays.size;

  const rounds = Array.from(byRound.values()).map((round) => ({
    startTime: round.startTime,
    records: round.records,
    inRound: round.inRound,
    backfill: round.backfill,
    customers: round.customers.size,
  }));
  const people = Array.from(byPerson.values())
    .map((person) => ({
      key: person.key,
      name: person.name,
      employeeId: person.employeeId,
      records: person.records,
      edits: person.edits,
      backfill: person.backfill,
      daysCount: person.days.size,
      items: person.items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    }))
    .sort((a, b) => b.records - a.records || a.name.localeCompare(b.name, "th"));

  return { team, rounds, people };
}
