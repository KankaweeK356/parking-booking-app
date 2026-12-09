import { useEffect, useState } from "react";
import { formatBangkokTime, getPreviousOperationalBlock } from "../lib/operational-day";
import { formatFieldCustomerName } from "../lib/display";
import { bookingForBlock, getDashboardCellStatus } from "../lib/timeline-status";
import { buildStatusFilterOptions, hasEarlierUnchecked, hasLaterChecked } from "../lib/mobile-round-view";

const STATUS_LABELS = {
  booked: "จองแล้ว",
  vacant: "ว่าง",
  "ticket-check": "รอตรวจตั๋ว",
  "unpaid-booking": "ไม่ตีตั๋ว",
  expired: "หมดเวลาจอด",
  closed: "ปิดใช้งาน",
};

export default function MobileRoundSlotList({
  slots,
  bookings,
  unpaidBookings = [],
  underpaidCustomers = [],
  operationalDate,
  selectedLot,
  selectedRound,
  currentBlockStartTime,
  isLiveOperationalDate,
  inspectionClosed = false,
  closeLabel = "05:50",
  onInspectionSaved,
}) {
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [draftUsed, setDraftUsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState("");
  // ผลที่เพิ่งบันทึกจากเครื่องนี้ ใช้แสดง "ตรวจแล้ว" ทันทีระหว่างรอข้อมูลใหม่จาก server
  const [localChecks, setLocalChecks] = useState({});
  const [lastSaved, setLastSaved] = useState(null);
  const [tab, setTab] = useState("pending");
  const [statusFilter, setStatusFilter] = useState("all");

  function inspectionKey(item) {
    return `${operationalDate}::${item.docId || item.customer}::${item.lot}::${item.startTime}`;
  }

  const roundCustomers = (underpaidCustomers || [])
    .filter((item) => item.lot === selectedLot && item.startTime === selectedRound)
    .map((item) => {
      const local = localChecks[inspectionKey(item)];
      if (!local || String(item.checkedAt || "") >= local.checkedAt) return item;
      return { ...item, hasOverride: true, roundActualUsed: local.used, checkedAt: local.checkedAt };
    });
  const pendingCustomers = roundCustomers.filter((item) => !item.hasOverride);
  const checkedCustomers = roundCustomers.filter((item) => item.hasOverride);

  // เปลี่ยนลาน/รอบ: เริ่มที่แท็บรอตรวจถ้ามีค้าง ไม่งั้นไปแท็บตรวจแล้ว และล้างตัวกรองสถานะ
  const pendingCountNow = pendingCustomers.length;
  useEffect(() => {
    setTab(pendingCountNow > 0 ? "pending" : "checked");
    setStatusFilter("all");
    setLastSaved(null);
  }, [selectedLot, selectedRound]);

  const activeTab = tab === "pending" && pendingCustomers.length === 0 && checkedCustomers.length > 0 ? "checked" : tab;
  const visibleCustomers = activeTab === "pending" ? pendingCustomers : checkedCustomers;
  const showEarlierHint = activeTab === "pending" && pendingCustomers.some((item) => hasEarlierUnchecked(underpaidCustomers, item));
  const savedNotice =
    lastSaved && roundCustomers.some((item) => inspectionKey(item) === lastSaved.key)
      ? `✓ บันทึก ${lastSaved.name} แล้ว`
      : "";

  function openModal(item) {
    setEditingCustomer(item);
    setDraftUsed(Number(item.roundActualUsed) || 0);
    setModalError("");
  }

  function checkedDetail(item) {
    const time = formatBangkokTime(item.checkedAt);
    return `ใช้จริง ${item.roundActualUsed}/${item.roundContracted}${time ? ` · ${time} น.` : ""}`;
  }

  function renderCustomerItem(item) {
    const checked = item.hasOverride;
    return (
      <div
        key={inspectionKey(item)}
        className={`inspection-picker-item${checked ? " is-checked" : ""}`}
        onClick={inspectionClosed ? undefined : () => openModal(item)}
        role={inspectionClosed ? undefined : "button"}
        tabIndex={inspectionClosed ? undefined : 0}
      >
        <div className="inspection-picker-info">
          <strong>{checked ? "✓ " : ""}{formatFieldCustomerName(item.customer)}</strong>
          <small>
            {checked
              ? checkedDetail(item)
              : `ตั๋วทั้งวัน ${item.dailyPaid}/${item.dailyContracted} · รอบนี้ ${item.roundActualUsed}/${item.roundContracted}`}
          </small>
        </div>
        {!inspectionClosed && (
          <button
            type="button"
            className="btn-underpaid-edit"
            onClick={(event) => {
              event.stopPropagation();
              openModal(item);
            }}
          >
            {checked ? "แก้" : "ตรวจ"}
          </button>
        )}
      </div>
    );
  }

  function closeModal() {
    if (saving) return;
    setEditingCustomer(null);
    setModalError("");
  }

  async function saveInspection() {
    if (!editingCustomer || saving) return;
    setSaving(true);
    setModalError("");
    try {
      const response = await fetch("/api/inspection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operationalDate,
          docId: editingCustomer.docId,
          customer: editingCustomer.customer,
          lot: editingCustomer.lot,
          startTime: editingCustomer.startTime,
          contractedSlots: editingCustomer.roundContracted,
          actualUsedSlots: draftUsed,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "บันทึกไม่สำเร็จ");
      const key = inspectionKey(editingCustomer);
      setLocalChecks((current) => ({ ...current, [key]: { used: draftUsed, checkedAt: new Date().toISOString() } }));
      setLastSaved({ key, name: formatFieldCustomerName(editingCustomer.customer) });
      setEditingCustomer(null);
      if (onInspectionSaved) await onInspectionSaved();
    } catch (err) {
      setModalError(err.message || "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  const cards = (slots || []).map((slot) => {
    const status = getDashboardCellStatus({
      slot,
      bookings,
      unpaidBookings,
      blockStartTime: selectedRound,
      currentBlockStartTime,
      isLiveOperationalDate,
    });
    return { slot, status };
  });
  const filterOptions = buildStatusFilterOptions(cards.map((card) => card.status));
  const effectiveFilter = filterOptions.some((option) => option.key === statusFilter) ? statusFilter : "all";
  const visibleCards = effectiveFilter === "all" ? cards : cards.filter((card) => card.status === effectiveFilter);
  const editingLaterChecked = editingCustomer ? hasLaterChecked(underpaidCustomers, editingCustomer) : false;

  return (
    <section className="card mobile-round-slots">
      <h2>รอบ {selectedRound}</h2>

      {inspectionClosed && (
        <div className="mf-closed" role="status">
          ปิดบันทึกผลตรวจแล้ว (เส้นตาย {closeLabel} น.) ดูข้อมูลได้อย่างเดียว
        </div>
      )}

      {roundCustomers.length > 0 ? (
        <div className="mf-customers">
          <div className="mf-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "pending"}
              className={`mf-tab${activeTab === "pending" ? " is-active" : ""}`}
              onClick={() => setTab("pending")}
            >
              รอตรวจ {pendingCustomers.length}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "checked"}
              className={`mf-tab${activeTab === "checked" ? " is-active" : ""}`}
              onClick={() => setTab("checked")}
            >
              ตรวจแล้ว {checkedCustomers.length}
            </button>
          </div>
          {savedNotice && <div className="inspection-saved-note" role="status">{savedNotice}</div>}
          {showEarlierHint && <p className="mf-hint">รอบก่อนหน้ายังไม่ได้ตรวจ สถานะรอบนี้อาจเปลี่ยน</p>}
          <div className="mf-list">
            {visibleCustomers.length === 0 ? (
              <p className="mf-empty">{activeTab === "pending" ? "ไม่มีรายการรอตรวจ" : "ยังไม่มีรายการที่ตรวจแล้ว"}</p>
            ) : (
              visibleCustomers.map(renderCustomerItem)
            )}
          </div>
        </div>
      ) : (
        <p className="mf-empty">รอบนี้ไม่มีลูกค้าที่ต้องตรวจ</p>
      )}

      {filterOptions.length > 1 && (
        <div className="mf-chips" role="group" aria-label="กรองสถานะช่อง">
          {filterOptions.map((option) => (
            <button
              key={option.key}
              type="button"
              className={`mf-chip${effectiveFilter === option.key ? " is-active" : ""}`}
              onClick={() => setStatusFilter(option.key)}
            >
              {option.label} {option.count}
            </button>
          ))}
        </div>
      )}

      <div className="mobile-slot-grid">
        {visibleCards.map(({ slot, status }) => {
          const booking = bookingForBlock(bookings, slot.code, selectedRound);
          const unpaidBooking =
            status === "unpaid-booking"
              ? bookingForBlock(unpaidBookings, slot.code, selectedRound)
              : null;
          const fieldName = booking
            ? formatFieldCustomerName(booking.customer)
            : unpaidBooking
              ? formatFieldCustomerName(unpaidBooking.customer)
              : "";
          const savedAt = status === "ticket-check" ? formatBangkokTime(booking?.createdAt) : "";

          // สำหรับช่องหมดเวลาจอด (สีเหลือง): ดึงข้อมูลการจองของรอบก่อนหน้า
          const previousRound = status === "expired" ? getPreviousOperationalBlock(selectedRound) : null;
          const previousBooking = previousRound ? bookingForBlock(bookings, slot.code, previousRound.startTime) : null;
          const prevCustomer = previousBooking ? formatFieldCustomerName(previousBooking.customer) : "";

          let mainLabel = STATUS_LABELS[status];
          if (status === "booked" || status === "ticket-check" || status === "unpaid-booking") {
            mainLabel = fieldName || STATUS_LABELS[status];
          } else if (status === "expired") {
            mainLabel = prevCustomer || STATUS_LABELS[status];
          }

          const detail =
            status === "ticket-check"
              ? `รอตรวจตั๋ว${savedAt ? ` (${savedAt})` : ""}`
              : status === "unpaid-booking"
                ? "จองไว้แต่ไม่ตีตั๋ว"
                : status === "expired" && prevCustomer
                  ? "หมดเวลาจอด"
                  : "";

          const titleText =
            status === "expired" && previousBooking
              ? `${formatFieldCustomerName(previousBooking.customer)} — หมดเวลาจอด`
              : status === "unpaid-booking" && unpaidBooking
                ? `${formatFieldCustomerName(unpaidBooking.customer)} — จองไว้แต่ไม่ตีตั๋ว`
                : booking?.customer
                  ? formatFieldCustomerName(booking.customer)
                  : "";

          return (
            <div key={slot.code} className={`mobile-slot-card mobile-slot-${status}`} title={titleText}>
              <div className="mobile-slot-card-top">
                <strong>ช่อง {slot.number || "-"}</strong>
                {status === "unpaid-booking" && <span className="mobile-slot-badge-unpaid">ไม่ตีตั๋ว</span>}
              </div>
              <span className="mobile-slot-label">{mainLabel}</span>
              {detail && <small>{detail}</small>}
            </div>
          );
        })}
      </div>

      {editingCustomer && (
        <div className="inspection-modal-backdrop" onClick={closeModal}>
          <div className="inspection-modal" onClick={(event) => event.stopPropagation()}>
            <div className="inspection-modal-header">
              <strong>{formatFieldCustomerName(editingCustomer.customer)}</strong>
              <span>(ตั๋ว {editingCustomer.dailyPaid}/{editingCustomer.dailyContracted})</span>
            </div>
            <div className="inspection-modal-body">
              <div className="inspection-stepper-label">ใช้จริงรอบนี้</div>
              <div className="inspection-stepper-controls">
                <button
                  type="button"
                  className="btn-stepper"
                  disabled={saving || draftUsed <= 0}
                  onClick={() => setDraftUsed((val) => Math.max(0, val - 1))}
                >
                  ➖
                </button>
                <div className="inspection-stepper-value">
                  {draftUsed} <span className="inspection-stepper-max">/ {editingCustomer.roundContracted}</span>
                </div>
                <button
                  type="button"
                  className="btn-stepper"
                  disabled={saving || draftUsed >= editingCustomer.roundContracted}
                  onClick={() =>
                    setDraftUsed((val) => Math.min(editingCustomer.roundContracted, val + 1))
                  }
                >
                  ➕
                </button>
              </div>
              {draftUsed >= editingCustomer.roundContracted && (
                <p className="inspection-limit-note">
                  ครบจำนวนที่จองไว้แล้ว หากต้องการช่องเพิ่ม กรุณาติดต่อ &ldquo;บริการลูกค้า&rdquo;
                </p>
              )}
              {editingLaterChecked && (
                <p className="inspection-limit-note">
                  ลูกค้ารายนี้มีรอบถัดไปที่บันทึกไว้แล้ว การแก้รอบนี้อาจทำให้สถานะของรอบถัดไปเปลี่ยน
                </p>
              )}
              {modalError && <div className="alert alert-error">{modalError}</div>}
            </div>
            <div className="inspection-modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                onClick={closeModal}
              >
                ยกเลิก
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving}
                onClick={saveInspection}
              >
                {saving ? "กำลังบันทึก..." : "บันทึกผลตรวจ"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
