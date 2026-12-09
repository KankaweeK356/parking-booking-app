import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { addDaysToIso, formatBangkokTime, getCurrentOperationalDateIso } from "../../lib/operational-day";
import { displayCustomerName, displayLotName } from "../../lib/display";
import { FOLLOW_UP_MAX_DAYS, FOLLOW_UP_MIN_DATE } from "../../lib/follow-up";

function thaiDate(iso) {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("th-TH-u-ca-gregory", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${iso}T00:00:00Z`));
}

const OUTCOME_TEXT = {
  less: "จ่ายน้อยกว่าที่จอง",
  equal: "จ่ายเท่าที่จอง",
  more: "จ่ายมากกว่าที่จอง",
  zero: "จ่าย 0 (หยุด)",
};

export default function FollowUpPage() {
  const maxDate = useMemo(() => addDaysToIso(getCurrentOperationalDateIso(), -1), []);
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [from, setFrom] = useState(maxDate);
  const [to, setTo] = useState(maxDate);
  const [tab, setTab] = useState("customers");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [openCustomer, setOpenCustomer] = useState(null);
  const [openPerson, setOpenPerson] = useState(null);
  const [usage, setUsage] = useState(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState("");
  const [openLot, setOpenLot] = useState(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => { setUser(result?.user || null); setAuthChecking(false); })
      .catch(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    if (user?.role !== "Admin") return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      setOpenCustomer(null);
      setOpenPerson(null);
      try {
        const response = await fetch(`/api/admin/follow-up?from=${from}&to=${to}`);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "โหลดข้อมูลไม่สำเร็จ");
        if (!cancelled) setData(result);
      } catch (err) {
        if (!cancelled) { setError(err.message); setData(null); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [user, from, to]);

  useEffect(() => {
    if (user?.role !== "Admin" || tab !== "usage") return;
    let cancelled = false;
    async function loadUsage() {
      setUsageLoading(true);
      setUsageError("");
      setOpenLot(null);
      try {
        const response = await fetch(`/api/admin/lot-usage?from=${from}&to=${to}`);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "โหลดข้อมูลไม่สำเร็จ");
        if (!cancelled) setUsage(result);
      } catch (err) {
        if (!cancelled) { setUsageError(err.message); setUsage(null); }
      } finally {
        if (!cancelled) setUsageLoading(false);
      }
    }
    loadUsage();
    return () => { cancelled = true; };
  }, [user, from, to, tab]);

  function clampDate(value) {
    if (!value) return null;
    if (value > maxDate) return maxDate;
    if (value < FOLLOW_UP_MIN_DATE) return FOLLOW_UP_MIN_DATE;
    return value;
  }
  function changeFrom(value) {
    const next = clampDate(value);
    if (!next) return;
    setFrom(next);
    if (next > to) setTo(next);
    else if (new Date(`${to}T00:00:00Z`) - new Date(`${next}T00:00:00Z`) > (FOLLOW_UP_MAX_DAYS - 1) * 86400000) setTo(addDaysToIso(next, FOLLOW_UP_MAX_DAYS - 1) > maxDate ? maxDate : addDaysToIso(next, FOLLOW_UP_MAX_DAYS - 1));
  }
  function changeTo(value) {
    const next = clampDate(value);
    if (!next) return;
    setTo(next);
    if (next < from) setFrom(next);
    else if (new Date(`${next}T00:00:00Z`) - new Date(`${from}T00:00:00Z`) > (FOLLOW_UP_MAX_DAYS - 1) * 86400000) setFrom(addDaysToIso(next, -(FOLLOW_UP_MAX_DAYS - 1)));
  }
  function quick(kind) {
    if (kind === "yesterday") { setFrom(maxDate); setTo(maxDate); }
    if (kind === "week") { setFrom(clampDate(addDaysToIso(maxDate, -6))); setTo(maxDate); }
    if (kind === "month") { setFrom(clampDate(`${maxDate.slice(0, 7)}-01`)); setTo(maxDate); }
  }

  if (authChecking) return <div className="page"><p className="subtitle">กำลังตรวจสอบสิทธิ์...</p></div>;
  if (user?.role !== "Admin") {
    return (
      <div>
        <div className="top-bar"><div className="inner"><h1>📈 ติดตามลูกค้าและงานจัดพื้นที่</h1><Link href="/" className="back">หน้าหลัก</Link></div></div>
        <div className="page"><div className="alert alert-error">หน้านี้สำหรับผู้ดูแลระบบเท่านั้น</div></div>
      </div>
    );
  }

  const customers = data?.customers;
  const staff = data?.staff;
  const customer = customers && openCustomer ? customers.customers.find((c) => (c.docId || c.customerName) === openCustomer) : null;
  const person = staff && openPerson ? staff.people.find((p) => p.key === openPerson) : null;

  return (
    <div>
      <div className="top-bar"><div className="inner"><h1>📈 ติดตามลูกค้าและงานจัดพื้นที่</h1><Link href="/" className="back">หน้าหลัก</Link></div></div>
      <div className="page fu-page">
        <div className="card">
          <div className="fu-dates">
            <div><label htmlFor="fu-from">ตั้งแต่วันที่</label><input id="fu-from" type="date" value={from} min={FOLLOW_UP_MIN_DATE} max={maxDate} onChange={(e) => changeFrom(e.target.value)} /></div>
            <div><label htmlFor="fu-to">ถึงวันที่</label><input id="fu-to" type="date" value={to} min={FOLLOW_UP_MIN_DATE} max={maxDate} onChange={(e) => changeTo(e.target.value)} /></div>
          </div>
          <div className="fu-quick">
            <button type="button" className="btn btn-secondary" onClick={() => quick("yesterday")}>เมื่อวาน</button>
            <button type="button" className="btn btn-secondary" onClick={() => quick("week")}>7 วันล่าสุด</button>
            <button type="button" className="btn btn-secondary" onClick={() => quick("month")}>เดือนนี้</button>
          </div>
          <p className="fu-note">ดูได้เฉพาะวันที่ปิดแล้ว (ถึงเมื่อวาน) · เริ่มตั้งแต่ {thaiDate(FOLLOW_UP_MIN_DATE)} · ครั้งละไม่เกิน {FOLLOW_UP_MAX_DAYS} วัน</p>
        </div>

        <div className="fu-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "customers"} className={`fu-tab${tab === "customers" ? " is-active" : ""}`} onClick={() => setTab("customers")}>ลูกค้า</button>
          <button type="button" role="tab" aria-selected={tab === "staff"} className={`fu-tab${tab === "staff" ? " is-active" : ""}`} onClick={() => setTab("staff")}>จัดพื้นที่</button>
          <button type="button" role="tab" aria-selected={tab === "usage"} className={`fu-tab${tab === "usage" ? " is-active" : ""}`} onClick={() => setTab("usage")}>การใช้ลาน</button>
        </div>

        {tab === "usage" && usageError && <div className="alert alert-error">{usageError}</div>}
        {tab === "usage" && usageLoading && <div className="card"><p className="subtitle">กำลังโหลดข้อมูล...</p></div>}
        {tab === "usage" && !usageLoading && usage && (
          <UsagePanel usage={usage} from={from} to={to} openLot={openLot} setOpenLot={setOpenLot} />
        )}

        {tab !== "usage" && error && <div className="alert alert-error">{error}</div>}
        {tab !== "usage" && loading && <div className="card"><p className="subtitle">กำลังโหลดข้อมูล...</p></div>}

        {!loading && data && tab === "customers" && !customer && (
          <div className="card">
            <h2 className="fu-title">ลูกค้า {thaiDate(from)}{from !== to ? ` – ${thaiDate(to)}` : ""}</h2>
            <div className="fu-summary">
              <div><strong>{customers.totals.customerCount}</strong><span>ลูกค้า</span></div>
              <div><strong>{customers.totals.shortfall}</strong><span>ขาดรวม (ใบ)</span></div>
              <div><strong>{customers.totals.counts.less + customers.totals.counts.zero}</strong><span>วัน-ลูกค้าที่จ่ายไม่ถึง</span></div>
            </div>
            {customers.customers.length === 0 ? <p className="fu-empty">ไม่มีข้อมูลลูกค้าในช่วงนี้</p> : (
              <div className="fu-table-wrap">
                <table className="fu-table">
                  <thead><tr><th>ลูกค้า</th><th>วัน</th><th>จอง</th><th>จ่าย</th><th>ขาดรวม (ใบ)</th><th>น้อยกว่า</th><th>0 (หยุด)</th><th>จ่ายหลังรอบเริ่ม</th></tr></thead>
                  <tbody>
                    {customers.customers.map((item) => (
                      <tr key={item.docId || item.customerName} className="fu-row" onClick={() => setOpenCustomer(item.docId || item.customerName)}>
                        <td><strong>{displayCustomerName(item.customerName) || item.docId}</strong><small>{item.docId}</small></td>
                        <td>{item.daysCount}</td>
                        <td>{item.booked}</td>
                        <td>{item.paid}</td>
                        <td className={item.shortfall > 0 ? "fu-bad" : ""}>{item.shortfall}</td>
                        <td className={item.counts.less > 0 ? "fu-warn" : ""}>{item.counts.less}</td>
                        <td className={item.counts.zero > 0 ? "fu-bad" : ""}>{item.counts.zero}</td>
                        <td>{data.lateTicketsAvailable ? item.lateTickets : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="fu-note">เรียงจากขาดมากไปน้อย · กดที่ชื่อเพื่อดูรายวัน · “จ่ายหลังรอบเริ่ม” = ตั๋วที่ซื้อหลังรอบเริ่มและใช้ครอบช่องที่เกินสิทธิ์ (นับเฉพาะวันที่ใช้กติกาใหม่ ตั้งแต่ {thaiDate(data.startDate || "2026-12-10")})</p>
          </div>
        )}

        {!loading && data && tab === "customers" && customer && (
          <div className="card">
            <button type="button" className="fu-back" onClick={() => setOpenCustomer(null)}>← ลูกค้าทั้งหมด</button>
            <h2 className="fu-title">{displayCustomerName(customer.customerName) || customer.docId}</h2>
            <div className="fu-table-wrap">
              <table className="fu-table">
                <thead><tr><th>วันที่</th><th>จอง</th><th>จ่าย</th><th>ขาด (ใบ)</th><th>ผล</th></tr></thead>
                <tbody>
                  {customer.days.map((day) => (
                    <tr key={day.date}>
                      <td>{thaiDate(day.date)}</td>
                      <td>{day.booked}</td>
                      <td>{day.paid}</td>
                      <td className={day.shortfall > 0 ? "fu-bad" : ""}>{day.shortfall}</td>
                      <td className={day.outcome === "zero" ? "fu-bad" : day.outcome === "less" ? "fu-warn" : ""}>{OUTCOME_TEXT[day.outcome]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!loading && data && tab === "staff" && !person && (
          <div className="card">
            <h2 className="fu-title">งานจัดพื้นที่ {thaiDate(from)}{from !== to ? ` – ${thaiDate(to)}` : ""}</h2>
            <div className="fu-summary">
              <div><strong>{staff.team.records}</strong><span>รายการบันทึก</span></div>
              <div><strong>{staff.team.customers}</strong><span>ลูกค้า-วันที่ตรวจ</span></div>
              <div><strong>{staff.team.edits}</strong><span>แก้ไขภายหลัง</span></div>
              <div><strong>{staff.team.backfill}</strong><span>บันทึกย้อนหลัง</span></div>
            </div>
            <h3 className="fu-sub">แยกตามรอบ</h3>
            <div className="fu-table-wrap">
              <table className="fu-table">
                <thead><tr><th>รอบ</th><th>บันทึก</th><th>ในรอบ</th><th>ย้อนหลัง</th><th>ลูกค้า</th></tr></thead>
                <tbody>
                  {staff.rounds.map((round) => (
                    <tr key={round.startTime}>
                      <td>{round.startTime}</td>
                      <td>{round.records}</td>
                      <td>{round.inRound}</td>
                      <td className={round.backfill > 0 ? "fu-warn" : ""}>{round.backfill}</td>
                      <td>{round.customers}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3 className="fu-sub">แยกตามผู้บันทึก</h3>
            {staff.people.length === 0 ? <p className="fu-empty">ไม่มีการบันทึกในช่วงนี้</p> : (
              <div className="fu-table-wrap">
                <table className="fu-table">
                  <thead><tr><th>ผู้บันทึก</th><th>วัน</th><th>บันทึก</th><th>แก้ไข</th><th>ย้อนหลัง</th></tr></thead>
                  <tbody>
                    {staff.people.map((item) => (
                      <tr key={item.key} className="fu-row" onClick={() => setOpenPerson(item.key)}>
                        <td><strong>{item.name}</strong><small>{item.employeeId}</small></td>
                        <td>{item.daysCount}</td>
                        <td>{item.records}</td>
                        <td>{item.edits}</td>
                        <td className={item.backfill > 0 ? "fu-warn" : ""}>{item.backfill}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="fu-note">นับจากรายการที่บันทึกไว้เท่านั้น · &ldquo;ย้อนหลัง&rdquo; = บันทึกหลังรอบนั้นจบแล้ว</p>
          </div>
        )}

        {!loading && data && tab === "staff" && person && (
          <div className="card">
            <button type="button" className="fu-back" onClick={() => setOpenPerson(null)}>← ผู้บันทึกทั้งหมด</button>
            <h2 className="fu-title">{person.name}</h2>
            <div className="fu-table-wrap">
              <table className="fu-table">
                <thead><tr><th>เวลาบันทึก</th><th>วัน/รอบ/ลาน</th><th>ลูกค้า</th><th>ใช้จริง</th><th>การบันทึก</th></tr></thead>
                <tbody>
                  {person.items.map((item, index) => (
                    <tr key={`${item.createdAt}-${index}`}>
                      <td>{formatBangkokTime(item.createdAt)}</td>
                      <td>{thaiDate(item.operationalDate)}<small>{item.startTime} · {displayLotName(item.lot)}</small></td>
                      <td>{displayCustomerName(item.customer) || item.docId}</td>
                      <td>{item.previousUsed !== "" ? `${item.previousUsed} → ` : ""}{item.actualUsedSlots}/{item.contractedSlots}</td>
                      <td className={item.timing === "ย้อนหลัง" ? "fu-warn" : ""}>{item.action} · {item.timing}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("th-TH");
}

function UsageBar({ label, pct, level, detail, onClick, note }) {
  return (
    <div className={`fu-usage-row${onClick ? " is-clickable" : ""}`} onClick={onClick} role={onClick ? "button" : undefined}>
      <div className="fu-usage-head"><strong>{label}</strong><span>{level === "none" ? "ไม่มีข้อมูล" : `${pct}% · ${detail}`}</span></div>
      <div className="fu-usage-track"><div className={`fu-usage-fill fu-usage-${level}`} style={{ width: `${level === "none" ? 0 : Math.min(100, pct)}%` }} /></div>
      {note && <small>{note}</small>}
    </div>
  );
}

// แท็บ "การใช้ลาน": แท่งต่อลาน → กดลานดูแท่งต่อรอบและรายลูกค้า (จอง | จ่าย | ใช้จริง)
function UsagePanel({ usage, from, to, openLot, setOpenLot }) {
  const multiDay = from !== to;
  const periodLabel = `${thaiDate(from)}${multiDay ? ` – ${thaiDate(to)}` : ""}`;
  const lot = openLot ? usage.lots.find((item) => item.lot === openLot) : null;
  const t = usage.thresholds || { high: 80, medium: 50 };
  const legend = (
    <div className="fu-legend">
      <span><i className="fu-usage-fill fu-usage-high" /> {t.high}% ขึ้นไป</span>
      <span><i className="fu-usage-fill fu-usage-medium" /> {t.medium}–{t.high}%</span>
      <span><i className="fu-usage-fill fu-usage-low" /> ต่ำกว่า {t.medium}%</span>
    </div>
  );

  const skipped = usage.skippedDays || [];
  const skippedNote = skipped.length > 0 ? (
    <div className="alert alert-warning">
      ไม่แสดง {skipped.length} วัน ({skipped.map((date) => thaiDate(date)).join(", ")}) เพราะข้อมูลตั๋วจาก MIS เก็บย้อนหลังได้ไม่ถึงวันนั้น คำนวณสิทธิ์ไม่ได้
    </div>
  ) : null;

  if (!usage.summary) {
    return (
      <div className="card">
        <h2 className="fu-title">การใช้ลาน {periodLabel}</h2>
        {skippedNote}
        <p className="fu-empty">ยังไม่มีข้อมูลตามกติกาใหม่ในช่วงนี้ (ข้อมูลเริ่มตั้งแต่ {thaiDate(usage.startDate)} และต้องมีผลตรวจของจัดพื้นที่)</p>
      </div>
    );
  }

  if (lot) {
    return (
      <div className="card">
        <button type="button" className="fu-back" onClick={() => setOpenLot(null)}>← ทุกลาน</button>
        <h2 className="fu-title">{displayLotName(lot.lot)} · {periodLabel}</h2>
        <p className="fu-note">
          ใช้ {formatNumber(lot.used)} / {formatNumber(lot.capacity)} ตั๋ว · {lot.pct}%{multiDay ? ` · เฉลี่ย ${lot.avgPerRound} ต่อรอบ` : ""} · มีข้อมูล {lot.roundsWithData} จาก {lot.roundsTotal} รอบ
        </p>
        <h3 className="fu-sub">แต่ละรอบ</h3>
        {lot.rounds.map((round) => (
          <UsageBar key={round.startTime} label={`รอบ ${round.startTime}`} pct={round.pct} level={round.level} detail={`${formatNumber(round.used)} / ${formatNumber(round.capacity)}`} />
        ))}
        {legend}
        <h3 className="fu-sub">รายลูกค้า (จอง | จ่าย | ใช้จริง)</h3>
        {lot.customers.length === 0 ? <p className="fu-empty">ไม่มีข้อมูลลูกค้า</p> : (
          <div className="fu-table-wrap">
            <table className="fu-table">
              <thead><tr><th>ลูกค้า</th><th>จอง</th><th>จ่าย</th><th>ใช้จริง</th><th>หมายเหตุ</th></tr></thead>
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
        <p className="fu-note">จอง = จำนวนที่จองไว้ · จ่าย = ตั๋วที่ครอบคลุมก่อนรอบ · ใช้จริง = ผลตรวจหน้างาน (ไม่ได้ตรวจใช้ค่าเท่าที่จ่าย)</p>
        {(usage.archivedDays || []).length > 0 && (
          <p className="fu-note">รายลูกค้านับเฉพาะวันที่ยังมีข้อมูลตั๋วใน MIS · อีก {usage.archivedDays.length} วัน ({usage.archivedDays.map((date) => thaiDate(date)).join(", ")}) มีแค่ยอดรวมต่อลานต่อรอบจากที่เก็บไว้</p>
        )}
      </div>
    );
  }

  const busiest = usage.summary.busiestLot;
  const emptiest = usage.summary.emptiestLot;
  return (
    <div className="card">
      <h2 className="fu-title">การใช้ลาน {periodLabel}</h2>
      {skippedNote}
      <p className="fu-summary-sentence">
        {busiest === emptiest
          ? `${displayLotName(busiest)} ใช้งานมากที่สุด`
          : `${displayLotName(busiest)} ใช้งานมากที่สุด · ${displayLotName(emptiest)} ว่างที่สุด`} · รอบที่แน่นที่สุดคือ {usage.summary.busiestRound}
      </p>
      <h3 className="fu-sub">แต่ละลาน (กดเพื่อดูรายละเอียด)</h3>
      {usage.lots.map((item) => (
        <UsageBar
          key={item.lot}
          label={displayLotName(item.lot)}
          pct={item.pct}
          level={item.level}
          detail={`ใช้ ${formatNumber(item.used)} / ${formatNumber(item.capacity)} ตั๋ว`}
          note={item.hasData ? `${multiDay ? `เฉลี่ย ${item.avgPerRound} ต่อรอบ · ` : ""}มีข้อมูล ${item.roundsWithData} จาก ${item.roundsTotal} รอบ` : "ไม่มีผลตรวจในช่วงนี้"}
          onClick={item.hasData ? () => setOpenLot(item.lot) : undefined}
        />
      ))}
      {legend}
      <h3 className="fu-sub">แต่ละรอบ (ทุกลานรวมกัน)</h3>
      {usage.rounds.map((round) => (
        <UsageBar key={round.startTime} label={`รอบ ${round.startTime}`} pct={round.pct} level={round.level} detail={`${formatNumber(round.used)} / ${formatNumber(round.capacity)}`} />
      ))}
      <p className="fu-note">อัตราการใช้ = ใช้จริง ÷ ช่องทั้งหมดของลาน · รอบที่ไม่มีผลตรวจไม่นำมาคิด · มีข้อมูล {usage.coverage.withData} จาก {usage.coverage.total} รอบ{usage.ticketsStale ? " · ข้อมูลตั๋วอาจไม่ล่าสุด" : ""}</p>
    </div>
  );
}
