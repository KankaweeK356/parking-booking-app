import { useEffect, useMemo, useState } from "react";
import { formatBangkokTime, getPreviousOperationalBlock } from "../lib/operational-day";
import { formatFieldCustomerName } from "../lib/display";
import { bookingForBlock, getDashboardCellStatus } from "../lib/timeline-status";
import { buildStatusFilterOptions } from "../lib/mobile-round-view";
import {
  buildFieldRows,
  buildUnbookedRows,
  canAddExtra,
  cancellableExtras,
  freeSlotsForLot,
  groupForSlot,
  inspectionResult,
  inspectionTag,
  splitRowsForTab,
} from "../lib/field-round-view";

const STATUS_LABELS = {
  booked: "จองแล้ว",
  vacant: "ว่าง",
  "ticket-check": "รอตรวจตั๋ว",
  "unpaid-booking": "ไม่ตีตั๋ว",
  expired: "หมดเวลาจอด",
  closed: "ปิดใช้งาน",
};
const CANCEL_REASONS = ["กดผิด", "ลูกค้าย้ายรถออก", "อื่นๆ"];

async function postJson(url, body) {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "ทำรายการไม่สำเร็จ");
  return result;
}

// หน้าตรวจหน้างานตามกติกา "จ่ายก่อนรอบ": เห็นเฉพาะรอบปัจจุบัน ตรวจได้ 2 ครั้งต่อรอบ ไม่มีย้อนหลัง
export default function FieldRoundInspection({ data, selectedLot, user, onChanged }) {
  const roundPayment = data.roundPayment || { groups: [], extras: [], inspections: [] };
  const startTime = data.currentBlock?.startTime || "07:00";
  const operationalDate = data.date;
  const closed = Boolean(data.inspection?.closed);

  const [tab, setTab] = useState(1);
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState(null); // แถวที่เปิดป๊อปอัพ "ใช้จริงรอบนี้"
  const [draftUsed, setDraftUsed] = useState(0);
  const [picker, setPicker] = useState(null); // แถวที่กำลังเลือกช่องเพิ่ม
  const [pickerLot, setPickerLot] = useState(selectedLot);
  const [pickedSlot, setPickedSlot] = useState("");
  const [resolvedUnbooked, setResolvedUnbooked] = useState(() => new Set());
  const [cancelFor, setCancelFor] = useState(null); // ช่องเพิ่มที่กำลังยกเลิก
  const [cancelReason, setCancelReason] = useState("");
  const [cancelNote, setCancelNote] = useState("");
  const [busyKey, setBusyKey] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  useEffect(() => { setStatusFilter("all"); setNotice(""); setPickerLot(selectedLot); }, [selectedLot, startTime]);
  useEffect(() => { setResolvedUnbooked(new Set()); }, [roundPayment.unbooked]);

  const rows = useMemo(
    () => buildFieldRows({ groups: roundPayment.groups, inspections: roundPayment.inspections, lot: selectedLot, startTime }),
    [roundPayment, selectedLot, startTime]
  );
  const unbookedRows = useMemo(
    () => buildUnbookedRows(roundPayment.unbooked).filter((item) => !resolvedUnbooked.has(item.key)),
    [roundPayment.unbooked, resolvedUnbooked]
  );
  const availableLots = useMemo(
    () => Array.from(new Set((data.slots || []).map((slot) => slot.lot).filter(Boolean))),
    [data.slots]
  );
  const { pending, done } = splitRowsForTab(rows, tab);
  const tabCounts = { 1: splitRowsForTab(rows, 1).pending.length, 2: splitRowsForTab(rows, 2).pending.length };

  const slotsInLot = (data.slots || []).filter((slot) => slot.lot === selectedLot);
  const paidInLot = (data.bookings || []).filter((booking) => booking.lot === selectedLot);
  const unpaidInLot = (data.unpaidBookings || []).filter((booking) => booking.lot === selectedLot);
  const activePickerLot = picker?.isUnbooked ? pickerLot : (picker?.lot || selectedLot);
  const freeSlots = picker ? freeSlotsForLot({ slots: data.slots || [], bookings: data.bookings || [], lot: activePickerLot, startTime }) : [];
  const roundEndLabel = (() => {
    const [h] = startTime.split(":").map(Number);
    return `${String((h + 4) % 24).padStart(2, "0")}:00`;
  })();

  async function saveInspection(row, used) {
    const key = `save::${row.key}`;
    if (busyKey) return;
    setBusyKey(key);
    setError("");
    try {
      await postJson("/api/inspection", {
        operationalDate,
        docId: row.docId,
        customer: row.customer,
        lot: row.lot,
        startTime: row.startTime,
        contractedSlots: row.contracted,
        actualUsedSlots: used,
        paidSlots: row.paid,
      });
      setNotice(`✓ บันทึก ${formatFieldCustomerName(row.customer)} แล้ว`);
      setEditing(null);
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err.message || "บันทึกไม่สำเร็จ");
    } finally {
      setBusyKey("");
    }
  }

  async function addExtraSlot() {
    if (!picker || !pickedSlot || busyKey) return;
    setBusyKey("add");
    setError("");
    try {
      const targetLot = picker.isUnbooked ? pickerLot : picker.lot;
      // บันทึกผลตรวจเต็มจำนวนจองก่อน แล้วค่อยเพิ่มช่อง (เฉพาะลูกค้าที่มีการจอง)
      if (!picker.isUnbooked && !(picker.inspectionCount > 0 && picker.actualUsed >= picker.contracted)) {
        await postJson("/api/inspection", {
          operationalDate, docId: picker.docId, customer: picker.customer, lot: picker.lot, startTime: picker.startTime,
          contractedSlots: picker.contracted, actualUsedSlots: picker.contracted, paidSlots: picker.paid,
        });
      }
      await postJson("/api/inspection-extra", { action: "add", customer: picker.customer || picker.docId, lot: targetLot, slot: pickedSlot });
      if (picker.isUnbooked && (Number(picker.tickets) || 0) <= 1) {
        setResolvedUnbooked((prev) => new Set(prev).add(picker.key));
      }
      setNotice(`✓ เพิ่มช่องจอดให้ ${formatFieldCustomerName(picker.customer || picker.docId)} แล้ว`);
      setPicker(null);
      setEditing(null);
      setPickedSlot("");
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err.message || "เพิ่มช่องไม่สำเร็จ");
      if (onChanged) await onChanged();
    } finally {
      setBusyKey("");
    }
  }

  async function cancelExtraSlot() {
    if (!cancelFor || !cancelReason || busyKey) return;
    setBusyKey("cancel");
    setError("");
    try {
      await postJson("/api/inspection-extra", { action: "cancel", rowNumber: cancelFor.rowNumber, reason: cancelReason, note: cancelNote });
      setNotice("✓ ยกเลิกช่องที่เพิ่มแล้ว");
      setCancelFor(null);
      setCancelReason("");
      setCancelNote("");
      setEditing(null);
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err.message || "ยกเลิกไม่สำเร็จ");
    } finally {
      setBusyKey("");
    }
  }

  function openEditor(row) {
    setEditing(row);
    setDraftUsed(row.inspectionCount > 0 ? row.actualUsed : row.paid);
    setError("");
  }

  function renderTags(row) {
    return (
      <span className="fr-tags">
        {row.inspectionCount > 0 && <span className="fr-tag fr-tag-done">{inspectionTag(row.inspectionCount)}</span>}
        {row.carryTag && <span className="fr-tag fr-tag-carry">{row.carryTag}</span>}
        {row.extraSlots > 0 && <span className="fr-tag fr-tag-extra">เพิ่มช่อง {row.extraSlots}</span>}
      </span>
    );
  }

  function renderRow(row, isDone) {
    const first = tab === 2 ? inspectionResult(row, 1) : null;
    const latestTime = formatBangkokTime(row.history[row.history.length - 1]?.checkedAt);
    const busy = Boolean(busyKey);
    return (
      <div key={row.key} className={`fr-row${row.rowType === 2 ? " fr-row-attn" : ""}${isDone ? " is-done" : ""}`}>
        <div className="fr-row-main">
          <strong>
            {formatFieldCustomerName(row.customer)}
            {row.excessTag && <span className="fr-tag fr-tag-extra" style={{ marginLeft: 6 }}>{row.excessTag}</span>}
          </strong>
          <small>
            จอง {row.contracted} · จ่าย {row.paid}
            {isDone ? ` · ใช้จริง ${row.actualUsed}${latestTime ? ` (${latestTime} น.)` : ""}` : ""}
          </small>
          {first && <small className="fr-first">ครั้งที่ 1: ใช้ {first.used}/{row.contracted}</small>}
          {renderTags(row)}
        </div>
        {!closed && (
          <div className="fr-row-actions">
            {row.rowType === 1 && !isDone ? (
              <>
                <button type="button" className="fr-btn fr-btn-ok" disabled={busy} onClick={() => saveInspection(row, row.contracted)}>จำนวนถูกต้อง</button>
                <button type="button" className="fr-btn" disabled={busy} onClick={() => openEditor(row)}>แก้จำนวน</button>
              </>
            ) : (
              <button type="button" className={`fr-btn${row.rowType === 2 && !isDone ? " fr-btn-warn" : ""}`} disabled={busy} onClick={() => openEditor(row)}>
                {isDone ? "แก้" : "ตรวจ"}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const cards = slotsInLot.map((slot) => {
    const status = getDashboardCellStatus({
      slot, bookings: paidInLot, unpaidBookings: unpaidInLot, blockStartTime: startTime, currentBlockStartTime: startTime, isLiveOperationalDate: true,
    });
    return { slot, status };
  });
  const filterOptions = buildStatusFilterOptions(cards.map((card) => card.status));
  const effectiveFilter = filterOptions.some((option) => option.key === statusFilter) ? statusFilter : "all";
  const visibleCards = effectiveFilter === "all" ? cards : cards.filter((card) => card.status === effectiveFilter);
  const editingExtras = editing ? cancellableExtras({ extras: roundPayment.extras, row: editing, startTime, employeeId: user?.employeeId, role: user?.role }) : [];

  return (
    <section className="card mobile-round-slots">
      <h2>รอบ {startTime}–{roundEndLabel} (ตอนนี้)</h2>
      {closed && <div className="mf-closed" role="status">ปิดบันทึกผลตรวจแล้ว (เส้นตาย {data.inspection?.cutoffLabel || "05:50"} น.) ดูข้อมูลได้อย่างเดียว</div>}
      {roundPayment.ticketsStale && (
        <div className="alert alert-warning">ข้อมูลตั๋วอาจไม่ล่าสุด ({roundPayment.ticketsNote || "อ่านข้อมูลใหม่ไม่ได้"}) กด “อัปเดตสถานะล่าสุด” อีกครั้ง</div>
      )}
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="inspection-saved-note" role="status">{notice}</div>}

      <div className="mf-tabs" role="tablist">
        {[1, 2].map((no) => (
          <button key={no} type="button" role="tab" aria-selected={tab === no} className={`mf-tab${tab === no ? " is-active" : ""}`} onClick={() => setTab(no)}>
            ตรวจครั้งที่ {no}{tabCounts[no] > 0 ? ` · เหลือ ${tabCounts[no]}` : " · ครบ"}
          </button>
        ))}
      </div>

      {rows.length === 0 && unbookedRows.length === 0 ? (
        <p className="mf-empty">ลานนี้ไม่มีลูกค้าที่จองในรอบนี้</p>
      ) : (
        <div className="fr-list">
          {pending.map((row) => renderRow(row, false))}
          {rows.length > 0 && pending.length === 0 && <p className="mf-empty">ตรวจครั้งที่ {tab} ครบทุกคนแล้ว</p>}
          {done.length > 0 && (
            <>
              <button type="button" className="fr-fold" onClick={() => setShowDone((value) => !value)}>
                {showDone ? "▾" : "▸"} ตรวจครั้งที่ {tab} แล้ว ({done.length})
              </button>
              {showDone && done.map((row) => renderRow(row, true))}
            </>
          )}
          {unbookedRows.map((item) => (
            <div key={`unbooked::${item.key}`} className="fr-row fr-row-attn">
              <div className="fr-row-main">
                <strong>
                  {formatFieldCustomerName(item.customer || item.docId)}
                  <span className="fr-tag fr-tag-carry" style={{ marginLeft: 6 }}>{item.tag}</span>
                </strong>
                <small>
                  ตั๋ว {item.tickets} ใบ{item.timesText ? ` · ${item.timesText}` : ""}
                </small>
              </div>
              {!closed && (
                <div className="fr-row-actions">
                  <button
                    type="button"
                    className="fr-btn fr-btn-warn"
                    disabled={Boolean(busyKey)}
                    onClick={() => {
                      setPicker({ ...item, isUnbooked: true });
                      setPickerLot(selectedLot || availableLots[0] || "");
                      setPickedSlot("");
                      setError("");
                    }}
                  >
                    พบรถ
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {filterOptions.length > 1 && (
        <div className="mf-chips" role="group" aria-label="กรองสถานะช่อง">
          {filterOptions.map((option) => (
            <button key={option.key} type="button" className={`mf-chip${effectiveFilter === option.key ? " is-active" : ""}`} onClick={() => setStatusFilter(option.key)}>
              {option.label} {option.count}
            </button>
          ))}
        </div>
      )}

      <div className="mobile-slot-grid">
        {visibleCards.map(({ slot, status }) => {
          const booking = bookingForBlock(paidInLot, slot.code, startTime);
          const unpaidBooking = status === "unpaid-booking" ? bookingForBlock(unpaidInLot, slot.code, startTime) : null;
          const isExtra = Boolean(booking?.isUrgent) && String(booking?.actionType || "").includes("จองเพิ่ม");
          const previousRound = status === "expired" ? getPreviousOperationalBlock(startTime) : null;
          const previousBooking = previousRound ? bookingForBlock(data.bookings || [], slot.code, previousRound.startTime) : null;
          const owner = booking || unpaidBooking || previousBooking;
          const mainLabel = owner ? formatFieldCustomerName(owner.customer) : STATUS_LABELS[status];
          const detail = isExtra
            ? "เพิ่มช่องจอด"
            : status === "ticket-check" ? "รอตรวจตั๋ว"
            : status === "unpaid-booking" ? "จองไว้แต่ไม่ตีตั๋ว"
            : status === "expired" && previousBooking ? "หมดเวลาจอด" : "";
          const group = groupForSlot(roundPayment.groups, slot.code, selectedLot, startTime);
          const tag = inspectionTag(group?.inspectionCount || 0);
          return (
            <div key={slot.code} className={`mobile-slot-card mobile-slot-${isExtra ? "ticket-check" : status}`} title={owner ? formatFieldCustomerName(owner.customer) : ""}>
              <div className="mobile-slot-card-top">
                <strong>ช่อง {slot.number || "-"}</strong>
                {status === "unpaid-booking" && <span className="mobile-slot-badge-unpaid">ไม่ตีตั๋ว</span>}
              </div>
              <span className="mobile-slot-label">{mainLabel}</span>
              {detail && <small>{detail}</small>}
              {tag && <small className="fr-card-tag">{tag}</small>}
            </div>
          );
        })}
      </div>

      {editing && !picker && !cancelFor && (
        <div className="inspection-modal-backdrop" onClick={() => !busyKey && setEditing(null)}>
          <div className="inspection-modal" onClick={(event) => event.stopPropagation()}>
            <div className="inspection-modal-header">
              <strong>{formatFieldCustomerName(editing.customer)}</strong>
              <span>(ตั๋ว {editing.paid}/{editing.contracted})</span>
              {editing.carryTag && <span className="fr-tag fr-tag-carry">{editing.carryTag}</span>}
            </div>
            <div className="inspection-modal-body">
              <div className="inspection-stepper-label">ใช้จริงรอบนี้</div>
              <div className="inspection-stepper-controls">
                <button type="button" className="btn-stepper" disabled={Boolean(busyKey) || draftUsed <= 0} onClick={() => setDraftUsed((value) => Math.max(0, value - 1))}>➖</button>
                <div className="inspection-stepper-value">{draftUsed} <span className="inspection-stepper-max">/ {editing.contracted}</span></div>
                <button
                  type="button"
                  className="btn-stepper"
                  disabled={Boolean(busyKey) || closed || (draftUsed >= editing.contracted && !canAddExtra({ actualUsed: draftUsed, contracted: editing.contracted }))}
                  aria-label={draftUsed >= editing.contracted ? "เพิ่มช่องจอด" : "เพิ่มจำนวน"}
                  onClick={() => {
                    if (draftUsed < editing.contracted) setDraftUsed((value) => value + 1);
                    else { setPicker(editing); setPickedSlot(""); setError(""); }
                  }}
                >➕</button>
              </div>
              {draftUsed >= editing.contracted && <p className="inspection-limit-note">ครบจำนวนที่จองแล้ว กด ➕ เพื่อเพิ่มช่องจอดให้ลูกค้า</p>}
              {editingExtras.length > 0 && (
                <div className="fr-extras">
                  {editingExtras.map((extra) => (
                    <button key={extra.rowNumber} type="button" className="fr-link" onClick={() => { setCancelFor(extra); setCancelReason(""); setCancelNote(""); }}>
                      ยกเลิกช่องที่เพิ่ม (ช่อง {extra.number || extra.slot})
                    </button>
                  ))}
                </div>
              )}
              {error && <div className="alert alert-error">{error}</div>}
            </div>
            <div className="inspection-modal-actions">
              <button type="button" className="btn btn-secondary" disabled={Boolean(busyKey)} onClick={() => setEditing(null)}>ยกเลิก</button>
              <button type="button" className="btn btn-primary" disabled={Boolean(busyKey)} onClick={() => saveInspection(editing, draftUsed)}>
                {busyKey.startsWith("save") ? "กำลังบันทึก..." : "บันทึกผลตรวจ"}
              </button>
            </div>
          </div>
        </div>
      )}

      {picker && (
        <div className="inspection-modal-backdrop" onClick={() => !busyKey && setPicker(null)}>
          <div className="inspection-modal" onClick={(event) => event.stopPropagation()}>
            <div className="inspection-modal-header">
              <strong>{picker.isUnbooked ? "พบรถไม่ได้จอง" : "เพิ่มช่องจอด"} · {formatFieldCustomerName(picker.customer || picker.docId)}</strong>
              <span>{picker.isUnbooked ? "เลือกลานและช่องว่าง" : "เลือกช่องว่างในลานนี้"}</span>
            </div>
            <div className="inspection-modal-body">
              {picker.isUnbooked && availableLots.length > 0 && (
                <select
                  className="mf-select"
                  style={{ marginBottom: 10 }}
                  value={pickerLot}
                  onChange={(event) => { setPickerLot(event.target.value); setPickedSlot(""); }}
                >
                  {availableLots.map((lot) => <option key={lot} value={lot}>{lot}</option>)}
                </select>
              )}
              {freeSlots.length === 0 ? (
                <p className="inspection-limit-note">ลานเต็ม ติดต่อบริการลูกค้า</p>
              ) : (
                <div className="fr-slot-grid">
                  {freeSlots.map((slot) => (
                    <button key={slot.code} type="button" className={`fr-slot${pickedSlot === slot.code ? " is-picked" : ""}`} onClick={() => setPickedSlot(slot.code)}>
                      {slot.number || slot.code}
                    </button>
                  ))}
                </div>
              )}
              {error && <div className="alert alert-error">{error}</div>}
            </div>
            <div className="inspection-modal-actions">
              <button type="button" className="btn btn-secondary" disabled={Boolean(busyKey)} onClick={() => setPicker(null)}>กลับ</button>
              <button type="button" className="btn btn-primary" disabled={Boolean(busyKey) || !pickedSlot} onClick={addExtraSlot}>
                {busyKey === "add" ? "กำลังบันทึก..." : "บันทึก"}
              </button>
            </div>
          </div>
        </div>
      )}

      {cancelFor && (
        <div className="inspection-modal-backdrop" onClick={() => !busyKey && setCancelFor(null)}>
          <div className="inspection-modal" onClick={(event) => event.stopPropagation()}>
            <div className="inspection-modal-header">
              <strong>ยกเลิกช่องที่เพิ่ม (ช่อง {cancelFor.number || cancelFor.slot})</strong>
              <span>ทำได้เฉพาะรอบนี้</span>
            </div>
            <div className="inspection-modal-body">
              <select className="mf-select" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)}>
                <option value="">เลือกเหตุผล</option>
                {CANCEL_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
              </select>
              {cancelReason === "อื่นๆ" && (
                <input className="mf-select" style={{ marginTop: 8 }} placeholder="พิมพ์เหตุผล" value={cancelNote} onChange={(event) => setCancelNote(event.target.value)} />
              )}
              {error && <div className="alert alert-error">{error}</div>}
            </div>
            <div className="inspection-modal-actions">
              <button type="button" className="btn btn-secondary" disabled={Boolean(busyKey)} onClick={() => setCancelFor(null)}>กลับ</button>
              <button type="button" className="btn btn-primary" disabled={Boolean(busyKey) || !cancelReason || (cancelReason === "อื่นๆ" && !cancelNote.trim())} onClick={cancelExtraSlot}>
                {busyKey === "cancel" ? "กำลังบันทึก..." : "ยืนยันยกเลิก"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
