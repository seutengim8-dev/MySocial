/**
 * Entry point.
 * - preflight: production 필수 환경변수 검사
 * - server-AWAIT-FIXED.js → self-image 빌드 포함 본편
 */
"use strict";

require("./scripts/preflight").check();

require("./server-AWAIT-FIXED.js");
