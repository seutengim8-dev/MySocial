"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createOtpAttempts } = require("../lib/otp-attempts");

test("병렬 요청도 서버 쪽 카운터로 5회까지만 허용한다", async () => {
  const store = createOtpAttempts({});
  const results = await Promise.all(Array.from({ length: 8 }, () => store.hit("challenge-1", 5, 60_000)));
  assert.equal(results.filter((r) => r.allowed).length, 5);
  assert.deepEqual(
    results.map((r) => r.count).sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
});

test("만료된 카운터는 새 인증 시도로 다시 시작한다", async () => {
  let clock = 1_000;
  const store = createOtpAttempts({ now: () => clock });
  assert.equal((await store.hit("k", 1, 100)).allowed, true);
  assert.equal((await store.hit("k", 1, 100)).allowed, false);
  clock += 101;
  assert.equal((await store.hit("k", 1, 100)).allowed, true);
});

test("Postgres 백엔드는 ON CONFLICT로 원자적으로 증가시킨다", async () => {
  const rows = new Map();
  const queries = [];
  const pool = {
    async query(sql, params) {
      queries.push(sql);
      if (/INSERT INTO mysocial_otp_attempts/.test(sql)) {
        const [key, expiresAt] = params;
        const current = rows.get(key);
        const expired = !current || current.expiresAt <= new Date();
        const attempts = expired ? 1 : current.attempts + 1;
        rows.set(key, { attempts, expiresAt: expired ? expiresAt : current.expiresAt });
        return { rows: [{ attempts }] };
      }
      return { rows: [] };
    },
  };
  const store = createOtpAttempts({ pool });
  assert.equal((await store.hit("db-key", 2, 60_000)).allowed, true);
  assert.equal((await store.hit("db-key", 2, 60_000)).count, 2);
  assert.equal((await store.hit("db-key", 2, 60_000)).allowed, false);
  assert.ok(queries.some((sql) => /CREATE TABLE IF NOT EXISTS mysocial_otp_attempts/.test(sql)));
  assert.ok(queries.some((sql) => /ON CONFLICT/.test(sql)));
});

test("DB 오류가 나도 메모리 카운터로 이어서 센다", async () => {
  const pool = {
    async query() {
      throw new Error("db down");
    },
  };
  const store = createOtpAttempts({ pool });
  const first = await store.hit("fallback", 1, 60_000);
  const second = await store.hit("fallback", 1, 60_000);
  assert.equal(first.allowed, true);
  assert.equal(second.allowed, false);
});

test("reset은 해당 인증의 카운터만 지운다", async () => {
  const store = createOtpAttempts({});
  await store.hit("a", 1, 60_000);
  assert.equal((await store.hit("a", 1, 60_000)).allowed, false);
  store.reset("a");
  assert.equal((await store.hit("a", 1, 60_000)).allowed, true);
});
