import assert from "node:assert/strict";
import { createReadCache } from "../lib/read-cache.js";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const setup = () => {
  const clock = { time: 1000 };
  const calls = [];
  const cache = createReadCache({ ttlMs: 100, now: () => clock.time });
  const load = async () => { calls.push(clock.time); return calls.length; };
  return { clock, calls, cache, load };
};

await test("อ่านซ้ำภายในเวลาที่กำหนดไม่ยิงชีตอีก หมดเวลาแล้วค่อยอ่านใหม่", async () => {
  const { clock, calls, cache, load } = setup();
  assert.equal(await cache.read("a", load), 1);
  clock.time += 99;
  assert.equal(await cache.read("a", load), 1);
  clock.time += 1;
  assert.equal(await cache.read("a", load), 2);
  assert.equal(calls.length, 2);
});

await test("ขอพร้อมกันหลายที่ ยิงชีตครั้งเดียว", async () => {
  const { calls, cache, load } = setup();
  assert.deepEqual(await Promise.all([cache.read("a", load), cache.read("a", load)]), [1, 1]);
  assert.equal(calls.length, 1);
});

await test("อ่านไม่สำเร็จไม่เก็บไว้ ครั้งต่อไปลองใหม่", async () => {
  const { cache } = setup();
  await assert.rejects(cache.read("a", async () => { throw new Error("Quota exceeded"); }), /Quota/);
  assert.equal(await cache.read("a", async () => "ได้แล้ว"), "ได้แล้ว");
});

await test("สั่งล้างแล้วอ่านใหม่", async () => {
  const { cache, load } = setup();
  await cache.read("a", load);
  cache.clear();
  assert.equal(await cache.read("a", load), 2);
});

console.log(`\n${passed} tests passed`);
