// ผลรายลูกค้ารายวันตามกติกาจ่ายก่อนรอบ และความครบของการตรวจ — ฟังก์ชันล้วน ไม่แตะชีต
//  จอง = จ่ายก่อนรอบ + จ่ายช้า + ยังขาด
//  จ่ายช้า = ตั๋วที่ซื้อระหว่างรอบและถูกใช้ครอบช่องที่จอดเกินสิทธิ์ (ผลตรวจ ใช้ > จ่าย)
//  ตั๋วที่ซื้อระหว่างรอบแต่ไม่ถูกใช้ ยกไปเป็น "จ่ายก่อนรอบ" ของรอบถัดไป จึงไม่นับเป็นจ่ายช้า
import { addDaysToIso, OPERATIONAL_TIME_BLOCKS } from "./operational-day.js";

export const CUSTOMER_DAY_HEADERS = ["Operational_Date", "DocId", "Customer", "Booked", "Paid_Before", "Paid_Late", "Short", "No_Ticket", "Cars_Seen", "Recorded_At", "Slots"];

const keyOf = (item) => item.docId || item.customer || item.customerName;

const ROUNDS = OPERATIONAL_TIME_BLOCKS.map((block) => block.startTime);

export function buildCustomerDays({ date, groups = [] }) {
  const byCustomer = new Map();
  const lateLeft = new Map(); // ยอดจ่ายช้าของ ลูกค้า+รอบ ที่ยังไม่ได้แบ่งลงลาน
  const roundMeta = new Map(); // key::startTime -> { startTime, checked, coveredExtra, hasCoveredExtra, lateAssigned, lots }
  groups.forEach((group) => {
    const key = keyOf(group);
    if (!key) return;
    if (!byCustomer.has(key)) {
      byCustomer.set(key, { date, docId: group.docId || "", customer: group.customer || "", booked: 0, paid: 0, late: 0, tickets: 0, carsSeen: false, slots: [], _rounds: new Map() });
    }
    const row = byCustomer.get(key);
    const usedFromTickets = group.usedFromTickets !== undefined ? Number(group.usedFromTickets) || 0 : group.paid || 0;
    row.booked += group.contracted || 0;
    row.paid += usedFromTickets;
    if (group.hasOverride && group.actualUsed > 0) row.carsSeen = true;
    // ตั๋วระหว่างรอบและช่องเกินสิทธิ์เป็นยอดของ ลูกค้า+รอบ (ทุกลานรวมกัน) จึงนับครั้งเดียว
    const roundKey = `${key}::${group.startTime}`;
    if (!lateLeft.has(roundKey)) {
      const during = Number(group.ticketsDuringRound) || 0;
      const onSiteExtra = Number(group.onSiteExtra) || 0;
      const late = group.coveredExtra !== undefined
        ? Math.min(Number(group.coveredExtra) || 0, onSiteExtra)
        : Math.min(during, onSiteExtra);
      row.tickets += during;
      row.late += late;
      lateLeft.set(roundKey, late);
    }
    const late = Math.min(lateLeft.get(roundKey), Math.max(0, (group.actualUsed || 0) - (group.paid || 0)));
    lateLeft.set(roundKey, lateLeft.get(roundKey) - late);
    if ((group.contracted || 0) > 0) {
      row.slots.push({ startTime: group.startTime, lot: group.lot, booked: group.contracted || 0, paid: usedFromTickets, late });
    }

    if (!roundMeta.has(roundKey)) {
      const meta = {
        startTime: group.startTime,
        checked: true,
        hasCoveredExtra: group.coveredExtra !== undefined,
        coveredExtra: Number(group.coveredExtra) || 0,
        lateAssigned: 0,
        lots: [],
      };
      roundMeta.set(roundKey, meta);
      row._rounds.set(group.startTime, meta);
    }
    const meta = roundMeta.get(roundKey);
    meta.checked = meta.checked && Boolean(group.hasOverride);
    if (group.coveredExtra !== undefined) {
      meta.hasCoveredExtra = true;
      meta.coveredExtra = Number(group.coveredExtra) || 0;
    }
    meta.lateAssigned += late;
    meta.lots.push({ lot: group.lot, units: usedFromTickets + late });
  });
  return Array.from(byCustomer.values()).map(({ tickets, _rounds, ...row }) => {
    const rounds = Array.from(_rounds.values())
      .sort((a, b) => ROUNDS.indexOf(a.startTime) - ROUNDS.indexOf(b.startTime))
      .map((meta) => {
        const lots = meta.lots.map((entry) => ({ ...entry }));
        const extraLeft = meta.hasCoveredExtra ? Math.max(0, meta.coveredExtra - meta.lateAssigned) : 0;
        if (extraLeft > 0 && lots.length > 0) lots[lots.length - 1].units += extraLeft;
        return { startTime: meta.startTime, checked: meta.checked, lots };
      });
    return {
      ...row,
      rounds,
      short: Math.max(0, row.booked - row.paid - row.late),
      noTicket: row.booked > 0 && row.paid === 0 && row.late === 0 && tickets === 0,
    };
  });
}

// วันก่อนเริ่มกติกาใหม่: ใช้ตัวเลขที่บันทึกไว้ใน Customer_Summary (กติกาที่ใช้จริงในวันนั้น)
export function legacyCustomerDays(dailyRows = []) {
  return dailyRows.map((item) => {
    const booked = Number(item.booked) || 0;
    const paid = Number(item.paid) || 0;
    return { date: item.date, docId: item.docId || "", customer: item.customerName || "", booked, paid, late: 0, short: Math.max(0, booked - paid), noTicket: booked > 0 && paid === 0, carsSeen: false, oldLogic: true };
  });
}

// วันที่คำนวณรายรอบไม่ได้แล้ว (ตั๋ว MIS ย้อนไม่ถึง และไม่ได้เก็บไว้) ใช้ยอดที่ระบบเดิมบันทึกใน Customer_Summary
//  จอง = แถวของวันนั้น · ตั๋วของวันนั้น = แถวของวันถัดไป (ระบบเดิมนับตั๋วของเมื่อวาน) · ไม่มีเวลาตั๋ว จึงไม่แยกก่อนรอบ/จ่ายช้า
//  คืนแถวลูกค้าคู่กับแถวตั๋ว เพื่อส่งเข้า attachTickets แบบเดียวกับวันที่คำนวณได้
export function recordedCustomerDays(summaryRows = [], dates = []) {
  const rows = [];
  const ticketRows = [];
  const covered = [];
  const ticketsOf = (item) => (Number(item?.paid) || 0) + (Number(item?.urgent) || 0);
  dates.forEach((date) => {
    const booked = summaryRows.filter((item) => item.date === date);
    const next = summaryRows.filter((item) => item.date === addDaysToIso(date, 1));
    if (booked.length === 0 || next.length === 0) return;
    covered.push(date);
    const nextByCustomer = new Map(next.map((item) => [keyOf(item), item]));
    const baseOf = (item) => ({ date, docId: item.docId || "", customer: item.customerName || "" });
    booked.filter((item) => Number(item.booked) > 0).forEach((item) => {
      const tickets = ticketsOf(nextByCustomer.get(keyOf(item)));
      nextByCustomer.delete(keyOf(item));
      const need = Number(item.booked);
      const paid = Math.min(tickets, need);
      rows.push({ ...baseOf(item), booked: need, paid, late: 0, short: need - paid, noTicket: tickets === 0, carsSeen: false, oldLogic: true });
      ticketRows.push({ ...baseOf(item), tickets, slots: [{ extra: tickets - paid }], walkins: [] });
    });
    // เหลือคือคนที่วันนั้นไม่ได้จองแต่มีตั๋ว
    nextByCustomer.forEach((item) => {
      const tickets = ticketsOf(item);
      if (tickets > 0) ticketRows.push({ ...baseOf(item), tickets, slots: [], walkins: Array(tickets).fill({}) });
    });
  });
  return { rows, ticketRows, dates: covered };
}

const percentOf = (value, base) => (value !== null && base > 0 ? Math.round((value / base) * 100) : null);

export function summarizeCustomers(dayRows = []) {
  const byCustomer = new Map();
  dayRows.forEach((row) => {
    const key = keyOf(row);
    if (!key || !(row.booked > 0)) return;
    if (!byCustomer.has(key)) {
      byCustomer.set(key, { docId: row.docId || "", customerName: row.customer || "", days: [], booked: 0, paid: 0, late: 0, short: 0, noTicketDays: [], shortDays: [], fullDays: 0, tickets: null, excess: 0, ticketBooked: 0 });
    }
    const entry = byCustomer.get(key);
    // ยอดตั๋วมีเฉพาะวันที่คำนวณรายรอบได้ % ของยอดจองจึงคิดจากยอดจองของวันเหล่านั้นเท่านั้น
    if (row.tickets !== undefined) {
      entry.tickets = (entry.tickets || 0) + row.tickets;
      entry.excess += row.excess || 0;
      entry.ticketBooked += row.booked;
    }
    if (!entry.customerName && row.customer) entry.customerName = row.customer;
    entry.days.push(row);
    entry.booked += row.booked;
    entry.paid += row.paid;
    entry.late += row.late;
    entry.short += row.short;
    if (row.noTicket) entry.noTicketDays.push({ date: row.date, carsSeen: Boolean(row.carsSeen) });
    else if (row.short > 0) entry.shortDays.push({ date: row.date, short: row.short });
    else entry.fullDays += 1;
  });
  const byDate = (a, b) => String(a.date).localeCompare(String(b.date));
  const customers = Array.from(byCustomer.values()).map((entry) => ({
    ...entry,
    ticketPct: percentOf(entry.tickets, entry.ticketBooked),
    daysCount: entry.days.length,
    days: entry.days.sort(byDate),
    noTicketDays: entry.noTicketDays.sort(byDate),
    shortDays: entry.shortDays.sort(byDate),
  }));
  customers.sort((a, b) => b.short - a.short || b.noTicketDays.length - a.noTicketDays.length || a.docId.localeCompare(b.docId, "th", { numeric: true }));
  const sum = (field) => customers.reduce((total, customer) => total + customer[field], 0);
  return {
    customers,
    totals: {
      customerCount: customers.length,
      booked: sum("booked"),
      paid: sum("paid"),
      late: sum("late"),
      short: sum("short"),
      tickets: customers.reduce((total, c) => total + (c.tickets || 0), 0),
      excess: sum("excess"),
      ticketPct: percentOf(customers.reduce((total, c) => total + (c.tickets || 0), 0), sum("ticketBooked")),
      lateCustomers: customers.filter((c) => c.late > 0).length,
      shortCustomers: customers.filter((c) => c.short > 0).length,
      noTicketCustomers: customers.filter((c) => c.noTicketDays.length > 0).length,
    },
  };
}

// ชุดที่ต้องตรวจ = ลูกค้า + ลาน + รอบ ที่มีการจอง
export function inspectionNeedKeys(groups = []) {
  return Array.from(new Set(groups.filter((group) => (group.contracted || 0) > 0).map((group) => `${keyOf(group)}::${group.lot}::${group.startTime}`)));
}

/**
 * @param {Array} needs [{date, keys:["ลูกค้า::ลาน::รอบ"]}]
 */
export function buildInspectionCoverage(needs = [], inspectionLogs = []) {
  const values = new Map();
  inspectionLogs.forEach((log) => {
    const key = `${log.operationalDate}::${keyOf(log)}::${log.lot}::${log.startTime}`;
    if (!values.has(key)) values.set(key, []);
    values.get(key).push(Number(log.actualUsedSlots) || 0);
  });
  const rounds = new Map(OPERATIONAL_TIME_BLOCKS.map((block) => [block.startTime, { startTime: block.startTime, need: 0, first: 0, second: 0 }]));
  let changed = 0;
  needs.forEach(({ date, keys }) => {
    keys.forEach((key) => {
      const round = rounds.get(key.slice(key.lastIndexOf("::") + 2));
      if (!round) return;
      const checks = values.get(`${date}::${key}`) || [];
      round.need += 1;
      if (checks.length >= 1) round.first += 1;
      if (checks.length >= 2) round.second += 1;
      if (new Set(checks).size > 1) changed += 1;
    });
  });
  const list = Array.from(rounds.values());
  const sum = (field) => list.reduce((total, round) => total + round[field], 0);
  return { rounds: list, totals: { need: sum("need"), first: sum("first"), second: sum("second"), changed } };
}

// คอลัมน์ K เก็บรายละเอียดลาน/รอบเป็น JSON [[รอบ, ลาน, จอง, ก่อนรอบ, ช้า], ...]
const packSlots = (slots) => (slots?.length ? JSON.stringify(slots.map((s) => [s.startTime, s.lot, s.booked, s.paid, s.late])) : "");

function unpackSlots(value) {
  try {
    const list = JSON.parse(value || "");
    return { slots: list.map(([startTime, lot, booked, paid, late]) => ({ startTime, lot, booked, paid, late })) };
  } catch {
    return {}; // แถวเก่าที่ยังไม่มีคอลัมน์นี้
  }
}

export function buildCustomerArchiveRows(dayRows = [], recordedAt = "") {
  return dayRows
    .filter((row) => (row.booked || 0) > 0)
    .map((row) => [row.date, row.docId, row.customer, row.booked, row.paid, row.late, row.short, row.noTicket ? "Y" : "N", row.carsSeen ? "Y" : "N", recordedAt, packSlots(row.slots)]);
}

export function parseCustomerArchiveRows(values = []) {
  return values
    .map((row) => ({
      ...unpackSlots(row[10]),
      date: String(row[0] || "").trim(),
      docId: String(row[1] ?? "").trim(),
      customer: String(row[2] || "").trim(),
      booked: Number(row[3]) || 0,
      paid: Number(row[4]) || 0,
      late: Number(row[5]) || 0,
      short: Number(row[6]) || 0,
      noTicket: String(row[7] || "").trim() === "Y",
      carsSeen: String(row[8] || "").trim() === "Y",
    }))
    .filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && (row.docId || row.customer));
}
