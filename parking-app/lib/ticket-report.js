// รายงาน จอง / จ่ายจริง ต่อลานต่อรอบ — ฟังก์ชันล้วน ไม่แตะชีต
//  วันและรอบของตั๋ว = เวลาพิมพ์ตั๋ว (ไม่ใช้ Docdate) นับล่วงหน้า 1 ชั่วโมงก่อนรอบ: 18:59 และ 19:01 = รอบ 19:00
//  วันหนึ่งเดินตามรอบ 07:00 ถึง 03:00 (ตั๋ว 06:00–06:59 เป็นของรอบ 07:00 วันใหม่)
//  จ่ายจริงต่อช่องจอง = สิทธิ์ตามกติกาเกลี่ยเดียวกับแท็บลูกค้า (ก่อนรอบ + ช้า) แต่ไม่เกินตั๋วที่ตีวันนั้น
//  ตั๋วที่เหลือของคนจอง = เกินจอง ใส่ลานของคนนั้นในรอบตามเวลาตี · คนไม่จองแยกรายชื่อ ไม่รู้ลาน
//  ตั๋วทั้งหมด = จ่ายจริงของคนจอง + ไม่มียอดจอง
import { OPERATIONAL_TIME_BLOCKS } from "./operational-day.js";
import { roundStartMs } from "./round-payment.js";
import { displayLotName } from "./display.js";
import { assignTickets, ticketPlace } from "./ticket-assign.js";

export { ticketPlace };
export const TICKET_DAY_HEADERS = ["Operational_Date", "DocId", "Customer", "Tickets", "Detail", "Recorded_At"];

// จำนวนช่องตามรายงานเก่าของเจ้าของ (ใช้คิด % ในรายงานนี้เท่านั้น ไม่เกี่ยวกับผังช่องของหน้าจอง)
//  optional = แสดงไว้ล่างสุด ไม่นับในยอดรวมจนกว่าจะมียอดจอง
export const REPORT_LOTS = [
  { lot: "ลานจอด 5", slots: 63 },
  { lot: "ลานจอด 3/2", slots: 34 },
  { lot: "ผักทั่วไป 2", slots: 28 },
  { lot: "ศูนย์อาหาร", slots: 34 },
  { lot: "ลานจอดรถผู้ซื้อรายใหญ่", slots: 7 },
  { lot: "ลานจอด 4", slots: 65, optional: true },
];

const ROUNDS = OPERATIONAL_TIME_BLOCKS.map((block) => block.startTime);
const HOUR_MS = 60 * 60 * 1000;
const keyOf = (item) => item.docId || item.customer;
const percent = (value, base) => (base > 0 ? Math.round((value / base) * 100) : null);
const sumOf = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
const byRound = (a, b) => ROUNDS.indexOf(a.startTime) - ROUNDS.indexOf(b.startTime);
const bangkokTime = (ms) => new Date(ms + 7 * HOUR_MS).toISOString().slice(11, 16);

function toMap(value) {
  if (value instanceof Map) return value;
  return new Map(Object.entries(value || {}));
}

function ticketsByDoc(tickets, date) {
  const byDoc = new Map();
  const preByDoc = new Map();
  const round0StartMs = roundStartMs(date, ROUNDS[0]);
  const preStartMs = round0StartMs - 4 * HOUR_MS; // 03:00 ของวันนั้น
  const dayStartMs = round0StartMs - HOUR_MS;     // 06:00 ของวันนั้น
  [...tickets].sort((a, b) => a.ms - b.ms).forEach((ticket) => {
    if (!ticket.docId || !Number.isFinite(ticket.ms)) return;
    const quantity = Number(ticket.quantity) || 0;
    if (quantity <= 0) return;
    if (ticket.ms >= preStartMs && ticket.ms < dayStartMs) {
      preByDoc.set(ticket.docId, (preByDoc.get(ticket.docId) || 0) + quantity);
      return;
    }
    const startTime = ticketPlace(ticket.ms, date);
    if (!startTime) return;
    if (!byDoc.has(ticket.docId)) byDoc.set(ticket.docId, []);
    for (let i = 0; i < quantity; i += 1) {
      byDoc.get(ticket.docId).push({ ms: ticket.ms, startTime, time: bangkokTime(ticket.ms) });
    }
  });
  return { byDoc, preByDoc };
}

function roundsFromSlots(slots = []) {
  const byTime = new Map();
  [...slots].sort(byRound).forEach((slot) => {
    if (!byTime.has(slot.startTime)) byTime.set(slot.startTime, { startTime: slot.startTime, checked: false, lots: [] });
    byTime.get(slot.startTime).lots.push({ lot: slot.lot, units: (slot.paid || 0) + (slot.late || 0) });
  });
  return Array.from(byTime.values());
}

/**
 * @param {Array} customers    ผลจาก buildCustomerDays ของวันนั้น (มี slots และ rounds)
 * @param {Array} tickets      ตั๋ว [{docId, ms, quantity}] ของวันใดก็ได้ ฟังก์ชันคัดเฉพาะของวันนั้นเอง
 * @param {Map}   names        เลขสัญญา → ชื่อ (ใช้กับคนที่ไม่มียอดจอง)
 * @param {Map|object} [carryInByDoc] สิทธิ์ตั๋วที่ยกมาจากวันก่อน (ก่อน 07:00 ของวันนั้น)
 */
export function buildTicketDays({ date, customers = [], tickets = [], names = new Map(), carryInByDoc }) {
  const { byDoc, preByDoc } = ticketsByDoc(tickets, date);
  const carryIn = toMap(carryInByDoc);
  const round0StartMs = roundStartMs(date, ROUNDS[0]);
  const dayStartMs = round0StartMs - HOUR_MS;
  const docIdByName = new Map(Array.from(names, ([docId, name]) => [name, docId]));
  const booked = customers.map((customer) => {
    const docId = customer.docId || docIdByName.get(customer.customer) || "";
    const mine = byDoc.get(docId) || [];
    byDoc.delete(docId);

    const customerKey = customer.docId || customer.customer || docId;
    const hasCarry = Boolean(carryInByDoc) && (carryIn.has(customerKey) || carryIn.has(docId));
    const earlyToday = mine.filter((item) => item.ms < round0StartMs).length;
    const priorCount = hasCarry
      ? Math.max(0, Math.max(0, Number(carryIn.has(customerKey) ? carryIn.get(customerKey) : carryIn.get(docId)) || 0) - earlyToday)
      : (preByDoc.get(docId) || 0);
    const priorTickets = Array.from({ length: priorCount }, () => ({ ms: dayStartMs - 1 }));

    const rounds = Array.isArray(customer.rounds) && customer.rounds.length > 0 ? customer.rounds : roundsFromSlots(customer.slots);
    const assigned = assignTickets({ date, tickets: [...priorTickets, ...mine], rounds });

    const priorCoveredCounts = new Map();
    if (priorCount > 0) {
      let left = priorCount;
      [...rounds]
        .filter((r) => ROUNDS.includes(r.startTime))
        .sort(byRound)
        .forEach((r) => {
          (r.lots || []).forEach((lotEntry) => {
            const units = Math.max(0, Number(lotEntry.units) || 0);
            if (left > 0 && units > 0) {
              const used = Math.min(left, units);
              const k = `${r.startTime}::${lotEntry.lot || ""}`;
              priorCoveredCounts.set(k, (priorCoveredCounts.get(k) || 0) + used);
              left -= used;
            }
          });
        });
    }

    const isUnbookedUrgent = customer.booked === 0 && (!customer.slots || customer.slots.length === 0);
    const slots = [...(customer.slots || [])].sort(byRound).map((slot) => {
      const entry = {
        startTime: slot.startTime,
        lot: slot.lot,
        booked: slot.booked,
        paid: 0,
        extra: 0,
      };
      const prevCount = Math.min(slot.booked || 0, priorCoveredCounts.get(`${slot.startTime}::${slot.lot}`) || 0);
      if (prevCount > 0) entry.prevCovered = prevCount;
      return entry;
    });
    const walkins = [];
    assigned.forEach((item) => {
      if (isUnbookedUrgent && item.kind === "leftover") {
        walkins.push({ startTime: ticketPlace(item.ms, date), time: item.time });
        return;
      }
      let slot = slots.find((entry) => entry.startTime === item.startTime && entry.lot === item.lot);
      if (!slot) {
        slot = { startTime: item.startTime, lot: item.lot, booked: 0, paid: 0, extra: 0 };
        slots.push(slot);
      }
      if (item.kind === "used") slot.paid += 1;
      else slot.extra += 1;
    });

    return { date, docId: customer.docId || "", customer: customer.customer || "", tickets: mine.length, slots: slots.sort(byRound), walkins };
  });
  const walkins = Array.from(byDoc, ([docId, mine]) => ({
    date,
    docId,
    customer: names.get(docId) || "",
    tickets: mine.length,
    slots: [],
    walkins: mine.map(({ startTime, time }) => ({ startTime, time })),
  }));
  return [...booked, ...walkins];
}

export function summarizeTicketReport(rows = [], { slotCountByLot = {}, dates = [] } = {}) {
  const days = dates.length;
  const emptyRounds = () => ROUNDS.map((startTime) => ({ startTime, booked: 0, paid: 0, _prevCoveredCount: 0 }));
  const lots = new Map();
  const lotEntry = (name, slots = 0) => {
    const lot = displayLotName(name);
    if (!lots.has(lot)) lots.set(lot, { lot, slots, optional: false, booked: 0, paid: 0, rounds: emptyRounds() });
    return lots.get(lot);
  };
  REPORT_LOTS.filter((item) => !item.optional).forEach((item) => lotEntry(item.lot, item.slots));
  const optionalNames = new Set(REPORT_LOTS.filter((item) => item.optional).map((item) => item.lot));
  Object.entries(slotCountByLot).forEach(([name, slots]) => { if (!optionalNames.has(displayLotName(name))) lotEntry(name, slots); });
  REPORT_LOTS.filter((item) => item.optional).forEach((item) => { lotEntry(item.lot, item.slots).optional = true; });

  const unbookedRounds = ROUNDS.map(() => 0);
  const unbooked = new Map();
  let excess = 0;
  let bookedPaid = 0;

  rows.forEach((row) => {
    row.slots.forEach((slot) => {
      const lot = lotEntry(slot.lot);
      const round = lot.rounds[ROUNDS.indexOf(slot.startTime)];
      const paid = slot.paid + slot.extra;
      [lot, round].forEach((target) => { target.booked += slot.booked; target.paid += paid; });
      if (slot.prevCovered > 0) round._prevCoveredCount += slot.prevCovered;
      excess += slot.extra;
      bookedPaid += paid;
    });
    if (row.walkins.length === 0) return;
    const key = keyOf(row);
    if (!unbooked.has(key)) unbooked.set(key, { docId: row.docId, customer: row.customer, tickets: 0, rounds: ROUNDS.map(() => []) });
    const item = unbooked.get(key);
    row.walkins.forEach(({ startTime, time }) => {
      const index = ROUNDS.indexOf(startTime);
      item.rounds[index].push(time);
      item.tickets += 1;
      unbookedRounds[index] += 1;
    });
  });

  const lotList = Array.from(lots.values()).map(({ optional, rounds, ...lot }) => {
    const counted = !optional || lot.booked > 0;
    const capacity = counted ? lot.slots * ROUNDS.length * days : 0;
    const cleanRounds = rounds.map(({ _prevCoveredCount, ...round }) => ({
      ...round,
      ...(round.booked > 0 && round.paid === 0 && _prevCoveredCount >= round.booked ? { prevCovered: true } : {}),
    }));
    return { ...lot, rounds: cleanRounds, counted, capacity, paidOfBookedPct: percent(lot.paid, lot.booked), bookedPct: percent(lot.booked, capacity), paidPct: percent(lot.paid, capacity) };
  });
  const rounds = ROUNDS.map((startTime, index) => {
    const booked = sumOf(lotList, (lot) => lot.rounds[index].booked);
    const tickets = sumOf(lotList, (lot) => lot.rounds[index].paid) + unbookedRounds[index];
    return { startTime, booked, unbooked: unbookedRounds[index], tickets, pct: percent(tickets, booked) };
  });
  const slots = sumOf(lotList, (lot) => (lot.counted ? lot.slots : 0));
  const capacity = sumOf(lotList, (lot) => lot.capacity);
  const booked = sumOf(lotList, (lot) => lot.booked);
  const unbookedTickets = unbookedRounds.reduce((total, count) => total + count, 0);
  const tickets = bookedPaid + unbookedTickets;
  const byName = (a, b) => (a.customer || a.docId).localeCompare(b.customer || b.docId, "th", { numeric: true });

  return {
    lots: lotList,
    rounds,
    totals: {
      days,
      slots,
      capacity,
      booked,
      tickets,
      bookedPaid,
      excess,
      unbooked: unbookedTickets,
      unbookedPeople: unbooked.size,
      paidOfBookedPct: percent(tickets, booked),
      bookedCustomersPct: percent(bookedPaid, booked),
      bookedPct: percent(booked, capacity),
      paidPct: percent(tickets, capacity),
    },
    unbooked: Array.from(unbooked.values()).sort(byName),
  };
}

// เติมยอดตั๋วของวันนั้นให้แถวรายลูกค้าของแท็บลูกค้า (วันที่ไม่มีข้อมูลตั๋วจะไม่มีค่า)
export function attachTickets(customerRows = [], ticketRows = []) {
  const idOf = (row) => `${row.date}::${keyOf(row)}`;
  const byId = new Map(ticketRows.map((row) => [idOf(row), row]));
  const walkins = ticketRows.filter((row) => row.walkins.length > 0);
  return {
    rows: customerRows.map((row) => {
      const match = byId.get(idOf(row));
      return match ? { ...row, tickets: match.tickets, excess: sumOf(match.slots, (slot) => slot.extra) } : row;
    }),
    unbooked: { people: new Set(walkins.map(keyOf)).size, tickets: sumOf(walkins, (row) => row.walkins.length) },
    tickets: sumOf(ticketRows, (row) => row.tickets),
  };
}

export function buildTicketArchiveRows(rows = [], recordedAt = "") {
  return rows.map((row) => [row.date, row.docId, row.customer, row.tickets, JSON.stringify({ s: row.slots.map((s) => [s.startTime, s.lot, s.booked, s.paid, s.extra]), w: row.walkins.map((w) => [w.startTime, w.time]) }), recordedAt]);
}

export function parseTicketArchiveRows(values = []) {
  return values.flatMap((row) => {
    const date = String(row[0] || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    try {
      const detail = JSON.parse(row[4]);
      const slots = detail.s.map(([startTime, lot, booked, paid, extra]) => ({ startTime, lot, booked, paid, extra }));
      const walkins = detail.w.map(([startTime, time]) => ({ startTime, time }));
      return [{ date, docId: String(row[1] ?? "").trim(), customer: String(row[2] || "").trim(), tickets: Number(row[3]) || 0, slots, walkins }];
    } catch {
      return [];
    }
  });
}
