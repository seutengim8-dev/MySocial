"use strict";

const crypto = require("node:crypto");

const TTL_MS = 10 * 60 * 1000;
const MAX_ACTIVE = 20000;

function leadingZeroBits(digest) {
  let bits = 0;
  for (const byte of digest) {
    if (byte === 0) {
      bits += 8;
      continue;
    }
    bits += Math.clz32(byte) - 24;
    break;
  }
  return bits;
}

// 계정·외부 서비스 없이 가입 요청에 브라우저 연산 비용을 붙이는 proof-of-work.
// 클라이언트는 sha256(token:nonce)의 앞자리가 0인 nonce를 찾아야 하고, 서버는 한 번만 검증한다.
function createPow({ difficulty = 20, ttlMs = TTL_MS } = {}) {
  const active = new Map();

  function sweep(now) {
    if (active.size < MAX_ACTIVE / 2) return;
    for (const [token, entry] of active) if (entry.expiresAt <= now) active.delete(token);
  }

  function issue() {
    const now = Date.now();
    sweep(now);
    if (active.size >= MAX_ACTIVE) return null;
    const token = crypto.randomBytes(16).toString("hex");
    active.set(token, { difficulty, expiresAt: now + ttlMs });
    return { token, difficulty };
  }

  function verify(token, nonce) {
    if (typeof token !== "string" || typeof nonce !== "string") return false;
    if (!/^[0-9a-f]{32}$/.test(token) || !/^\d{1,20}$/.test(nonce)) return false;
    const entry = active.get(token);
    if (!entry) return false;
    active.delete(token);
    if (Date.now() > entry.expiresAt) return false;
    const digest = crypto.createHash("sha256").update(`${token}:${nonce}`).digest();
    return leadingZeroBits(digest) >= entry.difficulty;
  }

  return { issue, verify, difficulty };
}

module.exports = { createPow, leadingZeroBits };
