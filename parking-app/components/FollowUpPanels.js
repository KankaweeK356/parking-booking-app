// แผงข้อมูลของหน้า "ติดตามลูกค้าและงานจัดพื้นที่" — รับข้อมูลที่คำนวณแล้ว ไม่เรียก API เอง
import { Fragment, useState } from "react";
import { formatBangkokTime } from "../lib/operational-day";
import { displayCustomerName, displayLotName } from "../lib/display";

export function thaiDate(iso) {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("th-TH-u-ca-gregory", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${iso}T00:00:00Z`));
}

// สีของช่อง % ของยอดจอง: ต่ำกว่า 100 แดง · ครบ 100 เขียว · เกิน 100 เหลือง
export const pctClass = (value) => (value === null || value === undefined ? "" : value > 100 ? "tr-over" : value === 100 ? "tr-ok" : "tr-no");

const shortDate = (iso) => thaiDate(iso).slice(0, 5);
const periodLabel = (from, to) => `${thaiDate(from)}${from !== to ? ` – ${thaiDate(to)}` : ""}`;
const formatNumber = (value) => Number(value || 0).toLocaleString("th-TH");
const nameOf = (customer) => displayCustomerName(customer.customerName) || customer.docId;
const customerId = (customer) => customer.docId || customer.customerName;

// คนที่ต้องตามก่อน: ไม่มีตั๋วแต่เจอรถ → ไม่มีตั๋วหลายวัน → ยังขาดมากสุด
function followFirst(customers) {
  const noTicket = customers
    .filter((c) => c.noTicketDays.length > 0)
    .sort((a, b) => b.noTicketDays.filter((d) => d.carsSeen).length - a.noTicketDays.filter((d) => d.carsSeen).length || b.noTicketDays.length - a.noTicketDays.length)
    .slice(0, 2);
  const short = customers.filter((c) => c.short > 0 && !noTicket.includes(c)).slice(0, 2);
  return [
    ...noTicket.map((c) => ({ id: customerId(c), text: `${nameOf(c)} (ไม่มีตั๋ว ${c.noTicketDays.length} วัน${c.noTicketDays.some((d) => d.carsSeen) ? " เจอรถ" : ""})` })),
    ...short.map((c) => ({ id: customerId(c), text: `${nameOf(c)} (ยังขาด ${c.short} ใบ)` })),
  ];
}

// ป้ายของวันที่แสดงจากยอดที่ระบบเดิมบันทึกไว้
const OldLogicTag = () => <span className="fu-tag">logic เก่า</span>;

function RuleNotes({ from, startDate, missingDays, recordedDays }) {
  return (
    <>
      {from < startDate && (
        <p className="fu-note"><OldLogicTag /> วันก่อน {thaiDate(startDate)} ใช้กติกาเดิม (นับตั๋วของเมื่อวาน) จึงไม่มียอดจ่ายช้า</p>
      )}
      {recordedDays.length > 0 && (
        <p className="fu-note"><OldLogicTag /> {recordedDays.map(shortDate).join(", ")} แสดงจากยอดที่บันทึกไว้ เพราะตั๋วใน MIS ย้อนไม่ถึงแล้ว · ไม่ได้แยกจ่ายก่อนรอบ/จ่ายช้า (ยอดจ่ายรวมอยู่ในช่องจ่ายก่อนรอบ)</p>
      )}
      {missingDays.length > 0 && (
        <div className="alert alert-warning">ไม่รวม {missingDays.length} วัน ({missingDays.map(shortDate).join(", ")}) เพราะตั๋วใน MIS ย้อนไม่ถึงแล้ว และยังไม่ได้เก็บไว้</div>
      )}
    </>
  );
}

// รายละเอียดของคนหนึ่งในหนึ่งวัน: จองลานไหน รอบไหน จ่ายจริงเท่าไร
function SlotDetail({ slots }) {
  if (!slots?.length) return <p className="fu-note">วันนี้ไม่มีรายละเอียดลาน/รอบเก็บไว้</p>;
  return (
    <table className="fu-table fu-sub">
      <thead><tr><th>รอบ · ลาน</th><th>จอง</th><th>จ่ายรวม</th><th>ยังขาด</th></tr></thead>
      <tbody>
        {slots.map((slot) => {
          const short = Math.max(0, slot.booked - slot.paid - slot.late);
          return (
            <tr key={`${slot.startTime}-${slot.lot}`}>
              <td>{slot.startTime}<small>{displayLotName(slot.lot)}</small></td>
              <td>{slot.booked}</td>
              <td>{slot.paid + slot.late}{slot.late > 0 && <small className="fu-warn">ช้า {slot.late}</small>}</td>
              <td className={short > 0 ? "fu-bad" : ""}>{short}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function CustomerPanel({ customers, tickets, from, to, startDate, missingDays = [], recordedDays = [], oldLogicDays = [], openCustomer, setOpenCustomer }) {
  const [openDay, setOpenDay] = useState(null);
  const customer = openCustomer ? customers.customers.find((c) => customerId(c) === openCustomer) : null;
  const multiDay = from !== to;

  if (customer) {
    return (
      <div className="card">
        <button type="button" className="fu-back" onClick={() => setOpenCustomer(null)}>← ลูกค้าทั้งหมด</button>
        <h2 className="fu-title">{nameOf(customer)} · {periodLabel(from, to)}</h2>
        <div className="fu-lead">
          {customer.noTicketDays.length > 0 && (
            <p><strong className="fu-bad">ไม่มีตั๋ว {customer.noTicketDays.length} วัน:</strong> {customer.noTicketDays.map((d) => `${shortDate(d.date)}${d.carsSeen ? " (เจอรถ)" : ""}`).join(", ")}</p>
          )}
          {customer.shortDays.length > 0 && (
            <p><strong className="fu-warn">จ่ายไม่ครบ {customer.shortDays.length} วัน:</strong> {customer.shortDays.map((d) => `${shortDate(d.date)} (ขาด ${d.short} ใบ)`).join(", ")}</p>
          )}
          <p><strong>จ่ายครบ {customer.fullDays} วัน</strong>{customer.late > 0 ? ` · จ่ายช้ารวม ${customer.late} ใบ` : ""}</p>
        </div>
        <div className="fu-table-wrap">
          <table className="fu-table">
            <thead><tr><th>วันที่</th><th>จอง</th><th>จ่ายก่อนรอบ</th><th>จ่ายช้า</th><th>จ่ายรวม</th><th>ยังขาด</th></tr></thead>
            <tbody>
              {customer.days.map((day) => {
                const open = customer.days.length === 1 || openDay === day.date;
                return (
                  <Fragment key={day.date}>
                    <tr className="fu-row" onClick={() => setOpenDay(open ? null : day.date)}>
                      <td>{shortDate(day.date)}{customer.days.length > 1 && (open ? " ▾" : " ▸")}{day.oldLogic && <OldLogicTag />}{day.noTicket && <span className="fu-badge">ไม่มีตั๋ว{day.carsSeen ? " · เจอรถ" : ""}</span>}</td>
                      <td>{day.booked}</td>
                      <td>{day.oldLogic ? "–" : day.paid}</td>
                      <td className={day.late > 0 ? "fu-warn" : ""}>{day.oldLogic ? "–" : day.late}</td>
                      <td><strong>{day.paid + day.late}</strong></td>
                      <td className={day.short > 0 ? "fu-bad" : ""}>{day.short}</td>
                    </tr>
                    {open && <tr><td colSpan={6}><SlotDetail slots={day.slots} /></td></tr>}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const t = customers.totals;
  const first = followFirst(customers.customers);
  const hasTickets = tickets?.total > 0;
  const usedOnBooking = hasTickets ? tickets.total - t.excess - tickets.unbooked.tickets : 0;
  // จ่ายรวมนับสิทธิ์ที่ยกมาจากตั๋วของวันก่อนด้วย จึงอาจมากกว่าตั๋วของช่วงนี้ที่ใช้กับยอดจอง
  const carried = hasTickets && from >= startDate && missingDays.length === 0 ? t.paid + t.late - usedOnBooking : 0;
  return (
    <div className="card">
      <h2 className="fu-title">ลูกค้า {periodLabel(from, to)}{oldLogicDays.length > 0 && <OldLogicTag />}</h2>
      <RuleNotes from={from} startDate={startDate} missingDays={missingDays} recordedDays={recordedDays} />
      {customers.customers.length === 0 ? <p className="fu-empty">ไม่มีข้อมูลลูกค้าในช่วงนี้</p> : (
        <>
          <div className="fu-lead">
            <p><strong>จาก {t.customerCount} คน:</strong> จ่ายช้า {t.lateCustomers} คน · ยังขาด {t.shortCustomers} คน ({formatNumber(t.short)} ใบ) · ไม่มีตั๋ว {t.noTicketCustomers} คน</p>
            {first.length > 0 && (
              <p>ต้องตามก่อน: {first.map((item, index) => (
                <span key={item.id}>{index > 0 ? ", " : ""}<button type="button" className="fu-link" onClick={() => setOpenCustomer(item.id)}>{item.text}</button></span>
              ))}</p>
            )}
          </div>
          {hasTickets && (
            <>
              <p className="tr-lead">ตั๋วทั้งหมด {formatNumber(tickets.total)} ใบ</p>
              <div className="tr-chips">
                <span className="tr-accent">ใช้กับยอดจอง {formatNumber(usedOnBooking)}</span>
                <span className="tr-over">เกินจอง {formatNumber(t.excess)}</span>
                <span className="tr-walk">ไม่มียอดจอง {formatNumber(tickets.unbooked.tickets)}</span>
              </div>
            </>
          )}
          <div className="fu-table-wrap">
            <table className="tr-table">
              <thead><tr><th className="tr-name">ลูกค้า</th><th>จอง</th><th>จ่ายก่อนรอบ</th><th>จ่ายช้า</th><th className="tr-accent">จ่ายรวม</th><th className="tr-no">ยังขาด</th><th className="tr-over">ตั๋วเกิน</th><th>% ของยอดจอง</th></tr></thead>
              <tbody>
                {customers.customers.map((item) => {
                  const notFull = item.shortDays.length + item.noTicketDays.length;
                  return (
                    <tr key={customerId(item)} className="fu-row" onClick={() => setOpenCustomer(customerId(item))}>
                      <td className="tr-name">
                        <strong>{nameOf(item)}</strong>
                        <small>{item.docId}{multiDay && notFull > 0 ? ` · ไม่ครบ ${notFull} จาก ${item.daysCount} วัน` : ""}</small>
                        {item.noTicketDays.length > 0 && (
                          <span className="fu-badge">ไม่มีตั๋ว{multiDay ? ` ${item.noTicketDays.length} วัน` : ""}{item.noTicketDays.some((d) => d.carsSeen) ? " · เจอรถ" : ""}</span>
                        )}
                      </td>
                      <td>{item.booked}</td>
                      <td>{item.paid}</td>
                      <td className={item.late > 0 ? "fu-warn" : ""}>{item.late}</td>
                      <td className="tr-accent">{item.paid + item.late}</td>
                      <td className={item.short > 0 ? "tr-no" : ""}>{item.short}</td>
                      <td className={item.excess > 0 ? "tr-over" : ""}>{item.tickets === null ? "–" : item.excess}</td>
                      <td className={pctClass(item.ticketPct)}>{item.ticketPct === null ? "–" : `${item.ticketPct}%`}</td>
                    </tr>
                  );
                })}
                <tr className="tr-total">
                  <td className="tr-name">รวมคนจอง</td>
                  <td>{formatNumber(t.booked)}</td>
                  <td>{formatNumber(t.paid)}</td>
                  <td>{formatNumber(t.late)}</td>
                  <td className="tr-accent">{formatNumber(t.paid + t.late)}</td>
                  <td className="tr-no">{formatNumber(t.short)}</td>
                  <td className="tr-over">{hasTickets ? formatNumber(t.excess) : "–"}</td>
                  <td>{t.ticketPct === null ? "–" : `${t.ticketPct}%`}</td>
                </tr>
                {hasTickets && tickets.unbooked.people > 0 && (
                  <tr className="tr-total">
                    <td className="tr-name tr-walk">ไม่จอง {tickets.unbooked.people} ราย</td>
                    <td>–</td><td>–</td><td>–</td><td className="tr-walk">{formatNumber(tickets.unbooked.tickets)}</td><td>–</td><td>–</td><td>–</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {carried > 0 && <p className="fu-note">จ่ายรวม {formatNumber(t.paid + t.late)} มี {formatNumber(carried)} ใบยกมาจากตั๋วที่ตีไว้ก่อนช่วงที่เลือก จึงไม่อยู่ในยอดใช้กับยอดจอง {formatNumber(usedOnBooking)}</p>}
          {hasTickets && <p className="fu-note">% ของยอดจอง = ตั๋วที่ตีในช่วงนั้น ÷ จอง · รายชื่อคนไม่จองพร้อมเวลาอยู่ในแท็บการใช้ลาน</p>}
          <p className="fu-note">หน่วยเป็นใบ (1 ใบ = จอด 1 ช่อง 1 รอบ) · <strong>จ่ายก่อนรอบ</strong> = ซื้อตั๋วก่อนรอบเริ่ม · <strong>จ่ายช้า</strong> = ซื้อหลังรอบเริ่มเพื่อครอบช่องที่จอดเกินจากที่จ่ายไว้ · <strong>จ่ายรวม</strong> = จ่ายก่อนรอบ + จ่ายช้า · <strong>ยังขาด</strong> = จอง − จ่ายรวม · เรียงจากยังขาดมากไปน้อย กดที่ชื่อเพื่อดูรายลาน/รอบ</p>
        </>
      )}
    </div>
  );
}

export function StaffPanel({ staff, from, to, startDate, openPerson, setOpenPerson }) {
  const person = openPerson ? staff.people.find((p) => p.key === openPerson) : null;

  if (person) {
    return (
      <div className="card">
        <button type="button" className="fu-back" onClick={() => setOpenPerson(null)}>← ผู้บันทึกทั้งหมด</button>
        <h2 className="fu-title">{person.name}</h2>
        <div className="fu-table-wrap">
          <table className="fu-table">
            <thead><tr><th>เวลาบันทึก</th><th>วัน/รอบ/ลาน</th><th>ลูกค้า</th><th>ใช้จริง</th></tr></thead>
            <tbody>
              {person.items.map((item, index) => {
                const changed = item.previousUsed !== "" && Number(item.previousUsed) !== Number(item.actualUsedSlots);
                return (
                  <tr key={`${item.createdAt}-${index}`}>
                    <td>{formatBangkokTime(item.createdAt)}{item.timing === "ย้อนหลัง" && <small className="fu-warn">ย้อนหลัง</small>}</td>
                    <td>{thaiDate(item.operationalDate)}<small>{item.startTime} · {displayLotName(item.lot)}</small></td>
                    <td>{displayCustomerName(item.customer) || item.docId}</td>
                    <td className={changed ? "fu-warn" : ""}>{changed ? `${item.previousUsed} → ` : ""}{item.actualUsedSlots}/{item.contractedSlots}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const coverage = staff.coverage;
  const t = coverage.totals;
  const countCell = (done, need) => (
    <td className={done < need ? "fu-warn" : ""}>{need > 0 && done === 0 ? "⚠ " : ""}{need > 0 ? done : "–"}</td>
  );
  return (
    <div className="card">
      <h2 className="fu-title">ตรวจครบไหม {periodLabel(from, to)}</h2>
      {from < startDate && <p className="fu-note">ความครบของการตรวจนับตั้งแต่ {thaiDate(startDate)} ที่เริ่มตรวจ 2 ครั้ง</p>}
      {t.need === 0 ? <p className="fu-empty">ไม่มีข้อมูลการตรวจในช่วงนี้</p> : (
        <>
          <div className="fu-summary">
            <div><strong>{t.first} / {t.need}</strong><span>ตรวจครั้งที่ 1</span></div>
            <div><strong>{t.second} / {t.need}</strong><span>ตรวจครั้งที่ 2</span></div>
            <div><strong>{t.changed}</strong><span>ตรวจซ้ำแล้วตัวเลขเปลี่ยน</span></div>
          </div>
          <div className="fu-table-wrap">
            <table className="fu-table">
              <thead><tr><th>รอบ</th><th>ต้องตรวจ</th><th>ครั้งที่ 1</th><th>ครั้งที่ 2</th></tr></thead>
              <tbody>
                {coverage.rounds.map((round) => (
                  <tr key={round.startTime}>
                    <td>{round.startTime}</td>
                    <td>{round.need}</td>
                    {countCell(round.first, round.need)}
                    {countCell(round.second, round.need)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fu-note">นับเป็นราย (ลูกค้า 1 คน ใน 1 ลาน 1 รอบ) · ตัวเลขสีส้ม = ยังตรวจไม่ครบ</p>
        </>
      )}
      <h3 className="fu-sub">แยกตามผู้บันทึก (กดเพื่อดูรายการ)</h3>
      {staff.people.length === 0 ? <p className="fu-empty">ไม่มีการบันทึกในช่วงนี้</p> : (
        <div className="fu-table-wrap">
          <table className="fu-table">
            <thead><tr><th>ผู้บันทึก</th><th>วัน</th><th>กดบันทึก</th><th>แก้ตัวเลข</th></tr></thead>
            <tbody>
              {staff.people.map((item) => (
                <tr key={item.key} className="fu-row" onClick={() => setOpenPerson(item.key)}>
                  <td><strong>{item.name}</strong><small>{item.employeeId}</small></td>
                  <td>{item.daysCount}</td>
                  <td>{item.records}</td>
                  <td>{item.edits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// สีเดียวเข้ม-อ่อนตามการใช้ (ไม่ใช้สีเขียว/แดง เพราะใช้น้อยไม่ได้แปลว่าดี)
const heatColor = (pct) => `rgba(37, 125, 224, ${(0.06 + Math.min(100, pct) * 0.0065).toFixed(2)})`;

function HeatCell({ cell }) {
  return cell.hasData ? <td style={{ background: heatColor(cell.pct) }}>{Math.round(cell.pct)}</td> : <td className="fu-heat-none">–</td>;
}

function UsageBar({ label, round }) {
  return (
    <div className="fu-usage-row">
      <div className="fu-usage-head"><strong>{label}</strong><span>{round.hasData ? `${round.pct}% · ${formatNumber(round.used)} / ${formatNumber(round.capacity)}` : "ไม่ได้ตรวจ"}</span></div>
      <div className="fu-usage-track"><div className="fu-usage-fill" style={{ width: `${round.hasData ? Math.min(100, round.pct) : 0}%` }} /></div>
    </div>
  );
}

export function UsagePanel({ usage, from, to, openLot, setOpenLot }) {
  const label = periodLabel(from, to);
  const lot = openLot ? usage.lots.find((item) => item.lot === openLot) : null;
  const skipped = usage.skippedDays || [];
  const skippedNote = skipped.length > 0 ? (
    <div className="alert alert-warning">ไม่รวม {skipped.length} วัน ({skipped.map(shortDate).join(", ")}) เพราะตั๋วใน MIS ย้อนไม่ถึงแล้ว และยังไม่ได้เก็บไว้</div>
  ) : null;

  if (!usage.summary) {
    return (
      <div className="card">
        <h2 className="fu-title">การใช้ลาน {label}</h2>
        {skippedNote}
        <p className="fu-empty">ยังไม่มีข้อมูลในช่วงนี้ (ข้อมูลเริ่มตั้งแต่ {thaiDate(usage.startDate)} และต้องมีผลตรวจของจัดพื้นที่)</p>
      </div>
    );
  }

  if (lot) {
    return (
      <div className="card">
        <button type="button" className="fu-back" onClick={() => setOpenLot(null)}>← ทุกลาน</button>
        <h2 className="fu-title">{displayLotName(lot.lot)} · {label}</h2>
        <p className="fu-note">ใช้ {formatNumber(lot.used)} / {formatNumber(lot.capacity)} ช่อง-รอบ · {lot.pct}% · มีผลตรวจ {lot.roundsWithData} จาก {lot.roundsTotal} รอบ</p>
        <h3 className="fu-sub">แต่ละรอบ</h3>
        {lot.rounds.map((round) => <UsageBar key={round.startTime} label={`รอบ ${round.startTime}`} round={round} />)}
        <h3 className="fu-sub">รายลูกค้า</h3>
        {lot.customers.length === 0 ? <p className="fu-empty">ไม่มีข้อมูลลูกค้า</p> : (
          <div className="fu-table-wrap">
            <table className="fu-table">
              <thead><tr><th>ลูกค้า</th><th>จอง</th><th>จ่ายก่อนรอบ</th><th>ใช้จริง</th><th>หมายเหตุ</th></tr></thead>
              <tbody>
                {lot.customers.map((item) => (
                  <tr key={item.docId || item.customer}>
                    <td><strong>{displayCustomerName(item.customer) || item.docId}</strong><small>{item.docId}</small></td>
                    <td>{item.booked}</td>
                    <td className={item.paid !== item.booked ? "fu-warn" : ""}>{item.paid}</td>
                    <td className={item.used !== item.paid ? "fu-warn" : ""}>{item.used}</td>
                    <td>{[item.extra > 0 ? `เพิ่มช่อง ${item.extra}` : "", item.carryTickets > 0 ? `ค้างตั๋ว ${item.carryTickets} (${item.carryRounds} รอบ)` : ""].filter(Boolean).join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="fu-note">ใช้จริง = ผลตรวจหน้างาน (รอบที่ไม่ได้ตรวจใช้ค่าเท่าที่จ่าย)</p>
        {(usage.archivedDays || []).length > 0 && (
          <p className="fu-note">รายลูกค้าของลานนับเฉพาะวันที่ยังมีตั๋วใน MIS · อีก {usage.archivedDays.length} วันมีแค่ยอดรวมต่อลานต่อรอบ</p>
        )}
      </div>
    );
  }

  const lots = usage.lots.filter((item) => item.hasData).sort((a, b) => b.pct - a.pct);
  const noData = usage.lots.filter((item) => !item.hasData);
  const used = usage.rounds.reduce((sum, round) => sum + round.used, 0);
  const capacity = usage.rounds.reduce((sum, round) => sum + round.capacity, 0);
  const total = { hasData: capacity > 0, pct: capacity > 0 ? Math.round((used / capacity) * 1000) / 10 : 0 };
  return (
    <div className="card">
      <h2 className="fu-title">ผลตรวจรถ {label}</h2>
      {skippedNote}
      <div className="fu-lead">
        <p><strong>จอดจริง {total.pct}%</strong> · เจอ {formatNumber(used)} ครั้ง จากที่จอดได้ {formatNumber(capacity)} ครั้ง (1 ครั้ง = 1 ช่อง 1 รอบ) · ไม่ใช่จำนวนตั๋ว</p>
        <p>ใช้มากสุด: {displayLotName(usage.summary.busiestLot)} · ว่างสุด: {displayLotName(usage.summary.emptiestLot)} · รอบแน่นสุด: {usage.summary.busiestRound}</p>
      </div>
      <table className="fu-heat">
        <thead>
          <tr><th className="fu-heat-name">ลาน (%)</th>{usage.rounds.map((round) => <th key={round.startTime}>{round.startTime.slice(0, 2)}น.</th>)}<th className="fu-heat-total">รวม</th></tr>
        </thead>
        <tbody>
          {lots.map((item) => (
            <tr key={item.lot}>
              <td className="fu-heat-name"><button type="button" className="fu-link" onClick={() => setOpenLot(item.lot)}>{displayLotName(item.lot)}</button></td>
              {item.rounds.map((round) => <HeatCell key={round.startTime} cell={round} />)}
              <td className="fu-heat-total">{Math.round(item.pct)}</td>
            </tr>
          ))}
          <tr className="fu-heat-sum">
            <td className="fu-heat-name">ทุกลาน</td>
            {usage.rounds.map((round) => <HeatCell key={round.startTime} cell={round} />)}
            <td className="fu-heat-total">{Math.round(total.pct)}</td>
          </tr>
        </tbody>
      </table>
      <p className="fu-note">เรียงจากใช้มากไปน้อย · สีเข้ม = ใช้มาก · “–” = ไม่ได้ตรวจ (ไม่ใช่ 0%) · กดชื่อลานเพื่อดูรายลูกค้า{usage.ticketsStale ? " · ข้อมูลตั๋วอาจไม่ล่าสุด" : ""}</p>
      {noData.length > 0 && <p className="fu-note">ไม่มีผลตรวจเลย: {noData.map((item) => displayLotName(item.lot)).join(", ")}</p>}
    </div>
  );
}
