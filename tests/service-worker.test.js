"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

test("service worker never caches authenticated API responses", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8");
  const listeners = {};
  const cacheCalls = [];
  const fetchCalls = [];
  const context = {
    URL,
    self: {
      location: { origin: "https://mysocial.example" },
      addEventListener: (name, handler) => { listeners[name] = handler; },
    },
    caches: {
      match: async (...args) => { cacheCalls.push(["match", ...args]); return null; },
      open: async (...args) => { cacheCalls.push(["open", ...args]); return {}; },
    },
    fetch: async (...args) => { fetchCalls.push(args); return { ok: true }; },
  };
  vm.runInNewContext(source, context);

  for (const mode of ["cors", "navigate"]) {
    let response;
    listeners.fetch({
      request: {
        url: "https://mysocial.example/api/messages/user-123",
        method: "GET",
        mode,
      },
      respondWith: (promise) => { response = promise; },
    });

    assert.deepEqual(await response, { ok: true });
  }

  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[0][0].url, "https://mysocial.example/api/messages/user-123");
  assert.equal(fetchCalls[0][1].cache, "no-store");
  assert.equal(fetchCalls[1][1].cache, "no-store");
  assert.deepEqual(cacheCalls, []);
});

test("service worker activation deletes the previous app cache", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8");
  const listeners = {};
  const deletedCaches = [];
  const context = {
    self: {
      location: { origin: "https://mysocial.example" },
      addEventListener: (name, handler) => { listeners[name] = handler; },
      skipWaiting: () => {},
    },
    caches: {
      keys: async () => ["mysocial-pwa-v3", "mysocial-pwa-v4", "mysocial-pwa-v5", "mysocial-pwa-v6"],
      delete: async (name) => { deletedCaches.push(name); },
    },
    clients: { claim: async () => {} },
  };
  vm.runInNewContext(source, context);

  let activation;
  listeners.activate({ waitUntil: (promise) => { activation = promise; } });
  await activation;

  assert.deepEqual(deletedCaches, ["mysocial-pwa-v3", "mysocial-pwa-v4", "mysocial-pwa-v5", "mysocial-pwa-v6"]);
});

test("service worker caches the public home and signed-in app under separate paths", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8");
  const listeners = {};
  const cachedPaths = [];
  const context = {
    URL,
    self: {
      location: { origin: "https://mysocial.example" },
      addEventListener: (name, handler) => { listeners[name] = handler; },
    },
    caches: {
      open: async () => ({
        put: async (key) => { cachedPaths.push(key); },
      }),
      match: async () => null,
    },
    fetch: async () => ({ ok: true, clone: () => ({ cached: true }) }),
  };
  vm.runInNewContext(source, context);

  for (const pathname of ["/", "/app"]) {
    let response;
    listeners.fetch({
      request: {
        url: `https://mysocial.example${pathname}`,
        method: "GET",
        mode: "navigate",
      },
      respondWith: (promise) => { response = promise; },
    });
    await response;
  }

  assert.deepEqual(cachedPaths, ["/", "/app"]);
});
