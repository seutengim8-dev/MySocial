"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const { createApkHandlers, configuredUrl } = require("../lib/apk-download");

function fakeRes() {
  const res = {
    headers: {},
    headersSent: false,
    set(name, value) { res.headers[name] = value; return res; },
    redirect(code, url) { res.redirected = [code, url]; },
    download(file, name, cb) { res.downloaded = [file, name]; if (cb) cb(); },
    json(body) { res.body = body; },
    status(code) { res.statusCode = code; return res; },
    end() {},
  };
  return res;
}

function tempApk() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apk-"));
  const file = path.join(dir, "mysocial.apk");
  fs.writeFileSync(file, "fake apk");
  return file;
}

test("serves the local APK file as a download when it exists", () => {
  const file = tempApk();
  const { download, status } = createApkHandlers({ file, env: {} });
  const res = fakeRes();
  download({}, res);
  assert.deepEqual(res.downloaded, [file, "MySocial.apk"]);
  const statusRes = fakeRes();
  status({}, statusRes);
  assert.deepEqual(statusRes.body, { available: true });
});

test("redirects to APK_DOWNLOAD_URL when there is no local file", () => {
  const url = "https://github.com/me/repo/releases/download/android-latest/mysocial.apk";
  const { download, status } = createApkHandlers({ file: "/nope/mysocial.apk", env: { APK_DOWNLOAD_URL: url } });
  const res = fakeRes();
  download({}, res);
  assert.deepEqual(res.redirected, [302, url]);
  const statusRes = fakeRes();
  status({}, statusRes);
  assert.deepEqual(statusRes.body, { available: true });
});

test("sends people to the download page when no APK is available", () => {
  const { download, status } = createApkHandlers({ file: "/nope/mysocial.apk", env: {} });
  const res = fakeRes();
  download({}, res);
  assert.deepEqual(res.redirected, [302, "/download.html"]);
  const statusRes = fakeRes();
  status({}, statusRes);
  assert.deepEqual(statusRes.body, { available: false });
});

test("ignores non-https or credential-bearing APK_DOWNLOAD_URL values", () => {
  assert.equal(configuredUrl({ APK_DOWNLOAD_URL: "http://example.com/a.apk" }), null);
  assert.equal(configuredUrl({ APK_DOWNLOAD_URL: "https://user:pw@example.com/a.apk" }), null);
  assert.equal(configuredUrl({ APK_DOWNLOAD_URL: "not a url" }), null);
  assert.equal(configuredUrl({}), null);
});

test("service worker leaves /downloads/ requests alone", () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8");
  const listeners = {};
  const context = {
    URL,
    self: {
      location: { origin: "https://mysocial.example" },
      addEventListener: (name, handler) => { listeners[name] = handler; },
    },
    caches: { match: async () => null, open: async () => ({}) },
    fetch: async () => ({ ok: true }),
  };
  vm.runInNewContext(source, context);

  for (const mode of ["navigate", "cors"]) {
    let responded = false;
    listeners.fetch({
      request: { url: "https://mysocial.example/downloads/mysocial.apk", method: "GET", mode },
      respondWith: () => { responded = true; },
    });
    assert.equal(responded, false);
  }
});
