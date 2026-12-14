// ผลรายลูกค้ารายวันตามกติกาจ่ายก่อนรอบ และความครบของการตรวจ — ฟังก์ชันล้วน ไม่แตะชีต
//  จอง = จ่ายก่อนรอบ + จ่ายช้า + ยังขาด
//  จ่ายช้า = ตั๋วที่ซื้อระหว่างรอบและถูกใช้ครอบช่องที่จอดเกินสิทธิ์ (ผลตรวจ ใช้ > จ่าย)
//  ตั๋วที่ซื้อระหว่างรอบแต่ไม่ถูกใช้ ยกไปเป็น "จ่ายก่อนรอบ" ของรอบถัดไป จึงไม่นับเป็นจ่ายช้า
import { OPERATIONAL_TIME_BLOCKS } from "./operational-day.js";

export const CUSTOMER_DAY_HEADERS = ["Operational_Date", "DocId", "Customer", "Booked", "Paid_Before", "Paid_Late", "Short", "No_Ticket", "Cars_Seen", "Recorded_At"];

const keyOf = (item) => item.docId || item.customer || item.customerName;

export function buildCustomerDays({ date, groups = [] }) {
  const byCustomer = new Map();
  const seenRounds = new Set();
  groups.forEach((group) => {
    const key = keyOf(group);
    if (!key) return;
    if (!byCustomer.has(key)) {
      byCustomer.set(key, { date, docId: group.docId || "", customer: group.customer || "", booked: 0, paid: 0, late: 0, tickets: 0, carsSeen: false });
    }
    const row = byCustomer.get(key);
    row.booked += group.contracted || 0;
    row.paid += group.paid || 0;
    if (group.hasOverride && group.actualUsed > 0) row.carsSeen = true;
    // ตั๋วระหว่างรอบและช่องเกินสิทธิ์เป็นยอดของ ลูกค้า+รอบ (ทุกลานรวมกัน) จึงนับครั้งเดียว
    const roundKey = `${key}::${group.startTime}`;
    if (seenRounds.has(roundKey)) return;
    seenRounds.add(roundKey);
    const during = Number(group.ticketsDuringRound) || 0;
    row.tickets += during;
    row.late += Math.min(during, Number(group.onSiteExtra) || 0);
  });
  return Array.from(byCustomer.values()).map(({ tickets, ...row }) => ({
    ...row,
    short: Math.max(0, row.booked - row.paid - row.late),
    noTicket: row.booked > 0 && row.paid === 0 && tickets === 0,
  }));
}

// วันก่อนเริ่มกติกาใหม่: ใช้ตัวเลขที่บันทึกไว้ใน Customer_Summary (กติกาที่ใช้จริงในวันนั้น)
export function legacyCustomerDays(dailyRows = []) {
  return dailyRows.map((item) => {
    const booked = Number(item.booked) || 0;
    const paid = Number(item.paid) || 0;
    return { date: item.date, docId: item.docId || "", customer: item.customerName || "", booked, paid, late: 0, short: Math.max(0, booked - paid), noTicket: booked > 0 && paid === 0, carsSeen: false };
  });
}

export function summarizeCustomers(dayRows = []) {
  const byCustomer = new Map();
  dayRows.forEach((row) => {
    const key = keyOf(row);
    if (!key) return;
    if (!byCustomer.has(key)) {
      byCustomer.set(key, { docId: row.docId || "", customerName: row.customer || "", days: [], booked: 0, paid: 0, late: 0, short: 0, noTicketDays: [], shortDays: [], fullDays: 0 });
    }
    const entry = byCustomer.get(key);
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
      lateCustomers: customers.filter((c) => c.late > 0).length,
      shortCustomers: customers.filter((c) => c.short > 0).length,
      noTicketCustomers: customers.filter((c) => c.noTicketDays.length > 0).length,
    },
  };
}

// ชุดที่ต้องตรวจ = ลูกค้า + ลาน + รอบ ที่มีการจอง
export function inspectionNeedKeys(groups = []) {
  return Array.from(new Set(groups.map((group) => `${keyOf(group)}::${group.lot}::${group.startTime}`)));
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

export function buildCustomerArchiveRows(dayRows = [], recordedAt = "") {
  return dayRows.map((row) => [row.date, row.docId, row.customer, row.booked, row.paid, row.late, row.short, row.noTicket ? "Y" : "N", row.carsSeen ? "Y" : "N", recordedAt]);
}

export function parseCustomerArchiveRows(values = []) {
  return values
    .map((row) => ({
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
