"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { normalize, readLatest } = require("../lib/app-version");

const valid = {
  versionCode: 3,
  versionName: "4.7.1",
  url: "/downloads/mysocial.apk",
  sha256: "a".repeat(64),
  size: 1234,
  notes: "자동 업데이트",
  publishedAt: "2026-12-05T00:00:00.000Z",
};

test("normalizes valid update metadata", () => {
  assert.deepEqual(normalize(valid), valid);
});

test("rejects unsafe or incomplete update metadata", () => {
  assert.equal(normalize(null), null);
  assert.equal(normalize({ ...valid, versionCode: 0 }), null);
  assert.equal(normalize({ ...valid, versionName: "latest" }), null);
  assert.equal(normalize({ ...valid, url: "javascript:alert(1)" }), null);
  assert.equal(normalize({ ...valid, sha256: "abc" }), null);
  assert.equal(normalize({ ...valid, size: 0 }), null);
});

test("reads update metadata from disk and survives a missing file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "app-version-"));
  const file = path.join(dir, "mysocial-version.json");
  fs.writeFileSync(file, JSON.stringify(valid));
  assert.deepEqual(readLatest(file), valid);
  assert.equal(readLatest(path.join(dir, "missing.json")), null);
});

test("server exposes the public app version endpoint and the client loads the updater", () => {
  const root = path.join(__dirname, "..");
  const server = fs.readFileSync(path.join(root, "server.js"), "utf8");
  const loader = fs.readFileSync(path.join(root, "public", "app.js"), "utf8");
  const updater = fs.readFileSync(path.join(root, "public", "app-update.js"), "utf8");
  const plugin = fs.readFileSync(
    path.join(
      root,
      "android",
      "app",
      "src",
      "main",
      "java",
      "com",
      "seutengim8",
      "mysocial",
      "MySocialUpdaterPlugin.java",
    ),
    "utf8",
  );
  const manifest = fs.readFileSync(path.join(root, "android", "app", "src", "main", "AndroidManifest.xml"), "utf8");

  assert.match(server, /app\.get\("\/api\/app-version"/);
  assert.match(loader, /load\("\/app-update\.js"\)/);
  assert.match(updater, /\/api\/app-version/);
  assert.match(updater, /getPlatform/);
  assert.match(updater, /\/download\.html/);
  assert.doesNotMatch(updater, /downloadAndInstall/);
  assert.match(plugin, /getInfo/);
  assert.doesNotMatch(plugin, /canRequestPackageInstalls|ACTION_VIEW|FileProvider/);
  assert.doesNotMatch(manifest, /REQUEST_INSTALL_PACKAGES/);
});
