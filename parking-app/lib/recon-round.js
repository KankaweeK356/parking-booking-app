// ยอดตั๋วของหน้าสรุปยอดตั๋วตามกติการอบ 07:00 — ฟังก์ชันล้วน ไม่แตะชีต
//  ตั๋วของวัน = เวลาพิมพ์ตั๋ว 07:00 ถึง 07:00 วันถัดไป (นับล่วงหน้า 1 ชั่วโมง) และเทียบกับยอดจองของวันเดียวกัน
//  ตั๋วของวัน = จ่ายก่อนรอบ + สิทธิ์ด่วน/จ่ายหน้างาน + เกินยอดจอง
import { addDaysToIso } from "./operational-day.js";
import { roundStartMs } from "./round-payment.js";

const HOUR_MS = 60 * 60 * 1000;

export const ATTRIBUTION = {
  before: "ตั๋วล่วงหน้า (จ่ายก่อนรอบ)",
  onSite: "ตั๋วรายวัน / จ่ายหน้างาน (จอดวันนั้น)",
  surplus: "เกินยอดจอง (ตั๋วเกินสัญญา)",
};

// 06:00 ของวันนั้น ถึง 06:00 ของวันถัดไป (นับล่วงหน้า 1 ชั่วโมง) เหมือนหน้าติดตาม
//  วันแรกของกติกาใหม่ก็เริ่ม 06:00 เพราะยอดแบบเดิมของวันก่อนหน้า (Customer_Summary) นับตั๋วหลังเที่ยงคืนไปแล้ว
export function countingWindow(date) {
  return {
    fromMs: roundStartMs(date, "07:00") - HOUR_MS,
    toMs: roundStartMs(addDaysToIso(date, 1), "07:00") - HOUR_MS,
  };
}

// ชีตอาจส่งเวลาพิมพ์มาเป็นเลข serial (เช่น 46370.29) ให้แปลงเป็น "YYYY-MM-DD HH:mm:ss" เวลาไทย
const timeText = (ticket) =>
  /^\d+(\.\d+)?$/.test(String(ticket.createDate || "")) && Number.isFinite(ticket.ms)
    ? new Date(ticket.ms + 7 * HOUR_MS).toISOString().slice(0, 19).replace("T", " ")
    : ticket.createDate || "-";

const unitsOf = (list) => list.reduce((total, ticket) => total + (Number(ticket.quantity) || 1), 0);

/**
 * @param {Array}  customers  แถวรายลูกค้าของวันนั้น {docId, customer, booked, paid, late, slots:[{startTime, lot, booked}]}
 * @param {Array}  tickets    ตั๋วของวันนั้น [{docId, quantity, ms?, createDate?, sheetRow?}] (ไม่มี ms = มาจากข้อมูลเก็บย้อนหลัง)
 * @param {Array}  urgentLogs ประวัติสิทธิ์ด่วนที่ยังใช้งาน
 * @param {Map}    names      เลขสัญญา → ชื่อ
 */
export function buildRoundReconDay({ date, customers = [], tickets = [], urgentLogs = [], names = new Map(), price }) {
  const docIdByName = new Map(Array.from(names, ([docId, name]) => [name, docId]));
  const people = new Map();
  const person = (docId, name) => {
    const key = docId || name;
    if (!people.has(key)) people.set(key, { docId, name: names.get(docId) || name || docId, booked: 0, paid: 0, slots: [], tickets: [], urgent: [] });
    return people.get(key);
  };

  customers.forEach((customer) => {
    const entry = person(customer.docId || docIdByName.get(customer.customer) || "", customer.customer);
    entry.booked += customer.booked || 0;
    entry.paid += customer.paid || 0;
    entry.slots.push(...(customer.slots || []));
  });
  // ข้อมูลเก็บย้อนหลังของการจองที่ไม่มีเลขสัญญามีแต่ชื่อ
  tickets.forEach((ticket) => {
    const docId = ticket.docId || docIdByName.get(ticket.customer) || "";
    if (docId || ticket.customer) person(docId, ticket.customer).tickets.push(ticket);
  });
  urgentLogs.forEach((log) => { if (log.accessDate === date && log.docId) person(String(log.docId).trim(), "").urgent.push(log); });

  const items = [];
  const transactions = [];
  const sorted = Array.from(people.values()).sort((a, b) => a.docId.localeCompare(b.docId, "th", { numeric: true }));

  sorted.forEach((entry) => {
    const paidTickets = unitsOf(entry.tickets);
    const urgentCount = entry.urgent.reduce((total, log) => total + (Number(log.ticketCount) || 1), 0);
    const urgentUsed = Math.min(paidTickets, urgentCount);
    const applied = Math.min(paidTickets - urgentUsed, entry.booked);
    const before = Math.min(entry.paid, applied);
    const late = applied - before;
    const surplus = paidTickets - urgentUsed - applied;
    const shortfall = urgentCount - urgentUsed + (entry.booked - applied);
    if (paidTickets === 0 && entry.booked === 0 && urgentCount === 0) return;

    items.push({
      date,
      boothCode: entry.docId,
      customerName: entry.name,
      bookedTickets: entry.booked + urgentCount,
      paidTickets,
      totalPaid: paidTickets * price,
      earnedToday: (urgentUsed + late) * price,
      advanceTomorrow: before * price, // ชื่อคอลัมน์เดิม ความหมายใหม่ = จ่ายก่อนรอบ
      surplus: surplus * price,
      shortfall: shortfall * price,
      statusKey: shortfall > 0 ? "shortfall" : surplus > 0 ? "surplus" : "balanced",
      urgentCount,
      advanceCount: entry.booked,
      surplusTickets: surplus,
      shortfallTickets: shortfall,
    });

    // รายละเอียดรายใบ (เฉพาะวันที่ยังมีตั๋วดิบ): ใบแรกสุดคือจ่ายก่อนรอบ ใบหลังสุดคือส่วนเกิน
    const slotLabels = (list) => list.map((s) => `${s.lot} (${s.startTime})`);
    const bookedSlots = [...entry.slots].sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))
      .flatMap((s) => Array(s.booked || 0).fill({ lot: s.lot, startTime: s.startTime }));
    const urgentSlots = slotLabels(entry.urgent.map((log) => ({ lot: log.slot || "-", startTime: log.startTime || "-" })));
    const bookingLabels = slotLabels(bookedSlots);
    const remaining = { before, onSite: late, urgent: urgentUsed };

    entry.tickets
      .filter((ticket) => Number.isFinite(ticket.ms))
      .sort((a, b) => a.ms - b.ms)
      .forEach((ticket) => {
        for (let unit = 0; unit < (Number(ticket.quantity) || 1); unit += 1) {
          let kind = "surplus";
          let slotInfo = "-";
          if (remaining.before > 0) {
            remaining.before -= 1;
            kind = "before";
            slotInfo = bookingLabels.shift() || "-";
          } else if (remaining.urgent > 0) {
            remaining.urgent -= 1;
            kind = "onSite";
            slotInfo = urgentSlots.shift() || "-";
          } else if (remaining.onSite > 0) {
            remaining.onSite -= 1;
            kind = "onSite";
            slotInfo = bookingLabels.shift() || "-";
          }
          transactions.push({
            sheetRow: ticket.sheetRow,
            posDate: date,
            createDate: timeText(ticket),
            boothCode: entry.docId,
            customerName: entry.name,
            quantity: 1,
            amount: price,
            attribution: ATTRIBUTION[kind],
            serviceDate: kind === "surplus" ? "-" : date,
            slotInfo,
          });
        }
      });
  });

  return { items, transactions };
}
