import { requireRole, ROLE } from "../../../lib/auth";
import { getCustomerSummaryData, getFieldInspectionLogs, getRoundDaysData } from "../../../lib/sheets";
import { buildLateTickets } from "../../../lib/lot-usage";
import { getCurrentOperationalDateIso, ROUND_PAYMENT_START_DATE } from "../../../lib/operational-day";
import { buildFollowUp, normalizeFollowUpRange } from "../../../lib/follow-up";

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
    const [summary, inspectionLogs] = await Promise.all([
      getCustomerSummaryData({ mode: "range", startDate: range.from, endDate: range.to }),
      getFieldInspectionLogs(),
    ]);
    const followUp = buildFollowUp({ dailyRows: summary.dailyBreakdown, inspectionLogs, from: range.from, to: range.to });
    // คอลัมน์ "จ่ายหลังรอบเริ่ม": มีเฉพาะวันที่ใช้กติกาจ่ายก่อนรอบ (ถ้าช่วงที่เลือกก่อนวันเริ่ม จะไม่มีตัวเลข)
    let lateTickets = null;
    try {
      const roundData = await getRoundDaysData({ from: range.from, to: range.to });
      if (roundData.days.length > 0) {
        const late = buildLateTickets(roundData.days);
        lateTickets = {};
        late.forEach((count, key) => { lateTickets[key] = count; });
        followUp.customers.customers.forEach((customer) => {
          customer.lateTickets = late.get(customer.docId || customer.customerName) || 0;
        });
      }
    } catch (roundErr) {
      console.error("Late tickets error:", roundErr);
    }
    const payload = { ok: true, maxDate: range.maxDate, startDate: ROUND_PAYMENT_START_DATE, lateTicketsAvailable: lateTickets !== null, ...followUp };
    cache.set(cacheKey, { payload, expiresAt: Date.now() + CACHE_MS });
    return res.status(200).json(payload);
  } catch (err) {
    console.error("Follow-up error:", err);
    return res.status(500).json({ error: err.message || "โหลดข้อมูลติดตามไม่สำเร็จ" });
  }
}
