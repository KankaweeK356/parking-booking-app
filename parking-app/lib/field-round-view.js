// ตรรกะแสดงผลหน้า /mobile (รปภ./จัดพื้นที่) ตามกติกาจ่ายก่อนรอบ — ฟังก์ชันล้วน ทดสอบได้โดยไม่ต้องเปิดหน้าจอ

export const MAX_INSPECTIONS_PER_ROUND = 2;

function customerKey(item) {
  return item.docId || item.customer;
}

function numberValue(value) {
  const parsed = Number.parseInt(String(value || "").replace(/[^0-9]/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

export function carryTagText(carryFrom) {
  if (!carryFrom || !(carryFrom.deficit > 0)) return "";
  return `ค้างตั๋ว ${carryFrom.deficit} จากรอบ ${carryFrom.startTime}`;
}

export function excessTagText(excessTickets) {
  const count = Number(excessTickets) || 0;
  return count > 0 ? `ตั๋วเกิน ${count}` : "";
}

// แถวรายชื่อลูกค้าของลานหนึ่งในรอบปัจจุบัน เรียงตามเลขช่องน้อยสุดของลูกค้า
// ประเภท 1 = จ่ายครบตามจอง ไม่มีค้างตั๋ว (ปุ่ม "จำนวนถูกต้อง"/"แก้จำนวน")
// ประเภท 2 = จ่ายไม่เท่าจอง หรือมีค้างตั๋วจากรอบก่อน (ปุ่ม "ตรวจ")
export function buildFieldRows({ groups = [], inspections = [], lot, startTime }) {
  return groups
    .filter((group) => group.lot === lot && group.startTime === startTime && group.isCurrentRound && (group.contracted || 0) > 0)
    .map((group) => {
      const key = customerKey(group);
      const history = inspections.filter((log) => customerKey(log) === key && log.lot === lot && log.startTime === startTime);
      const numbers = (group.slotNumbers || []).map(numberValue);
      const carry = carryTagText(group.carryFrom);
      const excessTickets = Number(group.excessTickets) || 0;
      return {
        key: `${key}::${lot}`,
        docId: group.docId,
        customer: group.customer,
        lot,
        startTime,
        contracted: group.contracted,
        paid: group.paid,
        actualUsed: group.actualUsed,
        extraSlots: group.extraSlots || 0,
        excessTickets,
        excessTag: excessTagText(excessTickets),
        carryFrom: group.carryFrom || null,
        carryTag: carry,
        rowType: group.paid === group.contracted && !carry ? 1 : 2,
        inspectionCount: group.inspectionCount || history.length,
        history,
        minSlotNumber: numbers.length ? Math.min(...numbers) : Number.MAX_SAFE_INTEGER,
        slotCodes: group.slotCodes || [],
      };
    })
    .sort((a, b) => a.minSlotNumber - b.minSlotNumber || String(a.customer).localeCompare(String(b.customer), "th"));
}

// แถวคนไม่ได้จองที่มีตั๋วในรอบปัจจุบัน (เรียงตามเวลาตีตั๋วใบแรก)
export function buildUnbookedRows(unbooked = []) {
  return [...(unbooked || [])]
    .filter((item) => (Number(item?.tickets) || 0) > 0)
    .sort((a, b) => {
      const timeA = String(a.times?.[0] || "99:99");
      const timeB = String(b.times?.[0] || "99:99");
      return timeA.localeCompare(timeB) || String(a.customer || a.docId || "").localeCompare(String(b.customer || b.docId || ""), "th");
    })
    .map((item) => ({
      key: customerKey(item),
      docId: item.docId || "",
      customer: item.customer || "",
      tickets: Number(item.tickets) || 0,
      tag: "ไม่ได้จอง",
      timesText: (item.times || []).join(", "),
    }));
}

// คัดคนไม่ได้จองที่ยังมีตั๋วเหลือ (walkins) ในรอบปัจจุบัน — ถ้ายืนยันพบรถไปบางคันแล้วยังมีตั๋วเหลือ แถวยังคงอยู่ตามจำนวนที่เหลือ
export function extractUnbookedForRound({ ticketDays = [], customerDays = [], currentRoundTime } = {}) {
  if (!currentRoundTime) return [];
  const bookedCustomerKeys = new Set(
    (customerDays || []).filter((c) => (c.booked || 0) > 0).map((c) => customerKey(c)).filter(Boolean)
  );
  return (ticketDays || [])
    .filter((row) => {
      const key = customerKey(row);
      return key && !bookedCustomerKeys.has(key);
    })
    .map((row) => {
      const times = (row.walkins || []).filter((item) => item.startTime === currentRoundTime).map((item) => item.time);
      return { docId: row.docId || "", customer: row.customer || "", tickets: times.length, times };
    })
    .filter((item) => item.tickets > 0);
}

// แยกแถวของแท็บ "ตรวจครั้งที่ N": ยังไม่ตรวจครั้งที่ N อยู่บน, ตรวจครั้งที่ N แล้วอยู่ล่าง (พับ)
export function splitRowsForTab(rows, tabNo) {
  const pending = [];
  const done = [];
  (rows || []).forEach((row) => {
    (row.inspectionCount >= tabNo ? done : pending).push(row);
  });
  return { pending, done };
}

// ผลตรวจครั้งที่ n ของแถวนั้น (เริ่มนับ 1) หรือ null
export function inspectionResult(row, no) {
  const entry = row?.history?.[no - 1];
  return entry ? { used: entry.used, checkedAt: entry.checkedAt } : null;
}

// ป้ายบนการ์ดช่อง/แถว "ตรวจครั้งที่ N ✓" คงอยู่หลังบันทึก
export function inspectionTag(count) {
  return count > 0 ? `ตรวจครั้งที่ ${Math.min(count, 99)} ✓` : "";
}

// หา group ของช่อง (ใช้แสดงป้ายตรวจแล้วบนการ์ดช่อง แม้ช่องนั้นกลายเป็นว่างหลังตรวจ)
export function groupForSlot(groups = [], slotCode, lot, startTime) {
  return groups.find((group) => group.lot === lot && group.startTime === startTime && (group.slotCodes || []).includes(slotCode)) || null;
}

// ช่องว่างในลานเดียวกันสำหรับปุ่ม "+" (ไม่ปิดใช้งาน ไม่ใช่ถนน และไม่มีรถ/ตั๋วจ่ายแล้วในรอบนี้)
export function freeSlotsForLot({ slots = [], bookings = [], lot, startTime }) {
  const occupied = new Set(bookings.filter((booking) => booking.startTime === startTime).map((booking) => booking.slot));
  return slots
    .filter((slot) => slot.lot === lot && !slot.isClosed && !slot.isRoad && !occupied.has(slot.code))
    .sort((a, b) => numberValue(a.number) - numberValue(b.number));
}

// "+" ได้เมื่อ จำนวนใช้จริงเต็มจำนวนจองแล้ว
export function canAddExtra(row) {
  return Boolean(row) && row.actualUsed >= row.contracted;
}

// ช่องเพิ่มของลูกค้านี้ในรอบปัจจุบันที่คนนี้ยกเลิกได้ (จัดพื้นที่ยกเลิกได้เฉพาะที่ตัวเองเพิ่ม)
export function cancellableExtras({ extras = [], row, startTime, employeeId, role }) {
  return extras.filter((extra) => {
    if (customerKey(extra) !== customerKey(row) || extra.lot !== row.lot || extra.startTime !== startTime) return false;
    return role !== "Field" || extra.createdByEmployeeId === employeeId;
  });
}
