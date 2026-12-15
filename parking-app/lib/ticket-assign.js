// ลงตั๋วทีละใบเข้ารอบ/ลานตามกติกา: ตั๋วของคนจองลงเฉพาะรอบที่จอง (เก่าก่อนตามจำนวนที่ใช้จริง ส่วนเกินลงรอบจองถัดไปที่ยังไม่ถูกตรวจ)
import { OPERATIONAL_TIME_BLOCKS } from "./operational-day.js";
import { roundStartMs } from "./round-payment.js";

const ROUNDS = OPERATIONAL_TIME_BLOCKS.map((block) => block.startTime);
const HOUR_MS = 60 * 60 * 1000;
const bangkokTime = (ms) => new Date(ms + 7 * HOUR_MS).toISOString().slice(11, 16);

export function ticketPlace(ms, date) {
  const offset = ms + HOUR_MS - roundStartMs(date, ROUNDS[0]);
  if (!(offset >= 0 && offset < 24 * HOUR_MS)) return null;
  return ROUNDS[Math.floor(offset / (4 * HOUR_MS))];
}

/**
 * @param {object} params
 * @param {string} params.date     วันปฏิบัติการ (YYYY-MM-DD)
 * @param {Array}  params.tickets  [{ ms }] ของลูกค้าคนเดียว เรียงเก่าก่อนได้ (รวมตั๋วเก่าที่ยังถูกใช้วันนี้)
 * @param {Array}  params.rounds   [{ startTime, checked: boolean, lots: [{ lot, units: number }] }]
 * @returns {Array<{ ms: number, time: string, startTime: string, lot: string, kind: "used"|"leftover" }>}
 */
export function assignTickets({ date, tickets = [], rounds = [] }) {
  const dayStart = roundStartMs(date, ROUNDS[0]);
  const dayEndMs = dayStart + 23 * HOUR_MS; // 06:00 ของวันถัดไป
  const sortedRounds = [...rounds]
    .filter((round) => ROUNDS.includes(round.startTime))
    .sort((a, b) => ROUNDS.indexOf(a.startTime) - ROUNDS.indexOf(b.startTime));

  const unitTargets = [];
  sortedRounds.forEach((round) => {
    (round.lots || []).forEach((lotEntry) => {
      const count = Math.max(0, Number(lotEntry.units) || 0);
      for (let i = 0; i < count; i += 1) {
        unitTargets.push({ startTime: round.startTime, lot: lotEntry.lot || "" });
      }
    });
  });

  const eligible = [...tickets]
    .filter((item) => Number.isFinite(item?.ms) && item.ms < dayEndMs)
    .sort((a, b) => a.ms - b.ms);

  const result = [];
  eligible.forEach((ticket, index) => {
    const place = ticketPlace(ticket.ms, date);
    if (index < unitTargets.length) {
      if (!place) return;
      const target = unitTargets[index];
      result.push({ ms: ticket.ms, time: bangkokTime(ticket.ms), startTime: target.startTime, lot: target.lot, kind: "used" });
      return;
    }
    if (!place) return;
    if (sortedRounds.length === 0) {
      result.push({ ms: ticket.ms, time: bangkokTime(ticket.ms), startTime: place, lot: "", kind: "leftover" });
      return;
    }
    const placeIndex = ROUNDS.indexOf(place);
    const targetRound =
      sortedRounds.find((round) => ROUNDS.indexOf(round.startTime) >= placeIndex && !round.checked) ||
      sortedRounds[sortedRounds.length - 1];
    const lot = targetRound.lots?.[0]?.lot || "";
    result.push({ ms: ticket.ms, time: bangkokTime(ticket.ms), startTime: targetRound.startTime, lot, kind: "leftover" });
  });

  return result;
}
