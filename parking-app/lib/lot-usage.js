// สรุป "การใช้ลาน" จากผลคำนวณรายรอบรายวัน — ฟังก์ชันล้วน ไม่แตะชีต
// อัตราการใช้ = ที่ใช้จริง ÷ ช่องทั้งหมดของลาน (ไม่ใช่ ÷ ยอดจอง)
// รอบที่ไม่มีผลตรวจเลย ไม่นับ (ไม่ใช่ 0) เพื่อไม่ให้ตัวเลขต่ำเกินจริง
import { OPERATIONAL_TIME_BLOCKS } from "./operational-day.js";

// เกณฑ์สี (ค่าเริ่มต้นชั่วคราว รอผู้บริหารยืนยัน)
export const USAGE_THRESHOLDS = { high: 80, medium: 50 };

export function usageLevel(pct) {
  if (pct >= USAGE_THRESHOLDS.high) return "high";
  if (pct >= USAGE_THRESHOLDS.medium) return "medium";
  return "low";
}

function percent(used, capacity) {
  return capacity > 0 ? Math.round((used / capacity) * 1000) / 10 : 0;
}

function customerKey(item) {
  return item.docId || item.customer;
}

/**
 * @param {Array}  days  [{date, groups, extras, inspectedKeys:[ "ลาน::รอบ" ]}]
 * @param {Object} slotCountByLot  { ลาน: จำนวนช่องทั้งหมดที่เปิดใช้ }
 */
export function buildLotUsage({ days = [], slotCountByLot = {}, archived = [] }) {
  const lotNames = new Set(Object.keys(slotCountByLot));
  archived.forEach((row) => lotNames.add(row.lot));
  const lots = Array.from(lotNames).sort((a, b) => String(a).localeCompare(String(b), "th", { numeric: true }));
  const lotStats = new Map(lots.map((lot) => [lot, {
    lot,
    slotCount: slotCountByLot[lot] || 0,
    used: 0,
    capacity: 0,
    roundsWithData: 0,
    roundsTotal: 0,
    rounds: new Map(OPERATIONAL_TIME_BLOCKS.map((block) => [block.startTime, { startTime: block.startTime, used: 0, capacity: 0, roundsWithData: 0 }])),
    customers: new Map(),
  }]));

  days.forEach((day) => {
    const inspected = new Set(day.inspectedKeys || []);
    lots.forEach((lot) => {
      const stat = lotStats.get(lot);
      OPERATIONAL_TIME_BLOCKS.forEach((block) => {
        stat.roundsTotal += 1;
        if (!inspected.has(`${lot}::${block.startTime}`)) return;
        const groups = (day.groups || []).filter((group) => group.lot === lot && group.startTime === block.startTime);
        const extras = (day.extras || []).filter((extra) => extra.lot === lot && extra.startTime === block.startTime);
        const used = groups.reduce((sum, group) => sum + (group.actualUsed || 0), 0) + extras.length;
        const round = stat.rounds.get(block.startTime);
        stat.used += used;
        stat.capacity += stat.slotCount;
        stat.roundsWithData += 1;
        round.used += used;
        round.capacity += stat.slotCount;
        round.roundsWithData += 1;

        const seenDeficit = new Set();
        groups.forEach((group) => {
          const key = customerKey(group);
          if (!stat.customers.has(key)) {
            stat.customers.set(key, { docId: group.docId, customer: group.customer, booked: 0, paid: 0, used: 0, extra: 0, carryTickets: 0, carryRounds: 0 });
          }
          const entry = stat.customers.get(key);
          entry.booked += group.contracted || 0;
          entry.paid += group.paid || 0;
          entry.used += group.actualUsed || 0;
          if (group.deficit > 0 && !seenDeficit.has(key)) {
            seenDeficit.add(key);
            entry.carryTickets += group.deficit;
            entry.carryRounds += 1;
          }
        });
        extras.forEach((extra) => {
          const key = customerKey(extra);
          if (!stat.customers.has(key)) {
            stat.customers.set(key, { docId: extra.docId, customer: extra.customer, booked: 0, paid: 0, used: 0, extra: 0, carryTickets: 0, carryRounds: 0 });
          }
          const entry = stat.customers.get(key);
          entry.used += 1;
          entry.extra += 1;
        });
      });
    });
  });

  // วันที่เก็บไว้ในชีต (ไม่มีรายลูกค้า): ใช้จำนวนช่องของลาน ณ วันนั้น
  archived.forEach((row) => {
    const stat = lotStats.get(row.lot);
    const round = stat?.rounds.get(row.startTime);
    if (!stat || !round) return;
    stat.roundsTotal += 1;
    if (!row.inspected) return;
    stat.used += row.used;
    stat.capacity += row.slotCount;
    stat.roundsWithData += 1;
    round.used += row.used;
    round.capacity += row.slotCount;
    round.roundsWithData += 1;
  });

  const lotResults = lots.map((lot) => {
    const stat = lotStats.get(lot);
    const rounds = OPERATIONAL_TIME_BLOCKS.map((block) => {
      const round = stat.rounds.get(block.startTime);
      return {
        startTime: block.startTime,
        used: round.used,
        capacity: round.capacity,
        pct: percent(round.used, round.capacity),
        hasData: round.roundsWithData > 0,
        level: round.roundsWithData > 0 ? usageLevel(percent(round.used, round.capacity)) : "none",
      };
    });
    const pct = percent(stat.used, stat.capacity);
    return {
      lot,
      slotCount: stat.slotCount,
      used: stat.used,
      capacity: stat.capacity,
      pct,
      level: stat.roundsWithData > 0 ? usageLevel(pct) : "none",
      hasData: stat.roundsWithData > 0,
      roundsWithData: stat.roundsWithData,
      roundsTotal: stat.roundsTotal,
      avgPerRound: stat.roundsWithData > 0 ? Math.round((stat.used / stat.roundsWithData) * 10) / 10 : 0,
      rounds,
      customers: Array.from(stat.customers.values()).sort((a, b) => b.used - a.used || String(a.customer).localeCompare(String(b.customer), "th")),
    };
  });

  // ทุกลานรวมต่อรอบ
  const allRounds = OPERATIONAL_TIME_BLOCKS.map((block) => {
    const used = lotResults.reduce((sum, lot) => sum + lot.rounds.find((round) => round.startTime === block.startTime).used, 0);
    const capacity = lotResults.reduce((sum, lot) => sum + lot.rounds.find((round) => round.startTime === block.startTime).capacity, 0);
    return { startTime: block.startTime, used, capacity, pct: percent(used, capacity), hasData: capacity > 0, level: capacity > 0 ? usageLevel(percent(used, capacity)) : "none" };
  });

  const withData = lotResults.filter((lot) => lot.hasData);
  const roundsWithData = allRounds.filter((round) => round.hasData);
  const best = (list, key) => list.reduce((top, item) => (top === null || item[key] > top[key] ? item : top), null);
  const least = (list, key) => list.reduce((low, item) => (low === null || item[key] < low[key] ? item : low), null);
  const summary = withData.length === 0 ? null : {
    busiestLot: best(withData, "pct")?.lot,
    emptiestLot: least(withData, "pct")?.lot,
    busiestRound: best(roundsWithData, "pct")?.startTime,
  };

  const coverage = {
    withData: lotResults.reduce((sum, lot) => sum + lot.roundsWithData, 0),
    total: lotResults.reduce((sum, lot) => sum + lot.roundsTotal, 0),
  };

  return { lots: lotResults, rounds: allRounds, summary, coverage, dayCount: days.length };
}

// "จ่ายหลังรอบเริ่ม" = ตั๋วที่ซื้อหลังรอบเริ่มแล้วและถูกใช้ครอบช่องที่ใช้เกินสิทธิ์ของรอบนั้น (ช่องเพิ่ม/ใช้เกินจ่าย)
// นับต่อ ลูกค้า+วัน+รอบ ครั้งเดียว ไม่ซ้ำตามจำนวนลาน
export function buildLateTickets(days = []) {
  const totals = new Map();
  days.forEach((day) => {
    const seen = new Set();
    (day.groups || []).forEach((group) => {
      const key = `${customerKey(group)}::${group.startTime}`;
      if (seen.has(key)) return;
      seen.add(key);
      const extra = (Number(group.onSiteExtra) || 0) + (Number(group.extraSlots) || 0);
      const covered = Math.min(Number(group.ticketsDuringRound) || 0, extra);
      if (covered > 0) totals.set(customerKey(group), (totals.get(customerKey(group)) || 0) + covered);
    });
  });
  return totals;
}
