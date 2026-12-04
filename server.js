/**
 * Entry point.
 * - preflight: production 필수 환경변수 검사
 * - server-AWAIT-FIXED.js → self-image 빌드 포함 본편
 */
"use strict";

process.on("unhandledRejection", (err) => {
  console.error("[unhandledRejection]", err && err.stack ? err.stack : err);
});
process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", err && err.stack ? err.stack : err);
});

try {
  require("./scripts/preflight").check();
} catch (e) {
  console.warn("[preflight] 스크립트 로드 실패 (무시하고 계속):", e.message);
}

require("./server-AWAIT-FIXED.js");
