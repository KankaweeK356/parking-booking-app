import { requireRole, ROLE } from "../../../lib/auth";
import { clearReportReads, getLotUsageArchive, getRoundDaysData, getTicketDayArchive, getTicketDayRows } from "../../../lib/sheets";
import { addDaysToIso, getCurrentOperationalDateIso } from "../../../lib/operational-day";
import { summarizeTicketReport } from "../../../lib/ticket-report";
import { normalizeFollowUpRange } from "../../../lib/follow-up";
import { buildLotUsage, USAGE_THRESHOLDS } from "../../../lib/lot-usage";

// แท็บ "การใช้ลาน": เฉพาะวันที่ปิดแล้ว และเฉพาะวันที่ใช้กติกาจ่ายก่อนรอบ (Admin เท่านั้น)
const CACHE_MS = 55 * 1000;
const cache = new Map();

// ตารางจอง/จ่ายจริง: วันที่ตั๋วยังอยู่ใน MIS คำนวณสด วันที่เก่ากว่านั้นใช้ชุดที่ cron เก็บไว้
async function buildReport(range, roundData) {
  const dates = [];
  for (let date = range.from; date <= range.to; date = addDaysToIso(date, 1)) dates.push(date);
  const [liveRows, archive] = await Promise.all([getTicketDayRows(roundData), getTicketDayArchive({ from: range.from, to: range.to })]);
  const liveDates = new Set(roundData.days.map((day) => day.date));
  const archived = archive.filter((row) => !liveDates.has(row.date));
  const covered = dates.filter((date) => liveDates.has(date) || archived.some((row) => row.date === date));
  return {
    ...summarizeTicketReport([...liveRows, ...archived], { slotCountByLot: roundData.slotCountByLot, dates: covered }),
    coveredDays: covered,
    missingDays: dates.filter((date) => !covered.includes(date)),
  };
}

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
  if (hit && hit.expiresAt > Date.now() && req.query.force !== "true") return res.status(200).json(hit.payload);

  try {
    if (req.query.force === "true") clearReportReads();
    const live = await getRoundDaysData({ from: range.from, to: range.to });
    // วันที่ตั๋ว MIS ไม่ครอบคลุมแล้ว ใช้ผลที่ cron เก็บไว้ในชีต (ไม่มีรายลูกค้า) ถ้ามี
    const archive = await getLotUsageArchive({ from: range.from, to: range.to });
    const liveDates = new Set(live.days.map((day) => day.date));
    const archived = archive.filter((row) => !liveDates.has(row.date));
    const archivedDates = new Set(archived.map((row) => row.date));
    const stillSkipped = live.skippedDays.filter((date) => !archivedDates.has(date));
    const report = await buildReport(range, live);
    const payload = {
      ok: true,
      range: { from: range.from, to: range.to },
      startDate: live.startDate,
      skippedDays: stillSkipped,
      archivedDays: Array.from(archivedDates).sort(),
      ticketsFrom: live.ticketsFrom,
      ticketsStale: live.ticketsStale,
      thresholds: USAGE_THRESHOLDS,
      report,
      ...buildLotUsage({ days: live.days, slotCountByLot: live.slotCountByLot, archived }),
    };
    cache.set(cacheKey, { payload, expiresAt: Date.now() + CACHE_MS });
    return res.status(200).json(payload);
  } catch (err) {
    console.error("Lot usage error:", err);
    return res.status(500).json({ error: err.message || "โหลดข้อมูลการใช้ลานไม่สำเร็จ" });
  }
}
