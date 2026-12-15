// แคชการอ่านชีตช่วงสั้น ๆ สำหรับหน้ารายงานของ Admin เท่านั้น — ห้ามใช้กับขั้นตอนจองหรือบันทึก (ต้องเห็นข้อมูลล่าสุด)
//  โควตา Google Sheets = อ่าน 60 ครั้งต่อนาทีรวมทั้งแอป จึงต้องไม่อ่านแท็บเดิมซ้ำทุกครั้งที่กดแท็บหรือเปลี่ยนวันที่
export function createReadCache({ ttlMs, now = Date.now }) {
  const entries = new Map();
  return {
    read(key, load) {
      const hit = entries.get(key);
      if (hit && hit.expiresAt > now()) return hit.promise;
      const entry = { expiresAt: Infinity, promise: null };
      entry.promise = Promise.resolve().then(load).then(
        (value) => { entry.expiresAt = now() + ttlMs; return value; },
        (err) => { if (entries.get(key) === entry) entries.delete(key); throw err; },
      );
      entries.set(key, entry);
      return entry.promise;
    },
    clear() { entries.clear(); },
  };
}
