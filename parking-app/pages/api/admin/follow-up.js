import { requireRole, ROLE } from "../../../lib/auth";
import { getCustomerDayArchive, getCustomerSummaryData, getFieldInspectionLogs, getRoundDaysData, getTicketDayArchive, getTicketDayRows } from "../../../lib/sheets";
import { attachTickets } from "../../../lib/ticket-report";
import { buildCustomerDays, buildInspectionCoverage, legacyCustomerDays, summarizeCustomers } from "../../../lib/customer-days";
import { getCurrentOperationalDateIso, ROUND_PAYMENT_START_DATE } from "../../../lib/operational-day";
import { buildStaffFollowUp, normalizeFollowUpRange } from "../../../lib/follow-up";

// แคชในหน่วยความจำสั้น ๆ กันการกดซ้ำอ่านชีตหนักทุกครั้ง (วันที่ปิดแล้วข้อมูลไม่เปลี่ยนบ่อย)
const CACHE_MS = 55 * 1000;
const cache = new Map();

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const session = await requireRole(req, res, [ROLE.ADMIN]);
  if (!session) return;
  res.setHeader("Cache-Control", "private, no-store");

  let range;
  try {
    range = normalizeFollowUpRange({
      from: String(req.query.from || ""),
      to: String(req.query.to || ""),
      currentOperationalDate: getCurrentOperationalDateIso(),
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const cacheKey = `${range.from}|${range.to}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now() && req.query.force !== "true") {
    return res.status(200).json(hit.payload);
  }

  try {
    const hasOldDays = range.from < ROUND_PAYMENT_START_DATE;
    const [summary, inspectionLogs, roundData, archive] = await Promise.all([
      hasOldDays ? getCustomerSummaryData({ mode: "range", startDate: range.from, endDate: range.to }) : Promise.resolve({ dailyBreakdown: [] }),
      getFieldInspectionLogs(),
      getRoundDaysData({ from: range.from, to: range.to }),
      getCustomerDayArchive({ from: range.from, to: range.to }),
    ]);

    // แต่ละวันใช้กติกาที่มีผลในวันนั้น: ก่อนวันเริ่ม = ตัวเลขที่บันทึกไว้, หลังวันเริ่ม = คำนวณรายรอบ (หรือผลที่เก็บไว้ ถ้าตั๋ว MIS ไม่ครอบคลุมแล้ว)
    const oldRows = legacyCustomerDays((summary.dailyBreakdown || []).filter((row) => row.date < ROUND_PAYMENT_START_DATE));
    const liveDates = new Set(roundData.days.map((day) => day.date));
    const liveRows = roundData.days.flatMap((day) => buildCustomerDays(day));
    const archivedRows = archive.filter((row) => row.date >= ROUND_PAYMENT_START_DATE && !liveDates.has(row.date));
    const archivedDates = new Set(archivedRows.map((row) => row.date));

    // ยอดตั๋วของแต่ละวัน (ตั๋วเกิน / คนไม่จอง) ให้ตรงกับแท็บการใช้ลาน
    const [liveTickets, ticketArchive] = await Promise.all([getTicketDayRows(roundData), getTicketDayArchive({ from: range.from, to: range.to })]);
    const tickets = attachTickets([...liveRows, ...archivedRows], [...liveTickets, ...ticketArchive.filter((row) => !liveDates.has(row.date))]);

    const staff = buildStaffFollowUp(inspectionLogs, { from: range.from, to: range.to });
    staff.coverage = buildInspectionCoverage(roundData.needs, inspectionLogs);

    const payload = {
      ok: true,
      range: { from: range.from, to: range.to },
      maxDate: range.maxDate,
      startDate: ROUND_PAYMENT_START_DATE,
      missingDays: roundData.skippedDays.filter((date) => !archivedDates.has(date)),
      ticketsStale: roundData.ticketsStale,
      customers: summarizeCustomers([...oldRows, ...tickets.rows]),
      tickets: { total: tickets.tickets, unbooked: tickets.unbooked },
      staff,
    };
    cache.set(cacheKey, { payload, expiresAt: Date.now() + CACHE_MS });
    return res.status(200).json(payload);
  } catch (err) {
    console.error("Follow-up error:", err);
    return res.status(500).json({ error: err.message || "โหลดข้อมูลติดตามไม่สำเร็จ" });
  }
}
