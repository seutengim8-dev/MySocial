"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { issueToken, findToken, revokeToken } = require("../lib/trusted-devices");

const DAY = 24 * 60 * 60 * 1000;

test("발급한 토큰은 같은 사용자만 통과하고 다른 사용자/변조 토큰은 거부한다", () => {
  const list = [];
  const token = issueToken(list, { userId: "u1" });
  assert.ok(findToken(list, { userId: "u1", token }));
  assert.equal(findToken(list, { userId: "u2", token }), null);
  assert.equal(findToken(list, { userId: "u1", token: token + "x" }), null);
  assert.equal(findToken(list, { userId: "u1", token: "short" }), null);
});

test("만료된 토큰은 통과하지 않고 목록에서 정리된다", () => {
  const list = [];
  const token = issueToken(list, { userId: "u1", now: 1000, ttlDays: 1 });
  assert.ok(findToken(list, { userId: "u1", token, now: 1000 + DAY - 1 }));
  assert.equal(findToken(list, { userId: "u1", token, now: 1000 + DAY + 1 }), null);
  assert.equal(list.length, 0);
});

test("한 사용자당 최대 5대까지만 남고 오래된 기기 토큰은 무효가 된다", () => {
  const list = [];
  const tokens = [];
  for (let i = 0; i < 6; i++) tokens.push(issueToken(list, { userId: "u1", now: 1000 + i * 1000 }));
  assert.equal(list.length, 5);
  assert.equal(findToken(list, { userId: "u1", token: tokens[0], now: 10000 }), null);
  for (let i = 1; i < 6; i++) assert.ok(findToken(list, { userId: "u1", token: tokens[i], now: 10000 }));
});

test("폐기한 토큰은 즉시 무효가 된다", () => {
  const list = [];
  const token = issueToken(list, { userId: "u1" });
  const entry = findToken(list, { userId: "u1", token });
  assert.ok(entry);
  assert.equal(revokeToken(list, entry), true);
  assert.equal(findToken(list, { userId: "u1", token }), null);
});
