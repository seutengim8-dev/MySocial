"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createServer, APP_ID, APP_VERSION } = require("../server.js");

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

test("다운로드 껍데기 서버", async (t) => {
  const server = createServer();
  const port = await listen(server);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${port}`;

  await t.test("health는 새 앱 정보를 반환하고 E2E 기능은 없다", async () => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.app, APP_ID);
    assert.equal(body.version, APP_VERSION);
    assert.ok(body.features.includes("translate"));
    assert.ok(body.features.includes("tone-warning"));
    assert.ok(body.features.includes("relationship-thermometer"));
    assert.ok(body.features.includes("voice-interpreter"));
    assert.equal(body.features.includes("e2e"), false);
  });

  await t.test("랜딩 페이지를 제공한다", async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/html/);
    const html = await res.text();
    assert.match(html, /MySocial/);
    assert.match(html, /mysocial\.apk/);
    assert.match(html, /releases\/download\/ios-latest\/mysocial\.ipa/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  });

  await t.test("앱 미리보기 정적 자산을 제공한다", async () => {
    const res = await fetch(`${base}/app/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /core\/tone\.js/);
    assert.match(html, /manifest\.webmanifest/);
    const js = await fetch(`${base}/app/core/tone.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get("content-type"), /javascript/);
    const manifest = await fetch(`${base}/app/manifest.webmanifest`);
    assert.equal(manifest.status, 200);
    assert.match(manifest.headers.get("content-type"), /manifest\+json/);
    const sw = await fetch(`${base}/app/sw.js`);
    assert.equal(sw.status, 200);
  });

  await t.test("경로 traversal을 막는다", async () => {
    const res = await fetch(`${base}/..%2fserver.js`);
    assert.ok([400, 404].includes(res.status));
    const body = await res.text();
    assert.equal(body.includes("createServer"), false);
  });

  await t.test("지원하지 않는 메서드는 405", async () => {
    const res = await fetch(`${base}/api/health`, { method: "POST" });
    assert.equal(res.status, 405);
  });

  await t.test("HEAD 요청은 본문 없이 200", async () => {
    const res = await fetch(`${base}/api/health`, { method: "HEAD" });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "");
  });

  await t.test("없는 경로는 404 JSON", async () => {
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, "not_found");
  });
});
