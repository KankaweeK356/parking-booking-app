import { appendBookingChangeLog, appendUrgentAccessLogs, closeBookingRow, createBookingBatch, getDashboardData } from "../../lib/sheets";
import { addDaysToIso, getCurrentOperationalBlock, getCurrentOperationalDateIso, INSPECTION_CUTOFF_LABEL, isInspectionClosed, isRoundPaymentActive } from "../../lib/operational-day";
import { requireRole, ROLE } from "../../lib/auth";
import { invalidateDashboardCache } from "../../lib/dashboard-cache";

// จัดพื้นที่เพิ่มช่องรายวัน (ปุ่ม +) และยกเลิกช่องเพิ่มที่ตัวเองเพิ่ม — เฉพาะรอบปัจจุบันของวันปฏิบัติการปัจจุบัน
const CANCEL_REASONS = ["กดผิด", "ลูกค้าย้ายรถออก", "อื่นๆ"];
const inFlightExtra = new Set();

function currentRoundGuard(date, startTime) {
  if (!isRoundPaymentActive(date)) return "ฟังก์ชันนี้ใช้ได้ตั้งแต่วันเริ่มกติกาจ่ายก่อนรอบเป็นต้นไป";
  if (date !== getCurrentOperationalDateIso()) return "ทำได้เฉพาะวันปฏิบัติการปัจจุบัน";
  if (startTime !== getCurrentOperationalBlock().startTime) return "ทำได้เฉพาะรอบปัจจุบันเท่านั้น";
  if (isInspectionClosed(date)) return `ปิดบันทึกผลตรวจแล้ว (เส้นตาย ${INSPECTION_CUTOFF_LABEL} น.)`;
  return "";
}

export default async function handler(req, res) {
  const session = await requireRole(req, res, [ROLE.ADMIN, ROLE.CS, ROLE.FIELD]);
  if (!session) return;
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { action, customer = "", lot = "", slot = "", reason = "", note = "", rowNumber } = req.body || {};
  const date = getCurrentOperationalDateIso();
  const startTime = getCurrentOperationalBlock().startTime;

  try {
    const blocked = currentRoundGuard(date, startTime);
    if (blocked) return res.status(409).json({ error: blocked });

    if (action === "add") {
      if (!customer || !lot || !slot) return res.status(400).json({ error: "ข้อมูลไม่ครบถ้วน (ลูกค้า, ลาน, ช่อง)" });
      const dashboard = await getDashboardData(date);
      const slotInfo = (dashboard.slots || []).find((item) => item.code === slot);
      if (!slotInfo || slotInfo.lot !== lot) return res.status(400).json({ error: "ช่องที่เลือกไม่อยู่ในลานนี้" });
      if (slotInfo.isClosed || slotInfo.isRoad) return res.status(409).json({ error: "ช่องนี้ปิดใช้งานอยู่" });
      // ช่องที่ถือว่าไม่ว่าง = มีรถ/ตั๋วจ่ายแล้วในรอบนี้ (ตรงกับที่ createBookingBatch ใช้ตัดสิน)
      const occupied = new Set((dashboard.bookings || []).filter((item) => item.startTime === startTime).map((item) => item.slot));
      if (occupied.has(slot)) return res.status(409).json({ error: "ช่องนี้ถูกใช้แล้ว กรุณาเลือกช่องอื่น" });
      const freeInLot = (dashboard.slots || []).filter((item) => item.lot === lot && !item.isClosed && !item.isRoad && !occupied.has(item.code)).length;
      if (freeInLot === 0) return res.status(409).json({ error: "ลานเต็ม ติดต่อบริการลูกค้า" });

      // กันกดซ้ำ/สองคนกดช่องเดียวกันพร้อมกัน (ภายใน instance เดียวกัน; ด่านสุดท้ายคือการตรวจช่องซ้ำใน createBookingBatch)
      const lockKey = `${slot}::${startTime}`;
      if (inFlightExtra.has(lockKey)) return res.status(409).json({ error: "กำลังบันทึกช่องนี้อยู่ กรุณารอสักครู่" });
      inFlightExtra.add(lockKey);
      try {
        await createBookingBatch({
          customer, lot, slots: [slot], startDate: date, endDate: date, startTime, startTimes: [startTime],
          reason: "จองเพิ่มระหว่างวัน", actor: session, bookingType: "Urgent",
        });
        await appendUrgentAccessLogs({
          customer, accessDate: date,
          entries: [{ lot, slot, number: slotInfo.number || "", startTime }],
          note: note || "เพิ่มช่องโดยจัดพื้นที่", actionType: "จองเพิ่ม", actor: session,
        });
      } finally {
        inFlightExtra.delete(lockKey);
      }
      invalidateDashboardCache();
      return res.status(200).json({ ok: true, slot, startTime });
    }

    if (action === "cancel") {
      if (!rowNumber) return res.status(400).json({ error: "ต้องระบุรายการที่จะยกเลิก" });
      if (!CANCEL_REASONS.includes(reason)) return res.status(400).json({ error: "ต้องเลือกเหตุผลการยกเลิก" });
      if (reason === "อื่นๆ" && !String(note || "").trim()) return res.status(400).json({ error: "กรุณาพิมพ์เหตุผลเพิ่มเติม" });
      const dashboard = await getDashboardData(date);
      const extra = (dashboard.roundPayment?.extras || []).find((item) => Number(item.rowNumber) === Number(rowNumber));
      if (!extra || extra.startTime !== startTime) return res.status(404).json({ error: "ไม่พบช่องเพิ่มของรอบนี้" });
      // จัดพื้นที่ยกเลิกได้เฉพาะช่องที่ตัวเองเพิ่ม (Admin / บริการลูกค้ายกเลิกได้ทั้งหมด)
      if (session.role === ROLE.FIELD && extra.createdByEmployeeId !== session.employeeId) {
        return res.status(403).json({ error: "ยกเลิกได้เฉพาะช่องที่คุณเพิ่มเอง" });
      }
      const detail = reason === "อื่นๆ" ? `อื่นๆ: ${String(note).trim()}` : reason;
      await closeBookingRow({ rowNumber: Number(rowNumber), endDate: addDaysToIso(date, -1), reason: "ยกเลิก (คีย์ผิด)", actor: session });
      await appendBookingChangeLog({
        action: `ยกเลิกช่องเพิ่มโดย ${session.role}: ${detail}`,
        customer: extra.customer, lot: extra.lot, slot: extra.slot, rowNumber: Number(rowNumber),
        oldStartDate: date, oldEndDate: date, oldStartTime: extra.startTime,
        newStartDate: date, newEndDate: addDaysToIso(date, -1), newStartTime: extra.startTime,
        actor: session,
      });
      invalidateDashboardCache();
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "ไม่รู้จักการทำงานนี้" });
  } catch (err) {
    return res.status(409).json({ error: err.message || "ทำรายการไม่สำเร็จ" });
  }
}
