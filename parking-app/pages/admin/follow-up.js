import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CustomerPanel, StaffPanel, thaiDate, UsagePanel } from "../../components/FollowUpPanels";
import { TicketReport } from "../../components/TicketReport";
import { addDaysToIso, getCurrentOperationalDateIso } from "../../lib/operational-day";
import { FOLLOW_UP_MAX_DAYS, FOLLOW_UP_MIN_DATE } from "../../lib/follow-up";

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
  const [showChecks, setShowChecks] = useState(false);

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
          <>
            {!openLot && usage.report && <TicketReport report={usage.report} from={from} to={to} />}
            {!openLot && (
              <button type="button" className="btn btn-secondary fu-more" aria-expanded={showChecks} onClick={() => setShowChecks(!showChecks)}>{showChecks ? "▾ ซ่อนผลตรวจรถ" : "▸ ดูผลตรวจรถ (จอดจริง)"}</button>
            )}
            {(showChecks || openLot) && <UsagePanel usage={usage} from={from} to={to} openLot={openLot} setOpenLot={setOpenLot} />}
          </>
        )}

        {tab !== "usage" && error && <div className="alert alert-error">{error}</div>}
        {tab !== "usage" && loading && <div className="card"><p className="subtitle">กำลังโหลดข้อมูล...</p></div>}

        {!loading && data && tab === "customers" && (
          <CustomerPanel customers={data.customers} tickets={data.tickets} from={data.range.from} to={data.range.to} startDate={data.startDate} missingDays={data.missingDays} recordedDays={data.recordedDays} oldLogicDays={data.oldLogicDays} openCustomer={openCustomer} setOpenCustomer={setOpenCustomer} />
        )}

        {!loading && data && tab === "staff" && (
          <StaffPanel staff={data.staff} from={data.range.from} to={data.range.to} startDate={data.startDate} openPerson={openPerson} setOpenPerson={setOpenPerson} />
        )}
      </div>
    </div>
  );
}
