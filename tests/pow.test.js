"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { createPow, leadingZeroBits } = require("../lib/pow");

function solve(token, bits) {
  for (let nonce = 0; nonce < 100000; nonce++) {
    const digest = crypto.createHash("sha256").update(`${token}:${nonce}`).digest();
    if (leadingZeroBits(digest) >= bits) return String(nonce);
  }
  throw new Error("nonce not found");
}

test("pow: 챌린지는 한 번만 통과하고 재사용할 수 없다", () => {
  const pow = createPow({ difficulty: 8, ttlMs: 60000 });
  const { token, difficulty } = pow.issue();
  assert.equal(difficulty, 8);

  const nonce = solve(token, difficulty);
  assert.equal(pow.verify(token, nonce), true);
  assert.equal(pow.verify(token, nonce), false);
});

test("pow: 만료되거나 잘못된 값은 거부한다", () => {
  const pow = createPow({ difficulty: 8, ttlMs: -1 });
  const { token, difficulty } = pow.issue();
  assert.equal(pow.verify(token, solve(token, difficulty)), false);

  const fresh = createPow({ difficulty: 8, ttlMs: 60000 });
  const c = fresh.issue();
  assert.equal(fresh.verify(c.token, "not-a-number"), false);
  assert.equal(fresh.verify("f".repeat(32), "1"), false);
  assert.equal(fresh.verify(c.token, "0"), false);
});

test("pow: 브라우저용 SHA-256이 표준 해시와 같다", () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/pow.js"), "utf8");
  const context = { window: {}, setTimeout, Uint8Array, Uint32Array, DataView, Math };
  vm.runInNewContext(source, context);
  for (const text of ["", "a", "hello world", "f".repeat(32) + ":123456"]) {
    assert.equal(
      context.window.MySocialPow.hashHex(text),
      crypto.createHash("sha256").update(text).digest("hex")
    );
  }
});

test("pow: 발급 상한에 닿으면 null을 돌려준다", () => {
  const pow = createPow({ difficulty: 1, ttlMs: 60000 });
  for (let i = 0; i < 20000; i++) assert.ok(pow.issue());
  assert.equal(pow.issue(), null);
});
