"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const express = require("express");
const { createWriterReadiness } = require("../lib/writer-readiness");

test("during writer handover the app shell remains available but account and media routes are blocked", async (t) => {
  let ready = false;
  const app = express();
  app.use(createWriterReadiness(() => ready));
  app.use((req, res) => res.status(200).send("ok"));
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const route of ["/app", "/app.js", "/public-app-FIXED.js", "/api/health"]) {
    assert.equal((await fetch(base + route)).status, 200, route);
  }
  for (const route of ["/api/me", "/API/me", "/media", "/uploads/photo.jpg"]) {
    const response = await fetch(base + route);
    assert.equal(response.status, 503, route);
    assert.equal(response.headers.get("retry-after"), "3");
  }
  assert.equal((await fetch(base + "/api/login", { method: "POST" })).status, 503);
  ready = true;
  assert.equal((await fetch(base + "/api/me")).status, 200);
});

function createRecovery(fetchResponses) {
  const source = fs.readFileSync(path.join(__dirname, "../public/public-app-FIXED.js"), "utf8");
  const api = source.match(/^async function api\(url,opt=\{\}\).*$/m)[0];
  const start = source.indexOf("async function restoreSession(){");
  const end = source.indexOf("\nrestoreSession();", start);
  assert.ok(start >= 0 && end > start);
  const elements = { signIn: {}, signUp: {}, authMsg: {} };
  const timers = [];
  const context = {
    $: (id) => elements[id],
    fetch: async () => {
      const next = fetchResponses.shift();
      if (next instanceof Error) throw next;
      return { status: next.status, ok: next.status >= 200 && next.status < 300, json: async () => next.body };
    },
    me: null,
    window: {},
    setTimeout: (callback, delay) => { timers.push({ callback, delay }); },
    enter: () => { context.entered = true; },
  };
  vm.createContext(context);
  vm.runInContext(api + "\n" + source.slice(start, end), context);
  return { context, elements, timers };
}

test("a temporary handover failure retries and restores an existing session", async () => {
  const state = createRecovery([
    { status: 503, body: { error: "transition" } },
    { status: 200, body: { user: { id: "member" } } },
  ]);
  await state.context.restoreSession();
  assert.equal(state.elements.signIn.disabled, true);
  assert.equal(state.elements.signUp.disabled, true);
  assert.match(state.elements.authMsg.textContent, /자동으로/);
  assert.equal(state.timers[0].delay, 3000);
  await state.timers[0].callback();
  assert.equal(state.context.entered, true);
  assert.equal(state.context.me.id, "member");
  assert.equal(state.elements.authMsg.textContent, "");
});

test("network failure retries, but a missing or forbidden session returns control to the user", async () => {
  const state = createRecovery([new Error("offline"), { status: 401, body: {} }]);
  await state.context.restoreSession();
  await state.timers[0].callback();
  assert.equal(state.elements.signIn.disabled, false);
  assert.equal(state.elements.signUp.disabled, false);
  assert.equal(state.elements.authMsg.textContent, "");
  assert.equal(state.timers.length, 1);

  const forbidden = createRecovery([{ status: 403, body: { error: "blocked" } }]);
  await forbidden.context.restoreSession();
  assert.equal(forbidden.elements.authMsg.textContent, "blocked");
  assert.equal(forbidden.elements.signIn.disabled, false);
  assert.equal(forbidden.timers.length, 0);
});
