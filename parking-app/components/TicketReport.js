// ตาราง จอง / จ่ายจริง ต่อลานต่อรอบ พร้อมรายชื่อตั๋วที่ไม่มียอดจอง — รับข้อมูลที่คำนวณแล้ว ไม่เรียก API เอง
import { Fragment } from "react";
import { pctClass, thaiDate } from "./FollowUpPanels";
import { OPERATIONAL_TIME_BLOCKS } from "../lib/operational-day";
import { displayCustomerName, displayLotName } from "../lib/display";

const number = (value) => Number(value || 0).toLocaleString("th-TH");
const pct = (value) => (value === null || value === undefined ? "–" : `${value}%`);
const nameOf = (item) => displayCustomerName(item.customer) || item.docId;
const roundLabel = (index) => `${OPERATIONAL_TIME_BLOCKS[index].startTime.slice(0, 2)}–${OPERATIONAL_TIME_BLOCKS[(index + 1) % OPERATIONAL_TIME_BLOCKS.length].startTime.slice(0, 2)}`;

// เวลาที่ตีซ้ำกันยุบเป็น "21:47 ×2" · หลายวันแสดงเป็นจำนวนใบ เพราะเวลาไม่บอกวัน
function timesText(times, multiDay) {
  if (times.length === 0) return "";
  if (multiDay) return `${times.length} ใบ`;
  const counts = new Map();
  times.forEach((time) => counts.set(time, (counts.get(time) || 0) + 1));
  return Array.from(counts, ([time, count]) => (count > 1 ? `${time} ×${count}` : time)).join(", ");
}

const bookedPaidCell = (booked, paid, prevCovered = false) => (
  booked || paid
    ? (
      <td className={pctClass(booked > 0 ? Math.round((paid / booked) * 100) : 101)}>
        {booked} / {paid === 0 && prevCovered ? "ใช้ตั๋วเมื่อวาน" : paid}
      </td>
    )
    : <td className="fu-muted">–</td>
);

export function TicketReport({ report, from, to }) {
  const label = `${thaiDate(from)}${from !== to ? ` – ${thaiDate(to)}` : ""}`;
  const t = report.totals;
  const multiDay = t.days > 1;
  const roundLots = report.lots.filter((lot) => lot.booked > 0 || lot.paid > 0);
  const unbookedColumns = OPERATIONAL_TIME_BLOCKS.map((block, index) => index).filter((index) => report.unbooked.some((item) => item.rounds[index].length > 0));
  return (
    <div className="card">
      <h2 className="fu-title">จอง / จ่ายจริง {label}</h2>
      {report.missingDays.length > 0 && (
        <div className="alert alert-warning">ไม่รวม {report.missingDays.length} วัน ({report.missingDays.map((date) => thaiDate(date).slice(0, 5)).join(", ")}) เพราะตั๋วใน MIS ย้อนไม่ถึงแล้ว และยังไม่ได้เก็บไว้</div>
      )}
      {report.coveredDays.length === 0 ? <p className="fu-empty">ไม่มีข้อมูลตั๋วในช่วงนี้</p> : (
        <>
          <p className="tr-lead">จอง {number(t.booked)} · ตั๋ว {number(t.tickets)} ใบ = {pct(t.paidOfBookedPct)} ของยอดจอง</p>
          <div className="tr-chips">
            <span className="tr-accent">คนจอง {number(t.bookedPaid)} ({pct(t.bookedCustomersPct)})</span>
            <span className="tr-walk">ไม่มียอดจอง {number(t.unbooked)}</span>
          </div>

          <h3 className="fu-sub-title">แต่ละลาน</h3>
          <div className="fu-table-wrap">
            <table className="tr-table">
              <thead>
                <tr><th rowSpan={2} className="tr-name">ลาน</th><th rowSpan={2}>ช่อง</th><th rowSpan={2}>จอง</th><th rowSpan={2}>จ่ายจริง</th><th rowSpan={2} className="tr-accent">% ของยอดจอง</th><th colSpan={2}>% ของช่องจอด</th></tr>
                <tr><th>จอง</th><th>จ่าย</th></tr>
              </thead>
              <tbody>
                {report.lots.map((lot) => (lot.counted ? (
                  <tr key={lot.lot}>
                    <td className="tr-name">{displayLotName(lot.lot)}</td>
                    <td>{lot.slots}</td>
                    <td>{number(lot.booked)}</td>
                    <td><strong>{number(lot.paid)}</strong></td>
                    <td className={pctClass(lot.paidOfBookedPct)}>{pct(lot.paidOfBookedPct)}</td>
                    <td>{pct(lot.bookedPct)}</td>
                    <td>{pct(lot.paidPct)}</td>
                  </tr>
                ) : (
                  <tr key={lot.lot} className="tr-off">
                    <td className="tr-name">{displayLotName(lot.lot)}<small>ยังไม่มียอดจอง</small></td>
                    <td>{lot.slots}</td>
                    <td>–</td><td>–</td><td>–</td><td>–</td><td>–</td>
                  </tr>
                )))}
                <tr>
                  <td className="tr-name tr-walk">ไม่จอง (ไม่รู้ลาน)</td><td /><td /><td className="tr-walk">{number(t.unbooked)}</td><td /><td /><td />
                </tr>
                <tr className="tr-total">
                  <td className="tr-name">รวม</td><td>{t.slots}</td><td>{number(t.booked)}</td><td className="tr-accent">{number(t.tickets)}</td><td className="tr-accent">{pct(t.paidOfBookedPct)}</td><td>{pct(t.bookedPct)}</td><td>{pct(t.paidPct)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="fu-note">% ของช่องจอด = จำนวน ÷ (ช่อง × 6 รอบ × {t.days} วัน) · จำนวนช่องตามรายงานเก่า</p>

          <h3 className="fu-sub-title">แต่ละรอบ (จอง / จ่าย)</h3>
          <div className="fu-table-wrap">
            <table className="tr-table tr-rounds">
              <thead>
                <tr>
                  <th className="tr-name">รอบ</th>
                  {roundLots.map((lot) => <th key={lot.lot}>{displayLotName(lot.lot)}</th>)}
                  <th className="tr-walk">ไม่จอง</th><th>จองรวม</th><th>ตั๋วรวม</th><th className="tr-accent">% ของจอง</th>
                </tr>
              </thead>
              <tbody>
                {report.rounds.map((round, index) => (
                  <tr key={round.startTime}>
                    <td className="tr-name">{round.startTime}</td>
                    {roundLots.map((lot) => <Fragment key={lot.lot}>{bookedPaidCell(lot.rounds[index].booked, lot.rounds[index].paid, lot.rounds[index].prevCovered)}</Fragment>)}
                    <td className={round.unbooked > 0 ? "tr-walk" : "fu-muted"}>{round.unbooked || "–"}</td>
                    <td>{number(round.booked)}</td>
                    <td><strong>{number(round.tickets)}</strong></td>
                    <td className={pctClass(round.pct)}>{pct(round.pct)}</td>
                  </tr>
                ))}
                <tr className="tr-total">
                  <td className="tr-name">รวม</td>
                  {roundLots.map((lot) => <Fragment key={lot.lot}>{bookedPaidCell(lot.booked, lot.paid)}</Fragment>)}
                  <td className="tr-walk">{number(t.unbooked)}</td>
                  <td>{number(t.booked)}</td>
                  <td>{number(t.tickets)}</td>
                  <td className={pctClass(t.paidOfBookedPct)}>{pct(t.paidOfBookedPct)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="tr-chips"><span className="tr-ok">จ่ายครบ 100%</span><span className="tr-no">ต่ำกว่า 100%</span><span className="tr-over">เกิน 100%</span></div>

          <h3 className="fu-sub-title">ตีตั๋วแต่ไม่มียอดจอง {report.unbooked.length} ราย ({number(t.unbooked)} ใบ)</h3>
          {report.unbooked.length === 0 ? <p className="fu-empty">ไม่มี</p> : (
            <div className="fu-table-wrap">
              <table className="tr-table">
                <thead><tr><th className="tr-name">ลูกค้า</th>{unbookedColumns.map((index) => <th key={index}>{roundLabel(index)}</th>)}<th className="tr-walk">ตั๋ว</th></tr></thead>
                <tbody>
                  {report.unbooked.map((item) => (
                    <tr key={item.docId || item.customer}>
                      <td className="tr-name">{nameOf(item)}<small>{item.docId}</small></td>
                      {unbookedColumns.map((index) => <td key={index} className={item.rounds[index].length > 0 ? "tr-walk" : ""}>{timesText(item.rounds[index], multiDay)}</td>)}
                      <td>{item.tickets}</td>
                    </tr>
                  ))}
                  <tr className="tr-total"><td className="tr-name">รวม</td>{unbookedColumns.map((index) => <td key={index}>{report.rounds[index].unbooked}</td>)}<td>{number(t.unbooked)}</td></tr>
                </tbody>
              </table>
            </div>
          )}
          <p className="fu-note">วันของตั๋วนับจากเวลาพิมพ์ 06:00–05:59 (ตั๋ว 06:00–06:59 = รอบ 07:00 ของวันใหม่) · ตั๋วของคนจองอยู่ในรอบที่จอง (รวมตั๋วเกินยอดจอง) ส่วนคนไม่จองนับรอบตามเวลาพิมพ์ล่วงหน้า 1 ชั่วโมงก่อนรอบ (18:59 และ 19:01 = รอบ 19:00) จนกว่าคนตรวจจะกดพบรถ</p>
        </>
      )}
    </div>
  );
}
