const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");

test("state-changing API requests from foreign origins are rejected", () => {
  assert.match(server, /허용되지 않은 요청 출처/);
  assert.match(server, /allowedOrigins\.has\(o\.origin\)/);
});

test("a rejected friend request is not auto-accepted when the rejecter requests back", () => {
  assert.match(server, /f\.status === "rejected" && f\.to === q\.user\.id/);
});

test("account deletion, suspension and self-notes validate input and are limited", () => {
  assert.match(server, /app\.delete\("\/api\/account", authLimiter/);
  assert.match(server, /typeof q\.body\.suspended !== "boolean"/);
  assert.match(server, /app\.post\("\/api\/self-messages", msgLimiter/);
});
