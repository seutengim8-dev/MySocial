/**
 * Entry point.
 * server-AWAIT-FIXED.js = full app with await save() on routes
 * so DB write failures are visible to API handlers.
 */
// 안전망: 어딘가에서 처리되지 않은 Promise 오류가 나도 서버 전체가 꺼지지 않게 로그만 남긴다.
// (진짜 해결은 scripts/apply-fixes.js 가 route 쪽에 넣는 try/catch 이고, 이건 마지막 보험이다.)
process.on("unhandledRejection", err => console.error("[unhandledRejection]", err && err.stack ? err.stack : err));
require("./server-AWAIT-FIXED.js");
