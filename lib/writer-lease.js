"use strict";

// 서버리스 Postgres(Neon 등)는 열린 연결이 없어야 잠들어서 무료 CU 한도를 아낄 수 있다.
// 쓰기 잠금 연결을 계속 붙잡으면 잠들지 않으므로, 요청이 한동안 없으면 놓았다가 다시 잡는다.
const DEFAULT_IDLE_MS = 4 * 60 * 1000;

function idleReleaseMs(value) {
  if (value === undefined || value === null || String(value).trim() === "") return DEFAULT_IDLE_MS;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_IDLE_MS;
  return n;
}

function shouldReleaseIdle({ now, lastActivity, idleMs, leaseHeld }) {
  if (!leaseHeld || !idleMs) return false;
  return now - lastActivity >= idleMs;
}

module.exports = { DEFAULT_IDLE_MS, idleReleaseMs, shouldReleaseIdle };
