"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createQueuedWriter } = require("../lib/queued-writer");

test("serializes writes for the same collection", async () => {
  const events = [];
  const enqueue = createQueuedWriter(async (key, value) => {
    events.push("start:" + value);
    await new Promise(resolve => setTimeout(resolve, 5));
    events.push("end:" + value);
  });

  await Promise.all([enqueue("users", "one"), enqueue("users", "two")]);
  assert.deepEqual(events, ["start:one", "end:one", "start:two", "end:two"]);
});

test("allows different collections to write independently", async () => {
  const started = new Set();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const enqueue = createQueuedWriter(async key => {
    started.add(key);
    await gate;
  });

  const a = enqueue("users", "a");
  const b = enqueue("messages", "b");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...started].sort(), ["messages", "users"]);
  release();
  await Promise.all([a, b]);
});

test("propagates a failed write and continues the queue afterward", async () => {
  const errors = [];
  let attempts = 0;
  const enqueue = createQueuedWriter(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error("database unavailable");
  }, (key, error) => errors.push([key, error.message]));

  await assert.rejects(enqueue("users", "first"), /database unavailable/);
  await enqueue("users", "second");
  assert.equal(attempts, 2);
  assert.deepEqual(errors, [["users", "database unavailable"]]);
});
