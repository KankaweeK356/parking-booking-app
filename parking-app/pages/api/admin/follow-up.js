import { requireRole, ROLE } from "../../../lib/auth";
import { clearReportReads, getCustomerDayArchive, getCustomerSummaryData, getReportSources, getRoundDaysData, getTicketDayArchive, getTicketDayRows } from "../../../lib/sheets";
import { attachTickets } from "../../../lib/ticket-report";
import { buildCustomerDays, buildInspectionCoverage, legacyCustomerDays, recordedCustomerDays, summarizeCustomers } from "../../../lib/customer-days";
import { addDaysToIso, getCurrentOperationalDateIso, ROUND_PAYMENT_START_DATE } from "../../../lib/operational-day";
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
    if (req.query.force === "true") clearReportReads();
    const hasOldDays = range.from < ROUND_PAYMENT_START_DATE;
    const [{ inspectionLogs }, roundData, archive] = await Promise.all([
      getReportSources(),
      getRoundDaysData({ from: range.from, to: range.to }),
      getCustomerDayArchive({ from: range.from, to: range.to }),
    ]);

    // แต่ละวันใช้กติกาที่มีผลในวันนั้น: ก่อนวันเริ่ม = ตัวเลขที่บันทึกไว้, หลังวันเริ่ม = ใช้ข้อมูลที่เก็บถาวรก่อนข้อมูลสด (ตัวเลขย้อนหลังไม่ขยับ)
    const archivedRows = archive.filter((row) => row.date >= ROUND_PAYMENT_START_DATE);
    const archivedDates = new Set(archivedRows.map((row) => row.date));
    const liveRows = roundData.days.filter((day) => !archivedDates.has(day.date)).flatMap((day) => buildCustomerDays(day));
    const uncovered = roundData.skippedDays.filter((date) => !archivedDates.has(date));

    // วันที่ไม่มีทั้งตั๋วสดและผลที่เก็บไว้ ใช้ยอดที่บันทึกใน Customer_Summary ตาม logic เก่า (ต้องอ่านถึงวันถัดจากช่วงที่เลือก)
    const summary = hasOldDays || uncovered.length > 0
      ? await getCustomerSummaryData({ mode: "range", startDate: range.from, endDate: addDaysToIso(range.to, 1) })
      : { dailyBreakdown: [] };
    const oldRows = legacyCustomerDays((summary.dailyBreakdown || []).filter((row) => row.date < ROUND_PAYMENT_START_DATE && row.date <= range.to));
    const recorded = recordedCustomerDays(summary.dailyBreakdown || [], uncovered);

    // ยอดตั๋วของแต่ละวัน (ตั๋วเกิน / คนไม่จอง) ให้ตรงกับแท็บการใช้ลาน โดยข้อมูลที่เก็บถาวรชนะข้อมูลสด
    const [liveTickets, ticketArchive] = await Promise.all([getTicketDayRows(roundData), getTicketDayArchive({ from: range.from, to: range.to })]);
    const archivedTicketDates = new Set(ticketArchive.map((row) => row.date));
    const tickets = attachTickets(
      [...archivedRows, ...liveRows, ...recorded.rows],
      [...ticketArchive, ...liveTickets.filter((row) => !archivedTicketDates.has(row.date)), ...recorded.ticketRows],
    );
    const oldLogicDays = Array.from(new Set([...oldRows.map((row) => row.date), ...recorded.dates])).sort();

    const staff = buildStaffFollowUp(inspectionLogs, { from: range.from, to: range.to });
    staff.coverage = buildInspectionCoverage(roundData.needs, inspectionLogs);

    const payload = {
      ok: true,
      range: { from: range.from, to: range.to },
      maxDate: range.maxDate,
      startDate: ROUND_PAYMENT_START_DATE,
      missingDays: uncovered.filter((date) => !recorded.dates.includes(date)),
      recordedDays: recorded.dates,
      oldLogicDays,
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
