// คำนวณสิทธิ์ตั๋วรายรอบ (กติกาใหม่: จ่ายก่อนรอบ) — ฟังก์ชันล้วน ไม่แตะชีต ทดสอบด้วยข้อมูลจำลองได้
//
// หลักคิด
//  - ตั๋ว 1 ใบ = 1 ช่อง 1 รอบ นับรอบตามเวลาตีตั๋วจริง (tbt_DailyFee)
//  - สิทธิ์ที่มี (pool) ของรอบ k = ตั๋วที่เหลือจากรอบก่อน + ตั๋วที่ซื้อระหว่างรอบก่อนหน้า (ก่อนรอบ k เริ่ม)
//  - ลูกค้าที่มีหลายลานในรอบเดียวกัน แบ่งสิทธิ์ตามลำดับลาน (ผู้เรียกส่งตัวเรียงมา)
//  - ช่องที่ใช้เกินสิทธิ์ (ผลตรวจ ใช้ > จ่าย) และช่องเพิ่มรายวัน (กด +) หักจากตั๋วที่ซื้อระหว่างรอบนั้นก่อน
//  - ตั๋วจ่ายแล้วแต่ไม่ได้ใช้ หมดไปกับรอบ (ส่วนของรอบนั้น) ตั๋วที่หักไม่พอ ไม่ติดลบ ไม่ย้อนแก้รอบเก่า
//  - ผลลัพธ์คำนวณจากตั๋วทั้งหมดทุกครั้ง จึงไม่ขึ้นกับว่ากดอัปเดตตอนไหน ตั๋วที่เข้าช้าแก้ตัวเลขให้เอง
import { OPERATIONAL_TIME_VALUES, getRoundStartInstant } from "./operational-day.js";

const ROUND_MS = 4 * 60 * 60 * 1000;

export function roundStartMs(operationalDate, startTime) {
  const start = getRoundStartInstant(operationalDate, startTime);
  return start ? start.getTime() : null;
}

function customerKey(item) {
  return item.docId || item.customer;
}

function toMap(value) {
  if (value instanceof Map) return value;
  return new Map(Object.entries(value || {}));
}

// ผลตรวจล่าสุดของแต่ละ ลูกค้า+ลาน+รอบ และจำนวนครั้งที่ตรวจ
function summarizeInspections(inspectionLogs, operationalDate) {
  const latest = new Map();
  const counts = new Map();
  (inspectionLogs || []).forEach((log) => {
    if (log.operationalDate && operationalDate && log.operationalDate !== operationalDate) return;
    const key = customerKey(log);
    if (!key || !log.lot || !log.startTime) return;
    const groupKey = `${key}::${log.lot}::${log.startTime}`;
    counts.set(groupKey, (counts.get(groupKey) || 0) + 1);
    const existing = latest.get(groupKey);
    if (!existing || String(log.createdAt || "") >= String(existing.createdAt || "")) latest.set(groupKey, log);
  });
  return { latest, counts };
}

function indexTickets(tickets) {
  const byKey = new Map();
  (tickets || []).forEach((ticket) => {
    const key = ticket.docId;
    const quantity = Number(ticket.quantity);
    if (!key || !Number.isFinite(ticket.ms) || !Number.isFinite(quantity) || quantity <= 0) return;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ ms: ticket.ms, quantity });
  });
  return byKey;
}

function sumTickets(list, fromMs, toMs) {
  if (!list || !(toMs > fromMs)) return 0;
  let total = 0;
  list.forEach((ticket) => {
    if (ticket.ms >= fromMs && ticket.ms < toMs) total += ticket.quantity;
  });
  return total;
}

/**
 * @param {object} params
 * @param {string} params.operationalDate  วันปฏิบัติการ (YYYY-MM-DD) เริ่ม 07:00
 * @param {number} params.nowMs            เวลาปัจจุบัน (ms)
 * @param {Array}  params.bookings         การจองปกติ (ไม่ใช่ Urgent) ที่ใช้งานในวันนั้น {rowNumber, docId, customer, lot, slot, startTime}
 * @param {object} params.slotNumberByCode ส่งต่อให้ sortBookings
 * @param {Function} params.sortBookings   (bookings, slotNumberByCode) => เรียงตามรอบ → ลาน → เลขช่อง
 * @param {Array}  params.tickets          [{docId, ms, quantity}] ตั๋วจาก tbt_DailyFee
 * @param {Array}  params.urgentExtras     ช่องเพิ่มรายวันที่ยังใช้งานอยู่ [{docId, customer, lot, startTime}]
 * @param {Array}  params.inspectionLogs   บันทึกการตรวจ
 * @param {Map|object} [params.carryInByDoc]        ตั๋วที่เหลือยกมาจากวันก่อน (carryOutByDoc ของวันก่อน)
 * @param {Map|object} [params.carryDeficitInByDoc] ค้างตั๋วของรอบ 03:00 วันก่อน {deficit}
 */
export function computeRoundPayments({
  operationalDate,
  nowMs,
  bookings = [],
  slotNumberByCode = {},
  sortBookings,
  tickets = [],
  urgentExtras = [],
  inspectionLogs = [],
  carryInByDoc,
  carryDeficitInByDoc,
}) {
  const rounds = OPERATIONAL_TIME_VALUES.map((startTime) => {
    const startMs = roundStartMs(operationalDate, startTime);
    return { startTime, startMs, endMs: startMs + ROUND_MS };
  });
  const carryIn = toMap(carryInByDoc);
  const deficitIn = toMap(carryDeficitInByDoc);
  const ticketsByKey = indexTickets(tickets);
  const { latest, counts } = summarizeInspections(inspectionLogs, operationalDate);

  const urgentCount = new Map();
  const urgentByKeyRound = new Map();
  const urgentInfoByKey = new Map();
  urgentExtras.forEach((extra) => {
    const key = customerKey(extra);
    if (!key || !extra.startTime) return;
    const mapKey = `${key}::${extra.startTime}`;
    urgentCount.set(mapKey, (urgentCount.get(mapKey) || 0) + 1);
    if (!urgentByKeyRound.has(mapKey)) urgentByKeyRound.set(mapKey, []);
    urgentByKeyRound.get(mapKey).push(extra);
    if (!urgentInfoByKey.has(key)) urgentInfoByKey.set(key, { docId: extra.docId || "", customer: extra.customer || "" });
  });

  const byDoc = new Map();
  bookings.forEach((booking) => {
    const key = customerKey(booking);
    if (!byDoc.has(key)) byDoc.set(key, []);
    byDoc.get(key).push(booking);
  });
  urgentInfoByKey.forEach((_, key) => {
    if (!byDoc.has(key)) byDoc.set(key, []);
  });

  const groups = [];
  const statusByBookingRow = new Map();
  const carryOutByDoc = new Map();
  const carryDeficitOutByDoc = new Map();

  byDoc.forEach((docBookings, key) => {
    const sorted = sortBookings ? sortBookings(docBookings, slotNumberByCode) : docBookings;
    const first = sorted[0] || urgentInfoByKey.get(key) || {};
    const byRound = rounds.map(() => []);
    const groupIndex = new Map();
    sorted.forEach((booking) => {
      const roundIndex = rounds.findIndex((round) => round.startTime === booking.startTime);
      if (roundIndex < 0) return;
      const gKey = `${roundIndex}::${booking.lot}`;
      if (!groupIndex.has(gKey)) {
        const group = { lot: booking.lot, roundIndex, bookings: [] };
        groupIndex.set(gKey, group);
        byRound[roundIndex].push(group);
      }
      groupIndex.get(gKey).bookings.push(booking);
    });

    const docTickets = ticketsByKey.get(key) || ticketsByKey.get(first.docId) || [];
    // ยกมาจากวันก่อน: ถ้าวันก่อนมีข้อมูลของลูกค้ารายนี้ ใช้ยอดคงเหลือที่หักช่องเพิ่มแล้ว
    // ถ้าไม่มี ให้นับตั๋วช่วง 4 ชั่วโมงก่อน 07:00 (รอบ 03:00 ของวันก่อน) เป็นสิทธิ์ของรอบแรกเลย
    let pool = carryIn.has(key)
      ? Math.max(0, Number(carryIn.get(key) || 0))
      : sumTickets(docTickets, rounds[0].startMs - ROUND_MS, rounds[0].startMs);
    let previousDeficit = deficitIn.get(key) || null; // { startTime, deficit }

    rounds.forEach((round, k) => {
      const reached = nowMs >= round.startMs;
      const ended = nowMs >= round.endMs;
      let remaining = pool;
      let onSiteExtra = 0;
      let released = 0;
      const roundGroups = [];

      byRound[k].forEach((group) => {
        const n = group.bookings.length;
        const paid = Math.min(n, remaining);
        remaining -= paid;
        const override = reached ? latest.get(`${key}::${group.lot}::${round.startTime}`) : null;
        const hasOverride = Boolean(override);
        const actualUsed = hasOverride ? Math.max(0, Math.min(n, Number(override.actualUsedSlots) || 0)) : paid;
        const usedFromTickets = hasOverride ? Math.min(paid, actualUsed) : paid;
        if (hasOverride) released += Math.max(0, paid - usedFromTickets);
        if (reached) onSiteExtra += Math.max(0, actualUsed - paid);

        group.bookings.forEach((booking, idx) => {
          if (idx < actualUsed) statusByBookingRow.set(booking.rowNumber, "paid");
          else if (idx < paid) statusByBookingRow.set(booking.rowNumber, "released");
          else statusByBookingRow.set(booking.rowNumber, "unpaid");
        });

        roundGroups.push({
          docId: first.docId || "",
          customer: first.customer || "",
          lot: group.lot,
          startTime: round.startTime,
          roundIndex: k,
          roundReached: reached,
          roundEnded: ended,
          isCurrentRound: reached && !ended,
          contracted: n,
          paid,
          actualUsed,
          usedFromTickets,
          hasOverride,
          checkedAt: override?.createdAt || "",
          inspectionCount: counts.get(`${key}::${group.lot}::${round.startTime}`) || 0,
          bookingRows: group.bookings.map((booking) => booking.rowNumber),
          slots: group.bookings.map((booking) => booking.slot),
        });
      });

      if (roundGroups.length === 0 && reached) {
        const roundUrgents = urgentByKeyRound.get(`${key}::${round.startTime}`) || [];
        const urgentLots = Array.from(new Set(roundUrgents.map((item) => item.lot).filter(Boolean)));
        urgentLots.forEach((lot) => {
          roundGroups.push({
            docId: first.docId || "",
            customer: first.customer || "",
            lot,
            startTime: round.startTime,
            roundIndex: k,
            roundReached: reached,
            roundEnded: ended,
            isCurrentRound: reached && !ended,
            contracted: 0,
            paid: 0,
            actualUsed: 0,
            usedFromTickets: 0,
            hasOverride: false,
            checkedAt: "",
            inspectionCount: 0,
            bookingRows: [],
            slots: [],
            isUrgentOnly: true,
          });
        });
      }

      remaining += released;
      const extraSlots = reached ? urgentCount.get(`${key}::${round.startTime}`) || 0 : 0;
      const extraTotal = onSiteExtra + extraSlots;
      const duringEnd = Math.min(round.endMs, nowMs);
      const ticketsDuring = nowMs > round.startMs ? sumTickets(docTickets, round.startMs, duringEnd) : 0;
      const available = remaining + ticketsDuring;
      const coveredExtra = Math.min(extraTotal, available);
      const deficit = Math.max(0, extraTotal - available);
      pool = Math.max(0, available - extraTotal);

      roundGroups.forEach((group) => {
        group.onSiteExtra = onSiteExtra;
        group.extraSlots = extraSlots;
        group.coveredExtra = coveredExtra;
        group.ticketsDuringRound = ticketsDuring;
        group.deficit = group.roundEnded ? deficit : 0;
        group.carryFrom = previousDeficit && previousDeficit.deficit > 0 ? { startTime: previousDeficit.startTime, deficit: previousDeficit.deficit } : null;
        groups.push(group);
      });

      previousDeficit = ended && deficit > 0 ? { startTime: round.startTime, deficit } : null;
    });

    carryOutByDoc.set(key, pool);
    if (previousDeficit) carryDeficitOutByDoc.set(key, previousDeficit);
  });

  return { groups, statusByBookingRow, carryOutByDoc, carryDeficitOutByDoc };
}
