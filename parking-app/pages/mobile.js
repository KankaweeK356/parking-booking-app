import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import MobileRoundSlotList from "../components/MobileRoundSlotList";
import FieldRoundInspection from "../components/FieldRoundInspection";
import { getBangkokCalendarDateIso, getCurrentOperationalDateIso, formatBangkokTime } from "../lib/operational-day";
import { displayLotName } from "../lib/display";
import { getDashboardStatusCounts } from "../lib/timeline-status";
import { buildRoundOptions, getReachedRounds, isSnapshotStale, pickRound } from "../lib/mobile-round-view";

function today() { return getCurrentOperationalDateIso(); }

function readStored(key) {
  try { return window.sessionStorage.getItem(key) || ""; } catch { return ""; }
}
function writeStored(key, value) {
  try { window.sessionStorage.setItem(key, value); } catch { /* ไม่มี storage ก็ใช้งานต่อได้ */ }
}

export default function MobileView() {
  const [selectedDate, setSelectedDate] = useState(today());
  const [data, setData] = useState({
    slots: [],
    bookings: [],
    unpaidBookings: [],
    underpaidCustomers: [],
    verticalAllocationActive: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedLot, setSelectedLot] = useState("");
  const [storedRound, setStoredRound] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [retryingPayment, setRetryingPayment] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [refreshCooldown, setRefreshCooldown] = useState(0);
  const [canRetryPayment, setCanRetryPayment] = useState(false);
  const [user, setUser] = useState(null);

  useEffect(() => {
    fetch("/api/auth/me").then((response) => response.ok ? response.json() : null).then((result) => {
      setUser(result?.user || null);
      setCanRetryPayment(["Admin", "Field"].includes(result?.user?.role));
    });
  }, []);

  // จำลาน/รอบที่เลือกไว้ของวันนี้ (เปิดหน้าใหม่หรือรีเฟรชแล้วไม่เด้งกลับ)
  useEffect(() => {
    setStoredRound(readStored(`mobile_round_${selectedDate}`));
  }, [selectedDate]);

  // ตรวจสอบและนับถอยหลัง Cooldown 2 นาที (ซิงค์ทั้งจาก server และ localStorage)
  useEffect(() => {
    function checkCooldown() {
      const storedUntil = Number(localStorage.getItem("payment_cooldown_until") || 0);
      const serverAttemptTime = Date.parse(data.paymentUpdate?.refresh?.attemptedAt || 0);
      const serverUntil = data.paymentUpdate?.refresh?.status === "READY" ? serverAttemptTime + 120 * 1000 : 0;
      const effectiveUntil = Math.max(storedUntil, serverUntil);
      const remaining = Math.ceil((effectiveUntil - Date.now()) / 1000);
      if (remaining > 0) {
        setCooldownSeconds(remaining);
      } else {
        setCooldownSeconds(0);
        localStorage.removeItem("payment_cooldown_until");
      }
    }
    checkCooldown();
    const interval = window.setInterval(checkCooldown, 1000);
    return () => window.clearInterval(interval);
  }, [data.paymentUpdate]);

  // นับถอยหลัง Cooldown 30 วินาที สำหรับปุ่ม [↻ อัปเดตสถานะล่าสุด]
  useEffect(() => {
    function checkRefreshCooldown() {
      const stored = Number(localStorage.getItem("mobile_refresh_cooldown_until") || 0);
      const remaining = Math.ceil((stored - Date.now()) / 1000);
      if (remaining > 0) {
        setRefreshCooldown(remaining);
      } else {
        setRefreshCooldown(0);
        localStorage.removeItem("mobile_refresh_cooldown_until");
      }
    }
    checkRefreshCooldown();
    const interval = window.setInterval(checkRefreshCooldown, 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    loadData(selectedDate);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      setNow(new Date());
      const currentDate = today();
      if (currentDate !== selectedDate) setSelectedDate(currentDate);
      else loadData(selectedDate, { silent: true });
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [selectedDate]);

  async function handleManualRefresh() {
    if (loading || refreshing || refreshCooldown > 0) return;
    const until = Date.now() + 30 * 1000;
    localStorage.setItem("mobile_refresh_cooldown_until", String(until));
    setRefreshCooldown(30);
    await loadData(selectedDate, { force: true });
  }

  async function loadData(date, { silent = false, force = false } = {}) {
    if (!silent && !force) { setLoading(true); setError(""); }
    if (force) { setRefreshing(true); setError(""); }
    try {
      const url = `/api/dashboard?date=${encodeURIComponent(date)}${force ? "&force=true" : ""}`;
      const response = await fetch(url);
      const raw = await response.text();
      let result;
      try { result = JSON.parse(raw); } catch { throw new Error("โหลดข้อมูลไม่สำเร็จ กรุณารอสักครู่"); }
      if (!response.ok) throw new Error(result.error || "โหลดข้อมูลไม่สำเร็จ");
      setData(result);
      setNow(new Date());
      const availableLots = Array.from(new Set((result.slots || []).map((slot) => slot.lot).filter(Boolean))).sort();
      const rememberedLot = readStored("mobile_lot");
      setSelectedLot((current) => {
        if (availableLots.includes(current)) return current;
        if (availableLots.includes(rememberedLot)) return rememberedLot;
        return availableLots[0] || "";
      });
    } catch (err) { if (!silent || force) setError(err.message); } finally { if (!silent && !force) setLoading(false); if (force) setRefreshing(false); }
  }

  async function retryPaymentSnapshot() {
    if (cooldownSeconds > 0) return;
    setRetryingPayment(true);
    setError("");
    try {
      const response = await fetch(`/api/payment-snapshot?date=${encodeURIComponent(data.paymentUpdate?.date || getBangkokCalendarDateIso())}`, { method: "POST" });
      const raw = await response.text();
      let result;
      try { result = JSON.parse(raw); } catch { throw new Error("อัปเดตข้อมูลใหม่ไม่สำเร็จ กรุณารอสักครู่"); }
      if (!response.ok) {
        if (response.status === 429 && result.remainingSeconds) {
          const until = Date.now() + result.remainingSeconds * 1000;
          localStorage.setItem("payment_cooldown_until", String(until));
          setCooldownSeconds(result.remainingSeconds);
        }
        throw new Error(result.error || "อัปเดตข้อมูลใหม่ไม่สำเร็จ");
      }
      const until = Date.now() + 120 * 1000;
      localStorage.setItem("payment_cooldown_until", String(until));
      setCooldownSeconds(120);
      await loadData(selectedDate, { force: true });
    } catch (err) { setError(err.message); } finally { setRetryingPayment(false); }
  }

  function chooseLot(lot) {
    setSelectedLot(lot);
    writeStored("mobile_lot", lot);
  }

  function chooseRound(startTime) {
    setStoredRound(startTime);
    writeStored(`mobile_round_${selectedDate}`, startTime);
  }

  const lots = useMemo(() => Array.from(new Set((data.slots || []).map((slot) => slot.lot).filter(Boolean))).sort(), [data.slots]);
  const slotsInLot = useMemo(() => (data.slots || []).filter((slot) => slot.lot === selectedLot), [data.slots, selectedLot]);
  const paidBookingsInLot = useMemo(() => (data.bookings || []).filter((booking) => booking.lot === selectedLot), [data.bookings, selectedLot]);
  const unpaidBookingsInLot = useMemo(
    () => (data.verticalAllocationActive ? (data.unpaidBookings || []).filter((booking) => booking.lot === selectedLot) : []),
    [data.unpaidBookings, data.verticalAllocationActive, selectedLot]
  );
  const underpaidCustomers = useMemo(
    () => (data.verticalAllocationActive ? data.underpaidCustomers || [] : []),
    [data.verticalAllocationActive, data.underpaidCustomers]
  );

  const currentStartTime = data.currentBlock?.startTime || "07:00";
  const reachedRounds = useMemo(() => getReachedRounds(selectedDate, now), [selectedDate, now]);
  const roundOptions = useMemo(
    () => buildRoundOptions({ underpaidCustomers, lot: selectedLot, reachedRounds, currentStartTime }),
    [underpaidCustomers, selectedLot, reachedRounds, currentStartTime]
  );
  const selectedRound = pickRound({ stored: storedRound, reachedRounds, currentStartTime });
  const isCurrentRound = selectedRound === currentStartTime;

  // สถานะช่อง "รอตรวจตั๋ว" ฯลฯ ใช้ได้เฉพาะรอบปัจจุบัน — รอบย้อนหลังแสดงตามข้อมูลที่บันทึกไว้
  const stats = useMemo(
    () =>
      getDashboardStatusCounts({
        slots: slotsInLot,
        bookings: paidBookingsInLot,
        unpaidBookings: unpaidBookingsInLot,
        currentBlockStartTime: data.currentBlock?.startTime,
        isLiveOperationalDate: data.isLiveOperationalDate,
      }),
    [slotsInLot, paidBookingsInLot, unpaidBookingsInLot, data.currentBlock, data.isLiveOperationalDate]
  );

  const paymentUpdate = data.paymentUpdate;
  const paymentDateLabel = paymentUpdate?.date ? new Intl.DateTimeFormat("th-TH-u-ca-gregory", { timeZone: "Asia/Bangkok", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${paymentUpdate.date}T00:00:00Z`)) : "";
  const snapshotTime = formatBangkokTime(data.paymentSnapshotUpdatedAt);
  const inspectionClosed = Boolean(data.inspection?.closed);
  const closeLabel = data.inspection?.cutoffLabel || "05:50";
  const stale = !inspectionClosed && isSnapshotStale({
    snapshotUpdatedAt: data.paymentSnapshotUpdatedAt,
    latestPreviousDayInspectionAt: data.latestPreviousDayInspectionAt,
  });
  const attentionCount = isCurrentRound ? stats["ticket-check"] + stats.expired + (stats["unpaid-booking"] || 0) : 0;
  const isRoundModel = data.paymentModel === "round";

  function renderRetryButton() {
    return (
      <button type="button" className="btn btn-secondary refresh-button" disabled={retryingPayment || cooldownSeconds > 0} onClick={retryPaymentSnapshot}>
        {retryingPayment ? "กำลังอัปเดตข้อมูล..." : cooldownSeconds > 0 ? `ข้อมูลล่าสุดแล้ว (รอ ${Math.floor(cooldownSeconds / 60)}:${String(cooldownSeconds % 60).padStart(2, "0")})` : "อัปเดตข้อมูลใหม่"}
      </button>
    );
  }

  return (
    <div>
      <div className="top-bar"><div className="inner"><h1>📱 ตรวจเช็กหน้างาน</h1><Link href="/" className="back">หน้าหลัก</Link></div></div>
      <div className="page timeline-page mobile-timeline-page">
        {error && <div className="alert alert-error">{error}</div>}
        <div className="card timeline-controls mobile-timeline-controls">
          <div className="mf-selectors">
            <div>
              <label htmlFor="mf-lot">ลาน</label>
              <select id="mf-lot" className="mf-select" value={selectedLot} onChange={(event) => chooseLot(event.target.value)}>
                {lots.map((lot) => <option key={lot} value={lot}>{displayLotName(lot)}</option>)}
              </select>
            </div>
            {!isRoundModel && (
              <div>
                <label htmlFor="mf-round">รอบ</label>
                <select id="mf-round" className="mf-select" value={selectedRound} onChange={(event) => chooseRound(event.target.value)}>
                  {roundOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>
            )}
          </div>
          <div className="mf-meta">
            <span>วันที่เข้าจอด {selectedDate} · 07:00–07:00</span>
            <span>{snapshotTime ? `${isRoundModel ? "คำนวณจากตั๋วล่าสุด" : "สิทธิ์ตั๋วอัปเดต"} ${snapshotTime} น.` : "สิทธิ์ตั๋วยังไม่อัปเดต"}</span>
          </div>
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn btn-secondary refresh-button"
              disabled={loading || refreshing || refreshCooldown > 0}
              onClick={handleManualRefresh}
            >
              {refreshing ? "กำลังอัปเดต..." : refreshCooldown > 0 ? `ข้อมูลล่าสุดแล้ว (รอ ${refreshCooldown} วิ)` : "↻ อัปเดตสถานะล่าสุด"}
            </button>
          </div>
        </div>
        {loading ? <div className="card"><p className="subtitle">กำลังโหลดสถานะช่องจอด...</p></div> : (
          <>
            {paymentUpdate?.status !== "READY" && (
              <div className="alert alert-warning">
                ข้อมูลสำหรับวันที่ {paymentDateLabel} ยังไม่พร้อม<br />
                โปรดรอ{canRetryPayment ? <>หรือกด {renderRetryButton()}</> : "ระบบกำลังอัปเดตข้อมูลอัตโนมัติ"}
              </div>
            )}
            {paymentUpdate?.status === "READY" && stale && (
              <div className="alert alert-warning">
                มีการบันทึกผลตรวจของเมื่อวานหลังจากคำนวณสิทธิ์ตั๋วล่าสุด<br />
                {canRetryPayment ? <>กดเพื่อคำนวณสิทธิ์ตั๋วใหม่ {renderRetryButton()}</> : "ระบบจะอัปเดตข้อมูลให้อัตโนมัติ"}
              </div>
            )}
            {data.paymentStatus === "UPDATING" ? (
              <div className="card"><p className="subtitle">กำลังเตรียมข้อมูลสถานะช่องจอด กรุณารอสักครู่</p></div>
            ) : isRoundModel ? (
              <FieldRoundInspection data={data} selectedLot={selectedLot} user={user} onChanged={() => loadData(selectedDate, { force: true })} />
            ) : (
              <>
                {isCurrentRound && <p className="mobile-attention-count">ต้องตรวจ {attentionCount} ช่อง</p>}
                {!isCurrentRound && <p className="mobile-attention-count">กำลังดูรอบ {selectedRound} (ไม่ใช่รอบปัจจุบัน)</p>}
                <MobileRoundSlotList
                  slots={slotsInLot}
                  bookings={paidBookingsInLot}
                  unpaidBookings={unpaidBookingsInLot}
                  underpaidCustomers={underpaidCustomers}
                  operationalDate={selectedDate}
                  selectedLot={selectedLot}
                  selectedRound={selectedRound}
                  currentBlockStartTime={data.currentBlock?.startTime}
                  isLiveOperationalDate={data.isLiveOperationalDate}
                  inspectionClosed={inspectionClosed}
                  closeLabel={closeLabel}
                  onInspectionSaved={() => loadData(selectedDate, { force: true })}
                />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
