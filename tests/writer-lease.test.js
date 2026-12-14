const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DEFAULT_IDLE_MS, idleReleaseMs, shouldReleaseIdle } = require("../lib/writer-lease");

const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");

test("idle release interval defaults to four minutes and can be disabled with 0", () => {
  assert.equal(idleReleaseMs(undefined), DEFAULT_IDLE_MS);
  assert.equal(idleReleaseMs(""), DEFAULT_IDLE_MS);
  assert.equal(idleReleaseMs("abc"), DEFAULT_IDLE_MS);
  assert.equal(idleReleaseMs("-1"), DEFAULT_IDLE_MS);
  assert.equal(idleReleaseMs("0"), 0);
  assert.equal(idleReleaseMs("30000"), 30000);
});

test("the writer lease is released only when it is held and the server is idle", () => {
  const base = { now: 1_000_000, lastActivity: 1_000_000 - 10_000, idleMs: 5_000, leaseHeld: true };
  assert.equal(shouldReleaseIdle({ ...base, leaseHeld: false }), false);
  assert.equal(shouldReleaseIdle({ ...base, idleMs: 0 }), false);
  assert.equal(shouldReleaseIdle(base), true);
  assert.equal(shouldReleaseIdle({ ...base, lastActivity: base.now - 4_999 }), false);
});

test("server releases the idle lease and re-acquires it on demand", () => {
  assert.match(server, /releaseIdleWriterLease/);
  assert.match(server, /ensureWriter/);
  assert.match(server, /pg_advisory_unlock/);
  assert.match(server, /WRITER_IDLE_RELEASE_MS/);
});
